import { type Ease, type Keyframe, type Project, type Shot, getPath, segments, upsertKey } from '@packshot/core'
import { Step } from '@/store/step'
import { type EditorState, currentShot, localTime, useEditor } from '@/store/store'
import { beatsOf } from './magnets'
import { type Edit, onFrameGrid, useView } from './view'

/** Keyframe editing on the current shot: select, move, copy, ease, delete. */

const TICKS = 1e4
export const keyId = (path: string, t: number) => `${path}@${Math.round(t * TICKS)}`

function parseId(id: string) {
  const at = id.lastIndexOf('@')
  return { path: id.slice(0, at), tick: Number(id.slice(at + 1)) }
}

/** Selected ids by path, for quick lookups. */
function byPath(ids: Iterable<string>): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>()
  for (const id of ids) {
    const { path, tick } = parseId(id)
    if (!out.has(path)) out.set(path, new Set())
    out.get(path)!.add(tick)
  }
  return out
}

const isIn = (ticks: Set<number>, k: Keyframe) => ticks.has(Math.round(k.t * TICKS))

/** What was last selected in each version of a shot, so undo brings the selection back along with the keys. */
const selections = new WeakMap<Shot, ReadonlySet<string>>()

export function select(ids: Iterable<string>) {
  const selected = new Set(ids)
  selections.set(currentShot(useEditor.getState()), selected)
  useView.setState({ selected })
}

/** Selects in a new version of the shot what was selected in it before, or else what is left. */
export function reselect(shot: Shot) {
  const now = selection()
  const left = pickedKeys(shot, now)
  if (now.size && left.length === now.size) return
  const before = selections.get(shot)
  if (before?.size) select(before)
  else if (now.size) select(left.map((p) => keyId(p.path, p.key.t)))
}
export const selection = () => useView.getState().selected

/** The selected keys that still exist, in time order. */
export function pickedKeys(shot: Shot, ids: Iterable<string>): { path: string; key: Keyframe }[] {
  const out: { path: string; key: Keyframe }[] = []
  for (const [path, ticks] of byPath(ids))
    for (const key of shot.tracks[path] ?? []) if (isIn(ticks, key)) out.push({ path, key })
  return out.sort((a, b) => a.key.t - b.key.t)
}

export const allKeys = (shot: Shot, paths = Object.keys(shot.tracks)) =>
  paths.flatMap((path) => (shot.tracks[path] ?? []).map((k) => keyId(path, k.t)))

/** Start of the current shot in project time. */
export const shotStart = ({ project, shotId }: EditorState): number =>
  segments(project.shots).find((s) => s.shot.id === shotId)?.start ?? 0

/** A shot that was shortened keeps the keys after its end, for when it gets longer again. */
export const isBeyond = ({ duration }: Pick<Shot, 'duration'>, t: number) => t > duration + 1e-3

/** Seconds that keys can go back and on, until one of them is at an end of the shot. Those beyond it go along. */
export function roomFor(shot: Shot, times: readonly number[]): [back: number, on: number] {
  const inside = times.filter((t) => !isBeyond(shot, t))
  return [-Math.min(...times), inside.length ? Math.max(0, shot.duration - Math.max(...inside)) : 0]
}

/**
 * Moves keys by `by` seconds from where they were when `edit` began, or copies
 * them there. A moved key replaces one it lands on. Returns the new ids.
 */
export function shiftKeys(
  edit: Pick<Edit, 'project' | 'set'>,
  ids: Iterable<string>,
  by: number,
  copy = false,
): Set<string> {
  const { shotId } = useEditor.getState()
  const shot = edit.project.shots.find((s) => s.id === shotId)
  const moved = new Set<string>()
  if (!shot) return moved
  const next: Record<string, Keyframe[]> = {}
  for (const [path, ticks] of byPath(ids)) {
    const keys = shot.tracks[path] ?? []
    let out = copy ? keys : keys.filter((k) => !isIn(ticks, k))
    for (const k of keys) {
      if (!isIn(ticks, k)) continue
      const most = isBeyond(shot, k.t) ? Number.POSITIVE_INFINITY : shot.duration
      const t = Math.min(most, onFrameGrid(Math.max(0, k.t + by)))
      out = upsertKey(out, { ...k, t })
      moved.add(keyId(path, t))
    }
    next[path] = out
  }
  edit.set((p) => {
    const s = p.shots.find((x) => x.id === shotId)
    if (s) Object.assign(s.tracks, next)
  })
  return moved
}

/**
 * Pulls keys apart or together around `pivot`, all by the same factor. They
 * stay in the shot and at least a frame apart. Returns the new ids.
 */
export function scaleKeys(edit: Pick<Edit, 'project' | 'set'>, ids: Iterable<string>, pivot: number, by: number): Set<string> {
  const { shotId, project } = useEditor.getState()
  const shot = edit.project.shots.find((s) => s.id === shotId)
  const scaled = new Set<string>()
  if (!shot) return scaled
  const chosen = byPath(ids)
  const factor = Math.min(farthest(shot, chosen, pivot), Math.max(closest(shot, chosen, project.canvas.fps), by))
  const next: Record<string, Keyframe[]> = {}
  for (const [path, ticks] of chosen) {
    const keys = shot.tracks[path] ?? []
    next[path] = keys.filter((k) => !isIn(ticks, k))
    for (const k of keys) {
      if (!isIn(ticks, k)) continue
      const t = onFrameGrid(pivot + (k.t - pivot) * factor)
      next[path] = upsertKey(next[path], { ...k, t })
      scaled.add(keyId(path, t))
    }
  }
  edit.set((p) => {
    const s = p.shots.find((x) => x.id === shotId)
    if (s) Object.assign(s.tracks, next)
  })
  return scaled
}

const timesIn = (shot: Shot, chosen: Map<string, Set<number>>) =>
  [...chosen].map(([path, ticks]) => (shot.tracks[path] ?? []).filter((k) => isIn(ticks, k)).map((k) => k.t))

/** The most keys can be pulled apart before one leaves the shot. Those beyond its end have left it already. */
const farthest = (shot: Shot, chosen: Map<string, Set<number>>, pivot: number) =>
  Math.min(
    ...timesIn(shot, chosen)
      .flat()
      .filter((t) => !isBeyond(shot, t))
      .map((t) => (Math.abs(t - pivot) < 1e-6 ? Number.POSITIVE_INFINITY : ((t > pivot ? shot.duration : 0) - pivot) / (t - pivot))),
  )

/** The least that leaves a frame between any two keys of a field. */
const closest = (shot: Shot, chosen: Map<string, Set<number>>, fps: number) => {
  const gaps = timesIn(shot, chosen).flatMap((times) => times.slice(1).map((t, i) => t - times[i]))
  return Math.max(0.01, 1 / fps / Math.min(...gaps, Number.POSITIVE_INFINITY))
}

let run: { step: Step; project: Project; ids: ReadonlySet<string>; by: number; after: Project; at: unknown } | null = null

/**
 * Moves the selected keys by some seconds. A run of presses counts from where
 * it began, so keys that are passed on the way stay where they are, and one
 * undo takes all of it back.
 */
export function nudgeKeys(by: number) {
  const state = useEditor.getState()
  if (run?.after !== state.project || run.at !== selection())
    run = { step: new Step(), project: state.project, ids: selection(), by: 0, after: state.project, at: null }
  const { step, project, ids } = run
  const shot = project.shots.find((x) => x.id === state.shotId)
  const picked = shot ? pickedKeys(shot, ids) : []
  if (!shot || !picked.length) return
  const [back, on] = roomFor(shot, picked.map((p) => p.key.t))
  run.by = Math.min(on, Math.max(back, run.by + by))
  select(shiftKeys({ project, set: (recipe) => step.commit(recipe) }, ids, run.by))
  run.after = useEditor.getState().project
  run.at = selection()
}

/** Moments worth landing on: where shots begin, the keys of the current one, beats and markers. All in project time. */
export function landmarks(): number[] {
  const state = useEditor.getState()
  const start = shotStart(state)
  const keys = Object.values(currentShot(state).tracks).flatMap((track) => track.map((k) => start + k.t))
  const { shots, markers } = state.project
  return [...segments(shots).flatMap((x) => [x.start, x.end]), ...keys, ...beatsOf(state).map((b) => b.t), ...markers]
}

export function deleteKeys(ids: Iterable<string>) {
  const doomed = byPath(ids)
  useEditor.getState().shot((s) => {
    for (const [path, ticks] of doomed) {
      const rest = (s.tracks[path] ?? []).filter((k) => !isIn(ticks, k))
      if (rest.length) s.tracks[path] = rest
      else delete s.tracks[path]
    }
  })
  select([])
}

/** Gives a key another value. */
export function setKey(path: string, t: number, v: Keyframe['v']): (draft: Project) => void {
  const { shotId } = useEditor.getState()
  return (p) => {
    const key = p.shots.find((s) => s.id === shotId)?.tracks[path]?.find((k) => keyId(path, k.t) === keyId(path, t))
    if (key) key.v = v
  }
}

/** Gives keys a curve. The curve of a key shapes the way to the next one, and one that flows the way to it as well. */
export function easeKeys(ids: Iterable<string>, ease: Ease): (draft: Project) => void {
  const chosen = byPath(ids)
  const { shotId } = useEditor.getState()
  return (p) => {
    const shot = p.shots.find((s) => s.id === shotId)
    for (const [path, ticks] of chosen)
      for (const [i, k] of (shot?.tracks[path] ?? []).entries()) {
        if (!isIn(ticks, k)) continue
        const before = shot!.tracks[path][i - 1]
        k.ease = ease
        if (ease === 'flow' && before?.ease === 'smooth') before.ease = 'flow'
      }
  }
}

/* -------------------------------------------------------------- clipboard */

let clipboard: { path: string; key: Keyframe }[] = []

export function copyKeys(ids: Iterable<string>) {
  const picked = pickedKeys(currentShot(useEditor.getState()), ids)
  if (!picked.length) return
  const start = picked[0].key.t
  clipboard = picked.map(({ path, key }) => ({ path, key: { ...key, t: key.t - start } }))
}

/** Finds the field in another shot: keys of one device land on the selected device there. */
function pathIn(shot: Shot, path: string, deviceId: string | null): string | null {
  if (getPath(shot, path) !== undefined) return path
  const [root, , ...rest] = path.split('.')
  if (root !== 'devices' || !deviceId) return null
  const moved = `devices.${deviceId}.${rest.join('.')}`
  return getPath(shot, moved) === undefined ? null : moved
}

/** Pastes at the playhead and selects what arrived. */
export function pasteKeys() {
  const state = useEditor.getState()
  const shot = currentShot(state)
  const at = localTime(state)
  const landed = clipboard.flatMap(({ path, key }) => {
    const target = pathIn(shot, path, state.selection.deviceId)
    const t = onFrameGrid(at + key.t)
    return target && t <= shot.duration + 1e-6 ? [{ path: target, key: { ...key, t } }] : []
  })
  if (!landed.length) return
  state.shot((s) => {
    for (const { path, key } of landed) s.tracks[path] = upsertKey(s.tracks[path] ?? [], key)
  })
  select(landed.map(({ path, key }) => keyId(path, key.t)))
}
