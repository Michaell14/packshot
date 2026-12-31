import { ExportError } from './error'

/**
 * Keeps long exports polite: the page stays responsive, the GPU queue stays
 * short, and nothing here depends on the tab being visible. Timers slow to one
 * tick a second in background tabs and animation frames stop, but messages
 * keep flowing.
 */

const channel = new MessageChannel()
const waiting: (() => void)[] = []
channel.port1.onmessage = () => waiting.shift()?.()

/** Gives the browser a turn. */
export const breathe = () =>
  new Promise<void>((ok) => {
    waiting.push(ok)
    channel.port2.postMessage(0)
  })

/** Gives up waiting for `work` as soon as nobody wants it any more. A file that never comes would hold everybody up. */
export const unlessAborted = <T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> =>
  new Promise((ok, fail) => {
    const stop = () => fail(signal?.reason)
    if (signal?.aborted) stop()
    signal?.addEventListener('abort', stop, { once: true })
    // Also when nobody waits any more, or the browser reports what fails in it as an error of the page.
    work.then(ok, fail).finally(() => signal?.removeEventListener('abort', stop))
  })

let timer: Worker | null | undefined
const sleeping: (() => void)[] = []

function startTimer() {
  const worker = new Worker(new URL('./timer.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = () => sleeping.shift()?.()
  // Where workers are blocked, ordinary timers do. The export is only slower in the background.
  worker.onerror = () => {
    timer = null
    for (const wake of sleeping.splice(0)) wake()
  }
  return worker
}

/** Waits a few milliseconds without keeping the processor busy. */
function nap(ms: number) {
  if (document.hidden && timer === undefined) timer = startTimer()
  const worker = document.hidden ? timer : null
  return new Promise<void>((ok) => {
    if (worker) {
      sleeping.push(ok)
      worker.postMessage(ms)
    } else setTimeout(ok, ms)
  })
}

async function finished(gl: WebGL2RenderingContext, fence: WebGLSync) {
  for (let spins = 0; ; spins++) {
    const state = gl.clientWaitSync(fence, gl.SYNC_FLUSH_COMMANDS_BIT, 0)
    if (state === gl.ALREADY_SIGNALED || state === gl.CONDITION_SATISFIED) break
    if (gl.isContextLost()) throw new ExportError('The graphics card was interrupted')
    if (state === gl.WAIT_FAILED) break
    if (spins < 8) await breathe()
    else await nap(2)
  }
  gl.deleteSync(fence)
}

/** Resolves once the GPU has done everything asked of it so far. */
export const gpuDone = (gl: WebGL2RenderingContext) => finished(gl, gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!)

/** Milliseconds of GPU work to have in flight. */
const TARGET = 30

/** Hands out GPU work in batches of a few milliseconds and never lets more than two queue up. */
export class Pacer {
  private fence: WebGLSync | null = null
  private count = 0
  private batch = 1
  private last = performance.now()

  constructor(
    private gl: WebGL2RenderingContext,
    private signal?: AbortSignal,
  ) {}

  /** Call after each piece of GPU work. */
  async step() {
    this.signal?.throwIfAborted()
    if (++this.count < this.batch) return
    this.count = 0
    const { gl, fence } = this
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    await breathe()
    if (fence) await finished(gl, fence)
    this.signal?.throwIfAborted()
    const now = performance.now()
    const took = now - this.last
    this.last = now
    if (took < TARGET / 2) this.batch = Math.min(64, this.batch * 2)
    else if (took > TARGET * 2) this.batch = Math.max(1, this.batch >> 1)
  }
}

/** Estimates the time left from recent and overall speed. */
export class Eta {
  /** The newest last. The very first one stays, setting up before it does not count. */
  private marks: { at: number; done: number }[] = []

  /** `done` runs from 0 to 1. Returns seconds, or null while it is too early to tell. */
  update(done: number, now = performance.now()): number | null {
    const { marks } = this
    marks.push({ at: now, done })
    if (marks.length > 40) marks.splice(1, 1)
    const pace = (from: { at: number; done: number }) => (now - from.at) / (done - from.done)
    const [first, recent = first] = marks
    if (now - first.at < 400 || recent.done >= done) return null
    return ((1 - done) * (pace(first) + pace(recent))) / 2000
  }
}

/** Runs `job` with the screen on and the tab protected from being frozen in the background. */
export async function stayAwake<T>(job: () => Promise<T>): Promise<T> {
  let lock: WakeLockSentinel | undefined
  let active = true
  // The browser drops the wake lock whenever the tab is hidden.
  const acquire = () => {
    if (document.hidden) return
    navigator.wakeLock?.request('screen').then(
      (l) => {
        if (active) lock = l
        else void l.release()
      },
      () => {},
    )
  }
  acquire()
  document.addEventListener('visibilitychange', acquire)
  let release = () => {}
  // Browsers do not freeze pages that hold a Web Lock.
  navigator.locks
    ?.request('packshot-export', { mode: 'shared' }, () => new Promise<void>((ok) => (active ? (release = ok) : ok())))
    .catch(() => {})
  try {
    return await job()
  } finally {
    active = false
    document.removeEventListener('visibilitychange', acquire)
    release()
    void lock?.release()
  }
}
