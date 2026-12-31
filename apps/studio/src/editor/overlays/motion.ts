import {
  type FocusArea,
  type MotionFraming,
  type MotionRegion,
  type MotionStop,
  type Keyframe,
  type Plan,
  type Shot,
  autoMotion,
  changedByHand,
  createId,
  evaluateShot,
  groundHeight,
  isMotionPath,
  isPlanned,
  isTimed,
  locate,
  motionLength,
  motionStops,
  sampleKeys,
  SHORTEST_MOVE,
  segments,
  settledAt,
  shotFraming,
  withAutoMotion,
  withHandwork,
} from '@packshot/core'
import { original, produce } from 'immer'
import { create } from 'zustand'
import type { Engine } from '@/engine'
import { takeTurn } from '@/engine/export/session'
import { notify, report } from '@/lib/notices'
import { getEngine, whenEngine } from '@/store/engine'
import { type EditorState, currentShot, localTime, useEditor } from '@/store/store'
import { offerUndo } from '../offer-undo'
import { playPart, seek } from '../playback'
import { tellTimed, withTimedWords } from '../subject/words'
import { shotStart } from '../timeline/keys'
import { recordingLength } from '../timeline/recording'
import { type Edit, startEdit } from '../timeline/view'

/** Focus areas: what is selected, when the camera is there, and turning them into camera keyframes. */

/** When the camera rests on each area of a shot, as long as nothing about them changes. */
interface Schedule {
  motion: Shot['motion']
  duration: number
  stops: MotionStop[]
}

interface Areas {
  selected: string | null
  schedule: Schedule | null
  /** The last drag never got to a screen, so nothing came of it. */
  missed: boolean
}

export const useAreas = create<Areas>()(() => ({ selected: null, schedule: null, missed: false }))
export const selectArea = (selected: string | null) => useAreas.setState({ selected })

/** The schedule of a shot, or null until it has been worked out. */
export const stopsOf = ({ motion, duration }: Shot, schedule: Schedule | null): MotionStop[] | null =>
  schedule?.motion === motion && schedule.duration === duration ? schedule.stops : null

function setSchedule(shot: Shot, { framing, regions }: Measured): MotionStop[] | null {
  if (regions.length !== shot.motion.areas.length) return null
  const stops = motionStops(shot, framing, regions)
  useAreas.setState({ schedule: { motion: shot.motion, duration: shot.duration, stops } })
  return stops
}

/** Works out when the camera is where, for a shot that was opened or that an undo brought back. */
export const findStops = (id: string) =>
  queue(async () => {
    const shot = useEditor.getState().project.shots.find((s) => s.id === id)
    if (!shot?.motion.areas.length || stopsOf(shot, useAreas.getState().schedule)) return
    // An export has the devices somewhere else, and is not to be disturbed.
    const measured = await takeTurn(await whenEngine(), undefined, () => measure(shot))
    if (measured) setSchedule(shot, measured)
  })

/* --------------------------------------------------------------- measuring */

export interface Measured {
  framing: MotionFraming
  regions: MotionRegion[]
}

/** The devices last known to be loaded and in place. */
let prepared = ''

/** Where the areas of a shot are in the world, with the devices at rest. */
export async function measure(shot: Shot, canvas = useEditor.getState().project.canvas): Promise<Measured | null> {
  const engine = getEngine()
  if (!engine) return null
  // Devices that open or fly in are measured where they end up, not where the playhead finds them.
  const at = settledAt(shot)
  // Until a new model has loaded, the engine still answers for the one before it.
  const models = `${shot.id} ${shot.devices.map((d) => d.id + d.model)}`
  const state = useEditor.getState()
  const shown = locate(state.project, state.time)?.from.shot.id === shot.id
  const region: Engine['region'] =
    shown && at === 0 && models === prepared ? (...part) => engine.region(...part) : await engine.survey(shot, at)
  prepared = models
  const { width, height, fps } = canvas
  const regions = shot.motion.areas.flatMap((a) => {
    const part = region(a.deviceId, a.x, a.y, a.w, a.h)
    const screen = region(a.deviceId, 0, 0, 1, 1)
    return part && screen ? [{ ...part, screen, hold: a.hold, at: a.at, deviceId: a.deviceId }] : []
  })
  return { framing: { ...shotFraming(shot, width / height), floor: regions[0]?.floor ?? groundHeight(evaluateShot(shot, at)), fps }, regions }
}

/* ---------------------------------------------------------------- planning */

export interface PlanOptions {
  /** Makes room in the shot when the new plan needs it. `'fit'` also takes spare time away. */
  length?: 'grow' | 'fit'
  /** Changes the areas and leaves the camera for later. */
  areasOnly?: boolean
  /** Leaves out what somebody changed by hand in the move there was. */
  afresh?: boolean
  /** Changes with the same key replace each other while they wait, and undo together. */
  latest?: string
  /** The open shot, unless said otherwise. */
  shotId?: string
  /** Leaves it to the caller to say which words got another time. */
  quiet?: boolean
}

let session: Edit | null = null

/** Where the playhead was sent from here, and the area that is on show there. Null once a person has moved it. */
let sent: { id: string | null; time: number } | null = null
const isSent = () => sent?.time === useEditor.getState().time
const send = (time: number, id: string | null = null) => {
  seek(time)
  sent = { id, time: useEditor.getState().time }
}
/** Where the playhead was before areas needed it elsewhere. It goes back there when the tool is put away. */
let home: number | null = null

/** Points the camera of a shot at its areas again, with what somebody corrected in the move before. */
export function planned(shot: Shot, measured: Measured, length?: PlanOptions['length'], handwork?: Handwork): Shot {
  const { framing, regions } = measured
  // An area on a device without a screen cannot be framed, which is no reason to lose the animation.
  if (!regions.length && shot.motion.areas.length) return shot
  const { fps } = framing as { fps: number }
  const { areas } = shot.motion
  const timed = isTimed(areas)
  const needed = length && regions.length ? Math.ceil(motionLength(shot, framing, regions) * fps) / fps : 0
  // Whoever chose the time of the last area wants it in the film as it is.
  const grows = length === 'grow' && needed > shot.duration && !(timed && areas.at(-1)?.at !== null)
  let next = withAutoMotion({ ...shot, duration: grows || (needed && length === 'fit') ? needed : shot.duration }, framing, regions)
  if (regions.length === areas.length && areas.length) {
    const plan = planOf(next, next.tracks, measured)
    if (handwork) {
      const own = Object.entries(next.tracks).filter(([path]) => !isMotionPath(path))
      next = { ...next, tracks: { ...Object.fromEntries(own), ...withHandwork(plan, handwork.tracks, handwork.was) } }
    }
    for (const path of Object.keys(plan.tracks)) if (next.tracks[path]) plans.set(next.tracks[path], plan)
  }
  if (!timed || areas.every((a) => a.at !== null)) return next
  return { ...next, motion: { ...next.motion, areas: pinned(areas, motionStops(next, framing, regions)) } }
}

/* ---------------------------------------------------------- made by hand */

/** The plan each track was written by. Whoever changes a key makes another list of them, and undo brings the old one back. */
const plans = new WeakMap<readonly Keyframe[], Plan>()

const planOf = (shot: Shot, tracks: Shot['tracks'], { framing, regions }: Measured): Plan => ({
  tracks: Object.fromEntries(Object.entries(tracks).filter(([path]) => isMotionPath(path))),
  areas: shot.motion.areas,
  stops: motionStops(shot, framing, regions),
  duration: shot.duration,
})

/** The move of a shot as it was planned, worked out again for one that was opened from a file. */
async function lastPlan(shot: Shot): Promise<Plan | null> {
  const known = Object.values(shot.tracks).flatMap((keys) => plans.get(keys) ?? [])[0]
  if (known) return known
  const measured = await measure(shot)
  if (measured?.regions.length !== shot.motion.areas.length) return null
  return planOf(shot, autoMotion(shot, measured.framing, measured.regions), measured)
}

/** Whether at least one area is seen just as planned. If none is, the devices moved since, and nobody changed keys. */
const vouched = ({ tracks }: Shot, plan: Plan) =>
  plan.stops.some(({ from, to }) =>
    Object.entries(plan.tracks)
      .filter(([path]) => path.startsWith('camera.'))
      .every(([path, keys]) =>
        [from, to].every((t) => Math.abs(Number(sampleKeys(tracks[path] ?? [], t, path)) - Number(sampleKeys(keys, t, path))) < 1e-3),
      ),
  )

interface Handwork {
  tracks: Shot['tracks']
  was: Plan
}

/** What to carry over from the move of a shot into its next one: nothing, or `'lost'` when it cannot be told apart. */
export async function handworkIn(shot: Shot | undefined): Promise<Handwork | 'lost' | null> {
  if (!shot || !isPlanned(shot)) return null
  const known = Object.values(shot.tracks).some((keys) => plans.has(keys))
  const was = await lastPlan(shot)
  if (!was || !changedByHand(shot.tracks, was).length) return null
  return known || vouched(shot, was) ? { tracks: shot.tracks, was } : 'lost'
}

const tidy = (v: number) => Math.round(v * 1e4) / 1e4

/** The areas with the time each has now. From then on, moving one leaves the others where they are. */
export const pinned = (areas: readonly FocusArea[], stops: readonly MotionStop[] | null): FocusArea[] =>
  areas.map((a, i) => {
    const stop = stops?.[i]
    return a.at !== null || !stop ? a : { ...a, at: tidy(stop.from), hold: tidy(Math.min(a.hold, stop.to - stop.from)) }
  })

/** False when the areas could not be measured, and the camera moves the way it did before. */
async function plan(id: string, change: (shot: Shot) => void, { length, areasOnly, latest, afresh, quiet }: PlanOptions): Promise<boolean> {
  const find = (p: EditorState['project']) => p.shots.find((s) => s.id === id)
  const now = () => find(useEditor.getState().project)
  let measured: Measured | null = null
  // A drag plans many times. Each time counts from how things were before it.
  const handwork = areasOnly || afresh ? null : await handworkIn(session ? find(session.project) : now())
  // Measuring can take a while, and nobody has to hold still for it. Only devices that moved are measured again.
  for (let devices: Shot['devices'] | undefined; !areasOnly && devices !== now()?.devices; ) {
    const shot = now()
    if (!shot) return true
    devices = shot.devices
    measured = await measure(produce(shot, change))
    if (!measured) return false
  }
  const write = (p: EditorState['project']) => {
    const i = p.shots.findIndex((x) => x.id === id)
    if (i < 0) return
    const before = original(p.shots[i])!
    const shot = produce(before, change)
    if (!measured) p.shots[i] = shot
    else {
      const next = planned(shot, measured, length, handwork === 'lost' ? undefined : (handwork ?? undefined))
      p.shots[i] = withTimedWords(before, next).shot
    }
  }
  const before = now()
  if (session) session.set(write)
  else {
    useEditor.getState().commit(write, latest ? { merge: `areas:${latest}` } : {})
    if (before && !quiet) tell(before)
  }
  if (handwork === 'lost') offerUndo('handwork', 'The move was planned again. What you changed by hand is gone.')

  const shot = now()
  if (areasOnly || !measured || !shot) return true
  const stops = setSchedule(shot, measured)
  // Timings moved, so follow the area that is on show.
  if (stops && sent?.id && isSent()) goTo(shot, sent.id, stops)
  return !!stops
}

/** Says which words a move sends away or brings in later than `before`. Nobody has to hear it about a shot they left. */
function tell(before: Shot) {
  if (useEditor.getState().shotId === before.id) tellTimed(before)
}

let work: Promise<unknown> = Promise.resolve()
/** Runs work on camera moves one after another. */
export const queue = (job: () => unknown) => {
  work = work.then(job).catch((error) => report(error, 'The camera move could not be planned.'))
  return work
}
const waiting = new Map<string, (shot: Shot) => void>()

/** Changes areas or motion settings and plans the camera again. One change at a time, in order. */
export function updateMotion(change: (shot: Shot) => void, options: PlanOptions = {}): Promise<unknown> {
  const { latest, shotId = useEditor.getState().shotId } = options
  if (!latest) return queue(() => plan(shotId, change, options))
  const key = `${shotId} ${latest}`
  const queued = waiting.has(key)
  waiting.set(key, change)
  if (queued) return work
  return queue(() => {
    const newest = waiting.get(key)!
    waiting.delete(key)
    return plan(shotId, newest, options)
  })
}

/** Everything between `beginSession` and `endSession` is one undo step. Both take their turn in the queue. */
export const beginSession = (live = true) =>
  queue(() => {
    session = startEdit(live)
  })

export const endSession = (keep = true) =>
  queue(() => {
    const before = session?.project.shots.find((s) => s.id === useEditor.getState().shotId)
    if (keep) session?.end()
    else session?.cancel()
    session = null
    if (keep && before) tell(before)
  })

/** Puts the playhead where the camera rests on an area: in the middle, or at the moment somebody chose for it. */
function goTo(shot: Shot, id: string, stops: MotionStop[]) {
  const state = useEditor.getState()
  const index = shot.motion.areas.findIndex((a) => a.id === id)
  if (index < 0 || shot.id !== state.shotId) return
  const { from, to } = stops[index]
  const at = shot.motion.areas[index].at === null ? (from + to) / 2 : from
  state.setPlaying(false)
  send(shotStart(state) + Math.min(shot.duration - 1 / state.project.canvas.fps, at), id)
}

/** Moves the playhead to where the camera rests on an area. */
export const previewArea = (id: string) =>
  queue(async () => {
    const shot = currentShot(useEditor.getState())
    const measured = await measure(shot)
    const stops = measured && setSchedule(shot, measured)
    if (stops) goTo(shot, id, stops)
  })

/** The last moment that shows a shot by itself. Later than this the next one is already blending in. */
function lastMoment(state: EditorState, shot: Shot) {
  const [here, next] = segments(state.project.shots).filter((g) => g.shot.id === shot.id || g.start > shotStart(state))
  return Math.min(here.end, next?.start ?? here.end) - 1 / state.project.canvas.fps
}

/** Shows the frame the areas are easiest to draw on: the opening one, once the devices have arrived. */
export function showOpening() {
  const state = useEditor.getState()
  const shot = currentShot(state)
  const settled = settledAt(shot)
  state.setPlaying(false)
  state.selectShot(shot.id)
  const { time } = useEditor.getState()
  send(settled ? Math.max(time, Math.min(shotStart(state) + settled, lastMoment(state, shot))) : time)
}

/**
 * Gets ready for drawing. The playhead goes to the opening frame, unless somebody has found a moment of a recording:
 * what is drawn there is meant for then. Returns a function that puts the playhead back, if it was not moved since.
 */
export function enterAreas() {
  const state = useEditor.getState()
  const { time, shotId } = state
  const shot = currentShot(state)
  const local = localTime(state)
  const found = local > settledAt(shot) && time < lastMoment(state, shot) - 1e-6 && recordingLength(state.project, shot) !== null
  home ??= time
  // An area picked in the timeline is on show already.
  if (!sent?.id || !isSent()) {
    sent = null
    if (found) state.setPlaying(false)
    else showOpening()
  }
  return () => {
    if (home !== null && isSent() && useEditor.getState().shotId === shotId) useEditor.getState().setTime(home)
    home = null
    sent = null
  }
}

/** Takes an area up from the timeline: its outline on the picture, and the moment the camera is there. */
export function openArea(id: string) {
  const state = useEditor.getState()
  if (state.tool !== 'areas') home = state.time
  selectArea(id)
  void previewArea(id).then(() => useEditor.getState().setTool('areas'))
}

/** From now on the playhead goes wherever an area goes. */
export function follow(id: string) {
  const state = useEditor.getState()
  state.setPlaying(false)
  sent = { id, time: useEditor.getState().time }
}

/** The second of the shot that an area drawn now is meant for. Null when nobody has moved the playhead. */
export function chosenTime(state: EditorState): number | null {
  const at = localTime(state)
  const { duration } = currentShot(state)
  return (sent && sent.time === state.time) || at < SHORTEST_MOVE || at > duration - 0.05 || !onStage(state) ? null : tidy(at)
}

/* ------------------------------------------------------------------ facts */

/** True while the preview shows this shot and not the one it blends from. */
export function onStage(s: EditorState): boolean {
  return locate(s.project, s.time)?.from.shot.id === s.shotId
}

/** Whether planning again leaves the view as it is. If not, an edit would pull the picture from under the pointer. */
export function viewHolds(s: EditorState): boolean {
  const shot = currentShot(s)
  const [now, first] = [evaluateShot(shot, localTime(s)).camera, evaluateShot(shot, 0).camera]
  return (['yaw', 'pitch', 'zoom', 'panX', 'panY', 'panZ'] as const).every((k) => Math.abs(now[k] - first[k]) < 1e-3)
}

/* ------------------------------------------------------------------ edits */

export const SMALLEST = 0.02

export type Rect = Pick<FocusArea, 'x' | 'y' | 'w' | 'h'>

export function fitRect({ x, y, w, h }: Rect): Rect {
  const [fw, fh] = [w, h].map((v) => tidy(Math.min(1, Math.max(SMALLEST, v))))
  return { x: tidy(Math.min(1 - fw, Math.max(0, x))), y: tidy(Math.min(1 - fh, Math.max(0, y))), w: fw, h: fh }
}

export function addArea(deviceId: string, rect: Rect) {
  const state = useEditor.getState()
  const { shotId } = state
  const at = chosenTime(state)
  const area: FocusArea = { id: createId('area'), deviceId, hold: 1, at, ...fitRect(rect) }
  selectArea(area.id)
  return queue(async () => {
    session = startEdit(false)
    const now = () => useEditor.getState().project.shots.find((s) => s.id === shotId)
    const before = now()
    try {
      let stops: MotionStop[] | null = null
      // The others keep the time they have.
      if (at !== null && before?.motion.areas.some((a) => a.at === null)) {
        const measured = await measure(before)
        stops = measured && setSchedule(before, measured)
      }
      const insert = (s: Shot) => {
        if (at === null) return void s.motion.areas.push(area)
        const areas = pinned(s.motion.areas, stops)
        const later = areas.findIndex((a) => a.at !== null && a.at > at)
        s.motion.areas = areas.toSpliced(later < 0 ? areas.length : later, 0, area)
      }
      // On the picture at once. The camera takes a moment, because it has to be measured first.
      await plan(shotId, insert, { areasOnly: true })
      const moved = await plan(shotId, () => {}, { length: 'grow' }).catch((error) => void console.error(error))
      if (!moved) unplanned()
      // Another one drawn here without going anywhere else follows this one.
      else if (at !== null) sent = { id: area.id, time: useEditor.getState().time }
    } finally {
      session?.end()
      session = null
    }
    if (before) tell(before)
  })
}

/** Sends the camera to areas that somebody else thought of, and plays the film they make once. */
export async function visit(areas: FocusArea[]) {
  const before = currentShot(useEditor.getState())
  selectArea(null)
  const change = (s: Shot) => {
    s.motion.areas = areas
  }
  await updateMotion(change, { quiet: true })
  const state = useEditor.getState()
  if (state.shotId !== before.id || currentShot(state).motion.areas[0]?.id !== areas[0].id) return
  const many = areas.length > 1 ? `${areas.length} moments` : 'one moment'
  tellTimed(before, { id: 'moments', text: `The camera visits ${many} of your recording.` })
  const start = shotStart(state)
  playPart(start, start + currentShot(state).duration - 1 / state.project.canvas.fps)
}

const unplanned = () =>
  notify({
    id: 'unplanned',
    text: 'The area is there, but the camera could not be sent to it.',
    actions: [{ label: 'Try again', onSelect: () => void updateMotion(() => {}, { length: 'grow' }) }],
  })

export function removeArea(id: string) {
  if (useAreas.getState().selected === id) selectArea(null)
  return updateMotion((s) => {
    s.motion.areas = s.motion.areas.filter((a) => a.id !== id)
  })
}

export const changeArea = (id: string, patch: Partial<FocusArea>, options?: PlanOptions) =>
  updateMotion((s) => {
    const area = s.motion.areas.find((a) => a.id === id)
    if (area) Object.assign(area, patch)
  }, options)

/** Another place in the order. Times belong to the order, so the areas swap theirs. */
export const moveArea = (id: string, to: number) =>
  updateMotion((s) => {
    const { areas } = s.motion
    const from = areas.findIndex((a) => a.id === id)
    if (from < 0 || to < 0 || to >= areas.length) return
    const times = areas.map((a) => a.at)
    areas.splice(to, 0, ...areas.splice(from, 1))
    for (const [i, area] of areas.entries()) area.at = times[i]
  })

/* ------------------------------------------------------------------- times */

/** Least room between two areas, for the camera to get from one to the other. */
const GAP = SHORTEST_MOVE

/** How far one end of an area can go before it meets a neighbour or the end of the shot. `stops` is how things are. */
export function reachOf({ duration }: Pick<Shot, 'duration'>, stops: readonly Pick<Block, 'from' | 'to'>[], index: number) {
  const { from, to } = stops[index]
  const after = stops[index + 1]
  const end = after ? after.from - GAP : duration
  return {
    /** Of the whole area, which keeps its length. */
    from: [index ? stops[index - 1].to + GAP : GAP, Math.max(from, end - (to - from))],
    /** Of its end. */
    to: [from + SHORTEST_REST, Math.max(to, end)],
  } as const
}
const SHORTEST_REST = 0.1

export interface Block {
  from: number
  /** The end of the rest that was asked for. */
  to: number
  /** The camera leaves here, which is later when there is time to spare. */
  leaves: number
  /** The move to it had to be a short one. */
  hurried: boolean
}

/** The areas as a timeline shows them. Until a change is worked out, they are where they were. */
export const blocksOf = ({ motion: { areas } }: Shot, schedule: Schedule | null): (Block | null)[] =>
  areas.map((a) => {
    const stop = schedule?.stops[schedule.motion.areas.findIndex((b) => b.id === a.id)]
    const from = stop?.from ?? a.at
    if (from === null) return null
    const leaves = stop?.to ?? from + a.hold
    return { from, to: a.at === null ? leaves : Math.min(from + a.hold, leaves), leaves, hurried: stop?.hurried ?? false }
  })

/** Gives an area another time. All others keep the ones they had when this began. */
export function timeArea(id: string, { from, to }: { from: number; to: number }, before: readonly FocusArea[], latest: string) {
  return updateMotion(
    (s) => {
      const times = new Map(before.map((a) => [a.id, a]))
      for (const area of s.motion.areas) {
        const { at, hold } = times.get(area.id) ?? area
        Object.assign(area, area.id === id ? { at: tidy(from), hold: tidy(to - from) } : { at, hold })
      }
    },
    { latest },
  )
}

/** Lets the areas share the shot between them again. */
export const spaceEvenly = () =>
  updateMotion((s) => {
    for (const area of s.motion.areas) area.at = null
  })
