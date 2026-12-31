import {
  type Asset,
  type DeviceInstance,
  type Fit,
  type Keyframe,
  type Layer,
  type Project,
  type Shot,
  createProject,
  getPath,
  keepComposed,
  locate,
  placeKey,
  retitled,
  sampleKeys,
  segments,
  setPath,
  totalDuration,
} from '@packshot/core'
import { produce } from 'immer'
import { create } from 'zustand'
import { keepReadable } from './readable'

/**
 * Editor state.
 *
 * The project is immutable and structurally shared, so undo is a list of
 * references and the engine can compare by identity. Everything that changes
 * the project goes through `commit`, whether it came from a slider, a template
 * or an AI tool.
 */

export type Tool = 'orbit' | 'focus' | 'areas'
export type Mode = 'image' | 'video'

export interface Selection {
  deviceId: string | null
  layerId: string | null
}

interface CommitOptions {
  /** Consecutive commits with the same key within a second become one undo step. */
  merge?: string
  /** The commits belong to one held interaction, so a pause in the middle does not split the step. */
  held?: boolean
}

interface HistoryEntry {
  project: Project
  selection: Selection
  shotId: string
  time: number
}

export interface EditorState {
  project: Project
  shotId: string
  selection: Selection
  /** Playhead on the project timeline, in seconds. */
  time: number
  playing: boolean
  mode: Mode
  tool: Tool
  /** Record every change as a keyframe. */
  autoKey: boolean
  dialog: null | 'export' | 'templates' | 'save-template' | 'connect' | 'shortcuts'
  past: HistoryEntry[]
  future: HistoryEntry[]
  saved: 'saved' | 'saving' | 'unsaved'

  commit(recipe: (draft: Project) => void, options?: CommitOptions): void
  /** Mutate the current shot. */
  shot(recipe: (draft: Shot) => void, options?: CommitOptions): void
  /**
   * Sets one field of the current shot by path (`camera.yaw`,
   * `devices.<id>.screen.zoom`). Writes a keyframe when the field is animated
   * or auto-key is on, and the plain value otherwise.
   */
  setValue(path: string, value: unknown): void
  /** Same for several fields at once: one write, one undo step. */
  setValues(values: Record<string, unknown>, options?: CommitOptions): void
  /** Adds or removes a keyframe for `path` at the playhead. */
  toggleKey(path: string): void
  clearTrack(path: string): void
  /** Shows another project, in video mode when it moves. */
  replace(project: Project, options?: { history?: boolean }): void
  undo(): void
  redo(): void

  selectShot(id: string): void
  select(selection: Partial<Selection>): void
  /** `shotId` keeps that shot at hand while a transition, or its last frame, shows more of the next one. */
  setTime(time: number, shotId?: string): void
  setPlaying(playing: boolean): void
  setMode(mode: Mode): void
  setTool(tool: Tool): void
  setAutoKey(on: boolean): void
  open(dialog: EditorState['dialog']): void
  setSaved(saved: EditorState['saved']): void
}

let lastMerge = { key: '', at: 0 }

const underway = new Set<() => void>()
/**
 * For what goes on by itself once the hand has let go, such as the camera on its way to a view. `arrive` takes it to its
 * end at once. That happens before another shot comes up, and before a step is taken back or repeated, because the rest
 * of it would land there. Returns what to call when it has arrived by itself.
 */
export function whileUnderway(arrive: () => void): () => void {
  underway.add(arrive)
  return () => void underway.delete(arrive)
}
const arriveAll = () => {
  for (const arrive of [...underway]) arrive()
}

const HISTORY = 200

function validSelection(project: Project, shotId: string, s: Selection): Selection {
  const shot = project.shots.find((x) => x.id === shotId)
  const deviceId = shot?.devices.some((d) => d.id === s.deviceId) ? s.deviceId : (shot?.devices[0]?.id ?? null)
  const layerId = shot?.layers.some((l) => l.id === s.layerId) ? s.layerId : null
  return deviceId === s.deviceId && layerId === s.layerId ? s : { deviceId, layerId }
}

const moment = (s: EditorState): HistoryEntry => ({
  project: s.project,
  selection: s.selection,
  shotId: s.shotId,
  time: s.time,
})

/** Where a shot starts, just past any transition so the shot itself is visible. */
function startOf(project: Project, shotId: string): number {
  const all = segments(project.shots)
  const i = all.findIndex((s) => s.shot.id === shotId)
  return Math.max(all[i]?.start ?? 0, all[i - 1]?.end ?? 0)
}

/** A film without its loop: whoever works on the last shot has not come back to the first one where it shows through. */
const inOrder = ({ shots }: Project) => ({ shots })

/** The first of `times` that shows a shot, or else its start. Panels must never edit a shot that is out of view. */
function timeIn(project: Project, shotId: string, ...times: number[]): number {
  const end = totalDuration(project)
  const shows = (time: number) => {
    const at = locate(inOrder(project), time)
    return at?.from.shot.id === shotId || at?.to?.shot.id === shotId
  }
  return times.map((t) => Math.min(t, end)).find(shows) ?? startOf(project, shotId)
}

/** Back or forward to `entry`, and to the moment it was left at unless the playhead shows its shot already. */
const travel = (from: EditorState, entry: HistoryEntry) => ({
  ...entry,
  time: timeIn(entry.project, entry.shotId, from.time, entry.time),
})

/** Lays shots out for other shapes of frame. That takes fonts, so whoever has them says how. */
let fitFor: (project: Project) => Fit = () => (shot) => shot
export const composeWith = (fit: typeof fitFor) => {
  fitFor = fit
}

const initial = createProject()

/** Whether two values say the same. What a change did not touch is the same object, so this ends quickly. */
function alike(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false
  const [mine, others] = [Object.keys(a), Object.keys(b)]
  return mine.length === others.length && mine.every((key) => key in b && alike(a[key as never], b[key as never]))
}

/** A change to a project with everything that follows from it. `base` is how things were before the step it belongs to. */
const follow = (project: Project, edited: Project, base = project) =>
  retitled(project, keepReadable(project, keepComposed(project, edited, fitFor(edited), base), base))

/** The project as a change to the shot on screen would leave it, without making that change. */
export function projectWith(change: (shot: Shot) => Shot | void): Project {
  const { project, shotId } = useEditor.getState()
  const at = project.shots.findIndex((x) => x.id === shotId)
  if (at < 0) return project
  const shot = produce(project.shots[at], change)
  if (shot === project.shots[at]) return project
  const shots = project.shots.with(at, shot)
  return follow(project, { ...project, shots })
}

export const useEditor = create<EditorState>()((set, get) => ({
  project: initial,
  shotId: initial.shots[0].id,
  selection: { deviceId: initial.shots[0].devices[0]?.id ?? null, layerId: null },
  time: 0,
  playing: false,
  mode: 'image',
  tool: 'orbit',
  autoKey: false,
  dialog: null,
  past: [],
  future: [],
  saved: 'saved',

  commit(recipe, { merge, held } = {}) {
    const s = get()
    const edited = produce(s.project, recipe)
    if (edited === s.project) return
    const now = Date.now()
    const merged = !!merge && lastMerge.key === merge && (held || now - lastMerge.at < 1000) && s.past.length > 0
    const base = merged ? s.past.at(-1)!.project : s.project
    const project = follow(s.project, edited, base)
    // Choosing what is chosen already would leave a step that undoes nothing.
    if (alike(s.project, project)) return
    lastMerge = { key: merge ?? '', at: now }
    const shotId = project.shots.some((x) => x.id === s.shotId) ? s.shotId : project.shots[0].id
    set({
      project,
      shotId,
      selection: validSelection(project, shotId, s.selection),
      past: merged ? s.past : [...s.past.slice(-HISTORY), moment(s)],
      future: [],
      time: timeIn(project, shotId, s.time),
    })
  },

  shot(recipe, options) {
    const id = get().shotId
    get().commit((p) => {
      const shot = p.shots.find((x) => x.id === id)
      if (shot) recipe(shot)
    }, options)
  },

  setValue(path, value) {
    get().setValues({ [path]: value })
  },

  setValues(values, options) {
    const { shotId, autoKey, mode, project } = get()
    const shot = project.shots.find((x) => x.id === shotId)
    if (!shot) return
    const t = localTime(get())
    let next = shot
    for (const [path, value] of Object.entries(values)) {
      const track = shot.tracks[path] ?? []
      const animatable = typeof value === 'number' || (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))
      if (animatable && (track.length || (autoKey && mode === 'video'))) {
        const here = keyHere(get(), path)
        if (here?.v === value) continue
        const from = track.length ? track : beforeRecording(shot, path, t)
        next = { ...next, tracks: { ...next.tracks, [path]: placeKey(from, here?.t ?? t, value) } }
      } else next = setPath(next, path, value)
    }
    if (next === shot) return
    get().commit(
      (p) => {
        p.shots[p.shots.findIndex((x) => x.id === shotId)] = next
      },
      { merge: `value:${shotId}:${Object.keys(values).join()}`, ...options },
    )
  },

  toggleKey(path) {
    const t = localTime(get())
    const shot = currentShot(get())
    const keys = shot.tracks[path] ?? []
    const at = keyHere(get(), path)
    const value = keys.length ? sampleKeys(keys, t, path) : getPath(shot, path)
    if (typeof value !== 'number' && typeof value !== 'string') return
    get().shot((s) => {
      const next = at ? keys.filter((k) => k !== at) : placeKey(keys, t, value)
      if (next.length) s.tracks[path] = next
      else delete s.tracks[path]
    })
  },

  clearTrack(path) {
    get().shot((s) => {
      delete s.tracks[path]
    })
  },

  replace(project, { history = true } = {}) {
    arriveAll()
    const s = get()
    const shotId = project.shots[0].id
    lastMerge = { key: '', at: 0 }
    set({
      project,
      shotId,
      selection: validSelection(project, shotId, { deviceId: null, layerId: null }),
      past: history ? [...s.past, moment(s)] : [],
      future: [],
      time: 0,
      playing: false,
      mode: moves(project) ? 'video' : 'image',
      tool: 'orbit',
      autoKey: false,
    })
  },

  undo() {
    arriveAll()
    const s = get()
    const entry = s.past.at(-1)
    if (!entry) return
    lastMerge = { key: '', at: 0 }
    set({ ...travel(s, entry), past: s.past.slice(0, -1), future: [moment(s), ...s.future] })
  },

  redo() {
    arriveAll()
    const s = get()
    const [entry, ...rest] = s.future
    if (!entry) return
    lastMerge = { key: '', at: 0 }
    set({ ...travel(s, entry), past: [...s.past, moment(s)], future: rest })
  },

  selectShot(id) {
    if (id !== get().shotId) arriveAll()
    const { project, selection } = get()
    if (!project.shots.some((s) => s.id === id)) return
    set({ shotId: id, time: startOf(project, id), selection: validSelection(project, id, selection) })
  },

  select(patch) {
    set((s) => ({ selection: validSelection(s.project, s.shotId, { ...s.selection, ...patch }) }))
  },

  setTime(time, wanted) {
    const { project, shotId } = get()
    const T = Math.min(Math.max(0, time), totalDuration(project))
    const at = locate(inOrder(project), T)
    const shown = [at?.from.shot.id, at?.to?.shot.id]
    const nearer = at?.to && at.mix > 0.5 ? at.to.shot.id : (at?.from.shot.id ?? shotId)
    const active = wanted && shown.includes(wanted) ? wanted : nearer
    if (active === shotId) return set({ time: T })
    arriveAll()
    set((s) => ({ time: T, shotId: active, selection: validSelection(s.project, active, s.selection) }))
  },

  setPlaying: (playing) => set({ playing }),
  setMode: (mode) => set(mode === 'image' ? { mode, playing: false, autoKey: false } : { mode }),
  setTool: (tool) => set({ tool }),
  setAutoKey: (autoKey) => set({ autoKey }),
  // A dialog covers the film, and an export would have to share the engine with it.
  open: (dialog) => set({ dialog, playing: false }),
  setSaved: (saved) => set({ saved }),
}))

/* -------------------------------------------------------------- selectors */

/** Whether there is anything in a project that still pictures would not show. Several shots may be just that. */
export function moves({ assets, shots, soundtrack, loop }: Project): boolean {
  if (soundtrack || loop) return true
  const films = new Set(assets.filter((a) => a.kind === 'video').map((a) => a.id))
  const plays = (id: string | null | undefined) => !!id && films.has(id)
  return shots.some(
    (s, i) =>
      Object.keys(s.tracks).length > 0 ||
      (s.transition.type !== 'cut' && i < shots.length - 1) ||
      s.devices.some((d) => d.visible && (plays(d.screen.assetId) || plays(d.screen2?.assetId))),
  )
}

export const currentShot = (s: EditorState): Shot =>
  s.project.shots.find((x) => x.id === s.shotId) ?? s.project.shots[0]

export const currentDevice = (s: EditorState): DeviceInstance | undefined =>
  currentShot(s).devices.find((d) => d.id === s.selection.deviceId)

export const currentLayer = (s: EditorState): Layer | undefined =>
  currentShot(s).layers.find((l) => l.id === s.selection.layerId)

/** Playhead relative to the start of the current shot. */
export function localTime(s: EditorState): number {
  const seg = segments(s.project.shots).find((x) => x.shot.id === s.shotId)
  if (!seg) return 0
  // Snap to the frame grid so keys line up with what is exported.
  const { fps } = s.project.canvas
  return Math.round(Math.min(Math.max(0, s.time - seg.start), seg.shot.duration) * fps) / fps
}

/** A field as it looks at the playhead, animation included. */
export function valueAt(s: EditorState, path: string): unknown {
  const shot = currentShot(s)
  const keys = shot.tracks[path]
  return keys?.length ? sampleKeys(keys, localTime(s), path) : getPath(shot, path)
}

/** Where in the current shot the playhead goes to stand on a key at `t`. */
export function standOn(s: EditorState, t: number): number {
  const { shots, canvas } = s.project
  const shot = currentShot(s)
  // Where another shot follows, the frame at the end of this one shows that one already.
  const last = shot === shots.at(-1) || t > shot.duration + 1e-3 ? t : shot.duration - 1 / canvas.fps
  return Math.min(t, last)
}

/** The key of a field under the playhead, which stands on whole frames while keys may lie between two. */
export function keyHere(s: EditorState, path: string): Keyframe | undefined {
  const keys = currentShot(s).tracks[path]
  if (!keys?.length) return undefined
  const now = localTime(s)
  const near = keys.filter((k) => Math.abs(standOn(s, k.t) - now) < 0.5 / s.project.canvas.fps + 1e-6)
  return near.length > 1 ? near.sort((a, b) => Math.abs(a.t - now) - Math.abs(b.t - now))[0] : near[0]
}

/** `none` not animated, `off` animated without a key here, `on` a key sits under the playhead. */
export function keyState(s: EditorState, path: string): 'none' | 'off' | 'on' {
  if (!currentShot(s).tracks[path]?.length) return 'none'
  return keyHere(s, path) ? 'on' : 'off'
}

/** Shortest move that a recorded change makes by itself, in seconds. */
const SHORT_MOVE = 0.5

/**
 * The keys of a field that is recorded for the first time. What it was until
 * now stays: the change begins where the last move of its neighbours ended, or
 * else with the shot.
 */
function beforeRecording(shot: Shot, path: string, t: number): Keyframe[] {
  const value = getPath(shot, path)
  if (t < 1e-3 || (typeof value !== 'number' && typeof value !== 'string')) return []
  const [root, id] = path.split('.')
  const group = root === 'devices' || root === 'layers' ? `${root}.${id}.` : `${root}.`
  const near = Object.entries(shot.tracks).flatMap(([p, keys]) => (p.startsWith(group) ? keys.map((k) => k.t) : []))
  const from = Math.max(0, ...near.filter((at) => at <= t - SHORT_MOVE))
  return [{ t: from, v: value, ease: 'flow' }]
}

export const assetById = (s: EditorState, id: string | null): Asset | undefined =>
  id ? s.project.assets.find((a) => a.id === id) : undefined
