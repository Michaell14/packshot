import type { Project } from '@packshot/core'
import { storage } from './storage'

/**
 * Work that was not saved yet when the page went away.
 *
 * The database answers later, and a page that is closing does not wait. Local
 * storage is written at once, so the last change is set down here and moved to
 * the database by whichever visit comes next.
 */

export interface Entry {
  project: Project
  /** Revision in the database the changes build on. */
  revision: number
  /** When it was set down, in milliseconds. */
  time: number
}

const PREFIX = 'unsaved:'

export const journal = {
  /** False when the browser would not take it, because it is full or storage is blocked. */
  put: (project: Project, revision: number) =>
    storage.set(PREFIX + project.id, JSON.stringify({ project, revision, time: Date.now() } satisfies Entry)),

  drop: (id: string) => storage.remove(PREFIX + id),

  all(): Entry[] {
    return storage.keys(PREFIX).flatMap((key) => {
      try {
        return [JSON.parse(storage.get(key)!) as Entry]
      } catch {
        storage.remove(key)
        return []
      }
    })
  },
}
