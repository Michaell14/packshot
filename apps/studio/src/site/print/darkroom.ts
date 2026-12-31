import { type ProjectInput, createProject } from '@packshot/core'
import { Engine } from '@/engine'
import { caughtUp } from './fence'

/**
 * The real 3D engine, for the finished picture. Loaded on demand. It works on a
 * canvas nobody sees and hands over the result, so no unfinished frame is ever
 * on show.
 */

const SAMPLES = 128

export interface Order {
  /** Assets need a `src` that this page can load. */
  project: ProjectInput
  width: number
  height: number
  signal: AbortSignal
  onProgress: (done: number) => void
}

export class Darkroom {
  private canvas = document.createElement('canvas')
  private engine = new Engine({
    canvas: this.canvas,
    refine: 0,
    resolve: async ({ src }) => src ?? Promise.reject(new Error('No picture for the screen')),
  })
  private last: Promise<unknown> = Promise.resolve()

  /** Null when the order was withdrawn. One at a time, because there is one engine. */
  develop(order: Order): Promise<ImageBitmap | null> {
    const job = this.last.then(() => this.expose(order))
    this.last = job.catch(() => {})
    return job
  }

  private async expose({ project, width, height, signal, onProgress }: Order): Promise<ImageBitmap | null> {
    if (signal.aborted) return null
    const { engine } = this
    engine.setProject(createProject(project))
    const end = engine.beginOffline(width, height)
    try {
      await engine.prepare()
      const view = { time: 0 }
      await engine.seek(view)
      const gl = engine.renderer.getContext() as WebGL2RenderingContext
      let batch = 1
      let waiting = 0
      for (const done of engine.render(view, { samples: SAMPLES })) {
        if (++waiting < batch && done < 1) continue
        waiting = 0
        // Give a quick machine more at a time, and a slow one just enough.
        batch = (await caughtUp(gl)) > 1 ? Math.max(1, batch >> 1) : Math.min(8, batch + 1)
        if (signal.aborted) return null
        onProgress(done)
      }
      return await createImageBitmap(this.canvas)
    } finally {
      end()
    }
  }

  dispose() {
    this.engine.dispose()
  }
}
