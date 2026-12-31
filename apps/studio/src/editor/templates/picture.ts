import { type Project, segments } from '@packshot/core'
import type { View } from '@/engine'
import { capture } from '@/engine/export/pixels'
import { takeOver } from '@/engine/export/session'
import { encode } from '@/lib/read-media'
import { getEngine } from '@/store/engine'
import { useEditor } from '@/store/store'

/** The picture a template of one's own has in the gallery, drawn by the engine of the editor. */

const PIXELS = 420_000
const SAMPLES = 32

export interface Poster {
  /** In project time. */
  time: number
  view: View
}

/** What is on screen now. */
export function currentPoster(): Poster {
  const { project, mode, shotId, time } = useEditor.getState()
  if (mode === 'video') return { time, view: { time } }
  const all = segments(project.shots)
  const i = Math.max(0, all.findIndex((x) => x.shot.id === shotId))
  // Past a transition, so that the shot has the frame to itself.
  return { time: Math.max(all[i].start, all[i - 1]?.end ?? 0), view: { shotId, time: 0 } }
}

export async function drawPicture(project: Project, { view }: Poster, canvas: HTMLCanvasElement, signal?: AbortSignal) {
  const engine = getEngine()
  if (!engine) return
  const k = Math.sqrt(PIXELS / (project.canvas.width * project.canvas.height))
  const [width, height] = [project.canvas.width * k, project.canvas.height * k].map(Math.round)
  const pixels = await takeOver(engine, { width, height, project, canvas: false }, signal, async () => {
    const shots = 'shotId' in view ? project.shots.filter((s) => s.id === view.shotId) : project.shots
    await engine.prepare(shots, true, signal)
    return capture(engine, view, width, height, { samples: SAMPLES, signal })
  })
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.putImageData(new ImageData(pixels.data, width, height), 0, 0)
}

/** Undefined when nothing was drawn, for example without a graphics card. */
export const pictureBlob = (canvas: HTMLCanvasElement) =>
  canvas.width > 1 ? encode(canvas, 'image/webp', 0.9) : Promise.resolve(undefined)
