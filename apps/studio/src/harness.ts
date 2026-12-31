import { type ProjectInput, createProject } from '@packshot/core'
import { Engine } from './engine'

/** Headless entry point used by `scripts/shot.mjs`, `scripts/bench.mjs` and the visual tests. */
interface Job {
  project: ProjectInput
  width: number
  height: number
  samples: number
  time: number
  shot?: number
  shutter?: number
}

declare global {
  interface Window {
    renderJob(job: Job): Promise<{ ms: number; png: string }>
    openEngine(): Engine
    engine?: Engine
  }
}

const canvas = document.getElementById('c') as HTMLCanvasElement

window.openEngine = () =>
  (window.engine ??= new Engine({
    canvas,
    refine: 0,
    resolve: async (a) => a.src ?? Promise.reject(new Error('Harness assets need a src')),
  }))

window.renderJob = async (job) => {
  const engine = window.openEngine()
  const project = createProject(job.project)
  engine.setProject(project)
  const end = engine.beginOffline(job.width, job.height)
  await engine.prepare()
  const view = job.shot === undefined ? { time: job.time } : { shotId: project.shots[job.shot].id, time: job.time }
  await engine.seek(view)
  const start = performance.now()
  engine.renderOffline(view, { samples: job.samples, shutter: job.shutter })
  const blob = await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b!), 'image/png'))
  const ms = performance.now() - start
  const png = await new Promise<string>((ok) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).split(',')[1])
    r.readAsDataURL(blob)
  })
  end()
  return { ms, png }
}
