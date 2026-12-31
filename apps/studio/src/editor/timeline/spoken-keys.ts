import type { Shot } from '@packshot/core'
import { bare } from '@/ui/number'
import { unitOf } from '../units'
import { spokenTime } from './clock'
import { pickedKeys } from './keys'
import { trackName } from './names'

/** What is said about keyframes to people who listen instead of look. */

/** Moments with a key in some fields, in order. Keys a rounding error apart are one moment. */
export function momentsOf(shot: Shot, paths: Iterable<string>): number[] {
  const times = new Map<number, number>()
  for (const path of paths) for (const { t } of shot.tracks[path] ?? []) times.set(Math.round(t * 1e3), t)
  return [...times.values()].sort((a, b) => a - b)
}

const list = (words: string[]) => (words.length < 2 ? words.join() : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)

/** "Camera turn and zoom", or how many settings where that would become a list. */
function fieldsOf(shot: Shot, paths: string[]): string {
  const groups = new Map<string, { name: string; fields: string[] }>()
  for (const path of paths) {
    const { group, groupName, field } = trackName(shot, path)
    if (!groups.has(group)) groups.set(group, { name: groupName, fields: [] })
    groups.get(group)!.fields.push(field)
  }
  const said = [...groups.values()].map(({ name, fields }) =>
    fields.length > 3 ? `${name}, ${fields.length} settings` : `${name} ${list(fields)}`,
  )
  return said.join(', ')
}

const place = (at: number, count: number) => {
  if (count === 1) return 'the only one'
  if (at === count - 1) return `last of ${count}`
  return at === 0 ? `first of ${count}` : `${at + 1} of ${count}`
}

/** What is selected, and which of the moments in `paths` it is when it is one. */
export function describeKeys(shot: Shot, ids: Iterable<string>, paths: string[], fps: number): string {
  const picked = pickedKeys(shot, ids)
  if (!picked.length) return 'No keyframe selected'
  const fields = [...new Set(picked.map((p) => p.path))]
  const times = momentsOf(shot, paths).filter((t) => picked.some((p) => Math.abs(p.key.t - t) < 1e-3))
  const said = [fieldsOf(shot, fields)]
  const { path, key } = picked[0]
  if (picked.length === 1 && typeof key.v === 'number') said.push((unitOf(path, shot) ?? bare(2))(key.v))
  if (times.length > 1)
    return [`${picked.length} keyframes`, ...said, `${spokenTime(times[0], fps)} to ${spokenTime(times.at(-1)!, fps)}`].join(', ')
  const all = momentsOf(shot, paths)
  said.push(spokenTime(key.t, fps), place(all.findIndex((t) => Math.abs(t - key.t) < 1e-3), all.length))
  return said.join(', ')
}
