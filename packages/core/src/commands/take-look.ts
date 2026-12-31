import { type LookPart, SHARED_LOOK, applyLook, lookPart } from '../look'
import type { Project, Shot } from '../schema'
import { TEMPLATES, applyTemplateLook } from '../templates'
import { findShot } from './find'
import { joined, pickPreset } from './help'
import { inkFollows } from './ink'
import { CommandError, type CommandContext, type CommandResult } from './types'

const quoted = (shots: readonly Shot[]) =>
  shots.length > 6 ? `${shots.length} shots` : joined(shots.map((s) => `"${s.name}"`))
const verb = (shots: readonly Shot[], one: string, many: string) => (shots.length === 1 ? one : many)

/** Whether something in a part of the look moves. */
const looksAlive = (shot: Shot, part: LookPart) =>
  Object.keys(shot.tracks).some((path) => lookPart(path) === part && shot.tracks[path].length > 0)

/** Gives shots the look of a template, or of one of the shots. */
export function takeLook(
  project: Project,
  { from, to, parts = SHARED_LOOK }: { from: string; to?: string[]; parts?: readonly LookPart[] },
  { templates = [], shotId }: CommandContext,
): CommandResult {
  const called = (s: Shot) => s.id === from || s.name.toLowerCase() === from.trim().toLowerCase()
  const source = project.shots.find(called)
  const template = source ? undefined : pickPreset(from, [...templates, ...TEMPLATES], 'template or shot', 'templates')
  const targets = (to ? [...new Set(to.map((ref) => findShot(project, ref, undefined)))] : project.shots).filter(
    (s) => s !== source,
  )
  if (!targets.length)
    throw new CommandError(
      project.shots.length === 1
        ? 'There is only one shot, so nothing to give its look to. Use add_shot or duplicate_shot first.'
        : `"${source!.name}" has that look already. Name other shots.`,
    )
  const { width, height } = project.canvas
  const dressed = template ? applyTemplateLook(template, project, parts) : project
  const notes: string[] = []
  const after = new Map(
    project.shots.map((s, i) => {
      if (!targets.includes(s)) return [s, s]
      const next = source ? applyLook(source, s, parts, { aspect: width / height }) : dressed.shots[i]
      const { shot, note } = inkFollows(s, next, width / height)
      notes.push(note.trim())
      return [s, shot]
    }),
  )
  const name = source?.name ?? template!.name
  const open = findShot(project, undefined, shotId)
  const changed = targets.filter((s) => after.get(s) !== s)
  if (!changed.length)
    return {
      project,
      summary: `${quoted(targets)} already ${verb(targets, 'has', 'have')} the look of "${name}".`,
      ids: { shot: open.id },
    }
  const still = changed.filter((s) => Object.keys(after.get(s)!.tracks).length < Object.keys(s.tracks).length)
  const moving = source ? parts.filter((p) => looksAlive(source, p)) : []
  const summary = [
    `${quoted(changed)} ${verb(changed, 'has', 'have')} the look of the ${source ? 'shot' : 'template'} "${name}" now: ${joined([...parts])}.`,
    'Pictures, words and length are as they were.',
    ...new Set(notes),
    still.length && `Animation of those parts is gone from ${quoted(still)}.`,
    moving.length && `The animation of ${joined(moving)} in "${name}" was not copied, only how it starts.`,
  ]
  return {
    project: { ...dressed, shots: project.shots.map((s) => after.get(s)!) },
    summary: summary.filter(Boolean).join(' '),
    ids: { shot: (changed.includes(open) ? open : changed[0]).id },
  }
}
