import type { Engine } from '@/engine'
import { ExportError } from '@/engine/export/error'

/** The one live engine of the editor, registered by the viewport once mounted. */
let current: Engine | null = null
/** Why there will not be one. */
let failure: Error | null = null
const waiters: { ok(engine: Engine): void; fail(error: Error): void }[] = []

export const getEngine = () => current

export function setEngine(engine: Engine | null) {
  current = engine
  if (!engine) return
  failure = null
  for (const w of waiters.splice(0)) w.ok(engine)
}

/** The browser cannot draw in 3D. Whoever waits for the engine is told instead of waiting for ever. */
export function engineFailed() {
  failure = new ExportError(
    'This browser cannot draw in 3D, so nothing can be rendered. Turn on hardware acceleration in its settings, or use another browser.',
  )
  for (const w of waiters.splice(0)) w.fail(failure)
}

export const whenEngine = (): Promise<Engine> => {
  if (current) return Promise.resolve(current)
  if (failure) return Promise.reject(failure)
  return new Promise((ok, fail) => waiters.push({ ok, fail }))
}
