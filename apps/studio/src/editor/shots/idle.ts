import type { Project, Shot } from '@packshot/core'
import type { Engine } from '@/engine'
import { capture } from '@/engine/export/pixels'
import { takeOver } from '@/engine/export/session'
import { getEngine } from '@/store/engine'
import { useEditor } from '@/store/store'
import { onFrame, REFINE } from '../viewport/frames'
import { sheet } from './small'

/**
 * Small pictures drawn by the engine, once the picture on the canvas is
 * finished and nobody is working. That picture stays where it is meanwhile, and
 * the first touch gets the engine back.
 */

/** One small picture: a shot at a moment. */
export interface Order {
  shot: Shot
  time: number
  keep(canvas: HTMLCanvasElement): void
}

const SAMPLES = 12
/** Light directions in the shadow on the ground, which is a few dozen pixels wide here. */
const DIRECTIONS = 24
/** Milliseconds without a touch before the engine is borrowed, and between two attempts. */
const REST = 900

/** Whether the graphics card has let go of this engine. Another one takes its place a moment later. */
const isGone = (engine: Engine) => getEngine() !== engine || engine.renderer.getContext().isContextLost()

/** Draws what `next` asks for, as long as it asks. `plan` looks again after a while, `stop` ends it. */
export function whileIdle(size: (project: Project) => [number, number], next: (project: Project) => Order | null) {
  let timer = 0
  let job: AbortController | null = null
  /** Shots that cannot be drawn, for example because their media is gone. They are not tried again until they change. */
  const failed = new WeakSet<Shot>()
  let settled = false

  const wanted = (project: Project) => {
    const order = next(project)
    return order && !failed.has(order.shot) ? order : null
  }

  const plan = (wait = REST) => {
    clearTimeout(timer)
    timer = window.setTimeout(run, wait)
  }
  const run = async () => {
    const { project, dialog, playing } = useEditor.getState()
    const engine = getEngine()
    if (job || !wanted(project)) return
    if (!engine || isGone(engine) || engine.busy || !settled || dialog || playing || document.hidden) return plan()
    const { signal } = (job = new AbortController())
    const [width, height] = size(project)
    // All in one go, because every change of hands costs the engine its buffers.
    await takeOver(engine, { width, height, project, canvas: false }, signal, async () => {
      for (let order = wanted(project); order; order = wanted(project)) {
        const { shot, time, keep } = order
        try {
          // Nobody asked for what could not be loaded. The notice about it has a button for that.
          await engine.prepare([shot], false, signal)
          const look = { samples: SAMPLES, directions: DIRECTIONS, signal }
          const { data } = await capture(engine, { shotId: shot.id, time }, width, height, look)
          const { canvas, ctx } = sheet(width, height)
          ctx.putImageData(new ImageData(data, width, height), 0, 0)
          keep(canvas)
        } catch {
          if (signal.aborted) return
          if (isGone(engine)) {
            // The shot is not to blame, and the next engine has to finish its own picture first.
            settled = false
            return
          }
          failed.add(shot)
        }
        // Whatever changed waits until the engine is free.
        if (signal.aborted || useEditor.getState().project !== project) return
      }
    }).catch(() => {})
    const { aborted } = signal
    job = null
    if (!aborted) plan(0)
  }
  const touched = () => {
    job?.abort()
    plan()
  }

  const stopFrames = onFrame(({ samples }) => {
    settled = samples >= REFINE
  })
  // A file that is dragged in from elsewhere presses nothing here, and is about to need the engine.
  const touches = ['pointerdown', 'wheel', 'keydown', 'dragenter', 'dragover'] as const
  for (const type of touches) window.addEventListener(type, touched, { capture: true, passive: true })
  return {
    plan(wait?: number) {
      if (!job) plan(wait)
    },
    stop() {
      clearTimeout(timer)
      job?.abort()
      stopFrames()
      for (const type of touches) window.removeEventListener(type, touched, { capture: true })
    },
  }
}
