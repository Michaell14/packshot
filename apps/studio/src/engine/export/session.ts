import { locate, type Project, type Shot } from '@packshot/core'
import type { Engine, TakeoverOptions, View } from '../engine'

const turns = new WeakMap<Engine, Promise<void>>()

/** Runs `job` when nobody else is rendering or measuring. Jobs that arrive meanwhile wait for their turn. */
export async function takeTurn<T>(engine: Engine, signal: AbortSignal | undefined, job: () => Promise<T>): Promise<T> {
  const before = turns.get(engine)
  let done = () => {}
  const mine = new Promise<void>((ok) => {
    done = ok
  })
  turns.set(engine, before ? before.then(() => mine) : mine)
  try {
    await before
    signal?.throwIfAborted()
    return await job()
  } finally {
    done()
  }
}

/** Runs `job` with the engine to itself, at a size and with a project of its own. */
export const takeOver = <T>(
  engine: Engine,
  { width, height, ...options }: TakeoverOptions & { width: number; height: number },
  signal: AbortSignal | undefined,
  job: () => Promise<T>,
): Promise<T> =>
  takeTurn(engine, signal, async () => {
    const end = engine.beginOffline(width, height, options)
    try {
      return await job()
    } finally {
      end()
    }
  })

/** Shots on screen at a moment: two during a transition. */
export function shotsAt(project: Project, view: View): Shot[] {
  if ('shotId' in view) return project.shots.filter((s) => s.id === view.shotId)
  const at = locate(project, view.time)
  return at ? [at.from.shot, ...(at.to ? [at.to.shot] : [])] : []
}

/** The same project with only the devices, their shadows and the layers. Sets are walls and floors, so they go too. */
export const withoutBackdrop = (project: Project): Project => ({
  ...project,
  shots: project.shots.map((s) => ({
    ...s,
    background: { ...s.background, type: 'transparent' },
    set: { ...s.set, id: 'none' },
  })),
})

/** A name that is safe on every file system. */
export const fileName = (name: string) =>
  name
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 100) || 'Packshot'
