import type { Shot } from '@packshot/core'
import { getEngine } from '@/store/engine'
import { fontNotes, missingFonts } from './missing-fonts'

/** Says when a picture or recording could not be loaded. Its place stays empty, on screen and in a file. */

export const missingMedia = (shots: readonly Shot[]) => getEngine()?.missing(shots) ?? []

/** A sentence about files by name, or none when there are none. */
export const mediaNotes = (names: readonly string[]): string[] => {
  if (!names.length) return []
  if (names.length === 1) return [`${names[0]} could not be loaded, so its place is empty.`]
  return [`${names.length} files could not be loaded, so their places are empty.`]
}

/** Everything these shots show that is not there, or not as somebody chose it. */
export const missingNotes = (shots: readonly Shot[]): string[] => [
  ...mediaNotes(missingMedia(shots).map((a) => a.name)),
  ...fontNotes(missingFonts(shots)),
]
