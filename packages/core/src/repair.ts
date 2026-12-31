import type { z } from 'zod'
import { createId } from './ids'
import { fitsField, isOneValue } from './limits'
import { Project, type Shot, type Tracks } from './schema'

/**
 * Reading projects that hold something they should not. One bad number must
 * never cost somebody the rest of their work: what is out of range is brought
 * back into it, what makes no sense takes its default, and a part that cannot
 * be read at all is left out.
 */

export interface Repaired {
  project: Project
  /** Names of the shots that had to be left out. */
  lost: string[]
  /** Whether anything else was set back or left out. Numbers that were only brought into range do not count. */
  mended: boolean
}

type Node = Record<string | number, unknown>
type Path = PropertyKey[]

const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null
const at = (root: unknown, path: Path): unknown =>
  path.reduce<unknown>((v, key) => (isNode(v) ? v[key as string] : undefined), root)

/** Where to cut when a value cannot be saved: the part of a list it belongs to, or the whole position it is one side of. */
function part(root: unknown, path: Path): Path {
  for (let n = path.length; n > 0; n--) {
    const list = path.slice(0, n - 1)
    if (Array.isArray(at(root, list))) return isOneValue(list) ? list : path.slice(0, n)
  }
  return path
}

function remove(root: Node, path: Path) {
  const parent = at(root, path.slice(0, -1))
  const key = path.at(-1)!
  if (Array.isArray(parent)) parent.splice(key as number, 1)
  else if (isNode(parent)) delete parent[key as string]
}

const shotName = (root: Node, index: number) => {
  const shot = at(root, ['shots', index])
  const name = isNode(shot) && typeof shot.name === 'string' ? shot.name.trim() : ''
  return name || `Shot ${index + 1}`
}

/** Reads a project from JSON that already has the shape of this version. Null when it is no project at all. */
export function repairProject(json: unknown): Repaired | null {
  if (!isNode(json) || !Array.isArray(json.shots)) return null
  const first = Project.safeParse(json)
  if (first.success) return { lost: [], ...withoutStrays(first.data) }

  const root = structuredClone(json)
  const lost: string[] = []
  let mended = false
  const tries = new Map<string, number>()
  let result: z.ZodSafeParseResult<Project> = first
  // Every round mends or removes something, so this ends. The limit is for files that are broken on purpose.
  for (let round = 0; round < 50 && !result.success; round++) {
    const removals = new Map<string, Path>()
    const seen = new Set<string>()
    for (const issue of result.error.issues) {
      const path = issue.path as Path
      const key = path.join('.')
      // One value can be wrong in several ways, and is mended once.
      if (seen.has(key)) continue
      seen.add(key)
      const parent = at(root, path.slice(0, -1))
      const value = at(root, path)
      const before = tries.get(key) ?? 0
      tries.set(key, before + 1)
      const bound = issue.code === 'too_small' ? issue.minimum : issue.code === 'too_big' ? issue.maximum : null
      const ranged = bound !== null && 'inclusive' in issue && issue.inclusive && typeof value === 'number'
      if (!before && isNode(parent) && ranged) parent[path.at(-1) as string] = Number(bound)
      else if (!before && isNode(parent) && path.at(-1) === 'id') parent.id = createId()
      else if (!before && issue.code === 'too_big' && Array.isArray(value)) {
        value.splice(Number(bound))
        mended = true
      } else {
        // What has no default is needed by whatever holds it, so that goes instead.
        const whole = before || Array.isArray(parent) ? part(root, path) : path
        const cut = before && whole === path ? path.slice(0, Math.max(1, path.length - before)) : whole
        removals.set(cut.join('.'), cut)
      }
    }
    // A shot without its devices shows nothing. As long as others are left, it is better named than kept.
    const shots = root.shots as unknown[]
    const shows = (shot: unknown) => isNode(shot) && Array.isArray(shot.devices)
    for (const [, index, field] of [...removals.values()])
      if (field === 'devices' && removals.has(`shots.${String(index)}.devices`) && shots.some(shows))
        removals.set(`shots.${String(index)}`, ['shots', index])
    // From the end, so that what is removed first does not move the rest.
    const cuts = [...removals.values()]
      .filter(([list, index, field]) => list !== 'shots' || field === undefined || !removals.has(`shots.${String(index)}`))
      .sort((a, b) => compare(b, a))
    for (const cut of cuts) {
      if (cut.length === 2 && cut[0] === 'shots') lost.unshift(shotName(root, Number(cut[1])))
      else mended = true
      remove(root, cut)
    }
    // Whatever came after a removed part has moved up into its place.
    if (cuts.some((cut) => typeof cut.at(-1) === 'number')) tries.clear()
    result = Project.safeParse(root)
  }
  if (!result.success || (json.shots.length && !result.data.shots.length)) return null
  const kept = withoutStrays(result.data)
  return { project: kept.project, lost, mended: mended || kept.mended }
}

/** Leaves out keyframes that would put something into a field that does not belong there. The schema knows no fields. */
function withoutStrays(project: Project): Pick<Repaired, 'project' | 'mended'> {
  let mended = false
  const kept = (shot: Shot, tracks: Tracks): Tracks => {
    const all = Object.entries(tracks)
    const good = all.filter(([path, keys]) => fitsField(shot, path, keys))
    if (good.length === all.length) return tracks
    mended = true
    return Object.fromEntries(good)
  }
  const shots = project.shots.map((shot) => ({
    ...shot,
    tracks: kept(shot, shot.tracks),
    compositions: shot.compositions.map((c) => ({ ...c, tracks: kept(shot, c.tracks) })),
    // One that was fitted from nowhere could not be laid out for any other shape.
    fitted: shot.fitted && shot.compositions.length > 0,
  }))
  const freed = shots.some((s, i) => s.fitted !== project.shots[i].fitted)
  return mended || freed ? { project: { ...project, shots }, mended } : { project, mended }
}

function compare(a: Path, b: Path): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] === b[i]) continue
    if (typeof a[i] === 'number' && typeof b[i] === 'number') return Number(a[i]) - Number(b[i])
    return String(a[i]) < String(b[i]) ? -1 : 1
  }
  return a.length - b.length
}
