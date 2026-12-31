import './page'
import type { Project } from '@packshot/core'
import type { Engine, View } from '@/engine'

/** A picture to draw. */
export interface Request {
  id: number
  /** Worth the wait where drawing is slow. */
  needed: boolean
  project: Project
  view: View
  width: number
  height: number
  /** The bytes or address of every asset, by id. */
  media: Map<string, Blob | string>
  fonts: Face[]
}

/** A font the page knows, in the words of a style sheet. */
export interface Face {
  family: string
  source: string
  weight: string
  style: string
  unicodeRange: string
}

export type Answer = { id: number } & ({ picture: Blob } | { slow: true } | { error: string })

/** Whether a graphics card does the drawing. Browsers can do without one, but not next to a page that should move. */
const hasCard = () => !!new OffscreenCanvas(1, 1).getContext('webgl2', { failIfMajorPerformanceCaveat: true })
let card: boolean | undefined

/** What a picture may take, in milliseconds. Slow computers get fewer samples and a little grain. */
const PATIENCE = 1800
const SAMPLES = [10, 32] as const

let media: Request['media'] = new Map()
const known = new Set<string>()
let engine: Promise<Engine> | undefined
let release = () => {}
let job: { id: number; abort: AbortController } | undefined
/** Milliseconds one sample of a million pixels takes. */
let pace = 60

const start = async () => {
  const { Engine } = await import('@/engine')
  const made = new Engine({
    canvas: new OffscreenCanvas(4, 4),
    resolve: async (asset) => media.get(asset.id) ?? Promise.reject(new Error('Not sent')),
    refine: 0,
  })
  // Nobody sees more than a print of it.
  made.media.maxSize = Math.min(made.media.maxSize, 2560)
  return made
}

function learn(faces: Face[]) {
  for (const { family, source, ...rest } of faces) {
    const key = JSON.stringify([family, source])
    if (known.has(key)) continue
    known.add(key)
    document.fonts.add(new FontFace(family, source, rest))
  }
}

async function draw(request: Request, signal: AbortSignal): Promise<Blob> {
  const { project, view, width, height } = request
  const [{ capture }, drawer] = await Promise.all([import('@/engine/export/pixels'), (engine ??= start())])
  signal.throwIfAborted()
  media = request.media
  learn(request.fonts)
  // Never let go of in between, or the engine would start to draw by itself.
  drawer.setProject(project)
  release()
  release = drawer.beginOffline(width, height, { project })
  await drawer.prepare(project.shots)
  signal.throwIfAborted()
  const weight = (width * height) / 1e6
  const samples = Math.round(Math.min(SAMPLES[1], Math.max(SAMPLES[0], PATIENCE / (pace * weight))))
  const began = performance.now()
  const { data } = await capture(drawer, view, width, height, { samples, signal })
  pace = (performance.now() - began) / samples / weight
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.putImageData(new ImageData(data, width, height), 0, 0)
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })
}

/** One after another. A picture that is no longer wanted ends at its next sample. */
let queue = Promise.resolve()

self.onmessage = ({ data }: MessageEvent<Request | { cancel: number }>) => {
  if ('cancel' in data) {
    if (job?.id === data.cancel) job.abort.abort()
    return
  }
  const mine = { id: data.id, abort: new AbortController() }
  job = mine
  const answer = (message: Answer) => self.postMessage(message)
  if (!data.needed && !(card ??= hasCard())) return answer({ id: data.id, slow: true })
  queue = queue.then(() =>
    draw(data, mine.abort.signal).then(
      (picture) => answer({ id: data.id, picture }),
      (error) => answer({ id: data.id, error: String(error) }),
    ),
  )
}
