import type { Project } from '@packshot/core'
import { create } from 'zustand'
import type { View } from '@/engine'
import type { Answer, Request } from './preview.worker'
import { requestFor } from './request'

/**
 * Draws templates with the person's own pictures in them.
 *
 * All of it happens in a worker with an engine of its own. Every template
 * brings a scene and shaders that take a moment to prepare, and the page must
 * not feel any of that. Pictures are kept until the tab closes.
 */

export interface Wanted {
  key: string
  /** Somebody is looking at this one right now, so it does not wait for others to finish. */
  urgent?: boolean
  /** Drawn on a computer without a graphics card too, however long that takes. */
  needed?: boolean
  /** Asked for when its turn comes. */
  scene(): Scene | Promise<Scene>
}

interface Scene {
  project: Project
  view: View & { shotId: string }
}

/** Finished pictures as addresses, by key. */
export const usePreviews = create<{ pictures: Record<string, string> }>()(() => ({ pictures: {} }))

/** Pixels of a picture, for screens with one and with two or more to a point. */
const PIXELS = [170_000, 380_000]
/** Milliseconds a picture may take for the wall to be drawn ahead of the pointer. */
const QUICK = 1500

let worker: Worker | null = null
/** The worker could not start here, or stopped. Posters do without it. */
let broken = false
/** There is no graphics card, so drawing would take the time the page needs for itself. */
let slow = false
let wanted: readonly Wanted[] = []
let running: { id: number; key: string; dropped: boolean } | null = null
let ids = 0
let took = Number.POSITIVE_INFINITY
const failed = new Set<string>()

/** Whether this computer draws them quickly enough to do more than was asked for. */
export const isQuick = () => took < QUICK

export const canPreview = () => !broken && typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined'

function open(): Worker {
  const made = new Worker(new URL('./preview.worker.ts', import.meta.url), { type: 'module' })
  made.onerror = () => {
    broken = true
    stopPreviews()
  }
  return made
}

/** What to draw, the most urgent first. Replaces what was wanted before. */
export function wantPreviews(list: readonly Wanted[]) {
  wanted = list
  const first = next()
  if (!running) {
    if (first) void draw(first)
  } else if (running.key !== first?.key && (first?.urgent || !isWanted(running.key))) {
    running.dropped = true
    worker?.postMessage({ cancel: running.id })
  }
}

const isWanted = (key: string) => wanted.some((w) => w.key === key)

const next = () =>
  wanted.find((w) => (w.needed || !slow) && !(w.key in usePreviews.getState().pictures) && !failed.has(w.key))

/** Ends everything at once and frees the graphics memory. Finished pictures stay. */
export function stopPreviews() {
  worker?.terminate()
  worker = null
  running = null
  wanted = []
}

async function draw({ key, scene, needed = false }: Wanted) {
  const mine = { id: ++ids, key, dropped: false }
  running = mine
  let request: Omit<Request, 'id' | 'needed'> | undefined
  try {
    const { project, view } = await scene()
    const { width, height } = project.canvas
    const k = Math.sqrt(PIXELS[devicePixelRatio > 1.25 ? 1 : 0] / (width * height))
    request = await requestFor(project, view, Math.round(width * k), Math.round(height * k))
  } catch {
    failed.add(key)
  }
  if (running !== mine) return
  if (!request || mine.dropped || broken) return proceed()
  worker ??= open()
  const began = performance.now()
  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    if (data.id !== mine.id || running !== mine) return
    if ('picture' in data) {
      took = performance.now() - began
      const url = URL.createObjectURL(data.picture)
      usePreviews.setState(({ pictures }) => ({ pictures: { ...pictures, [key]: url } }))
    } else if ('slow' in data) slow = true
    else if (!mine.dropped) failed.add(key)
    proceed()
  }
  worker.postMessage({ ...request, id: mine.id, needed } satisfies Request)
}

function proceed() {
  running = null
  const job = next()
  if (job && !broken) void draw(job)
}
