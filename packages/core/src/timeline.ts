import { curveFrom, ease, growsByRatio } from './anim'
import type { Keyframe, Project, Shot, Soundtrack, Tracks, Transition } from './schema'

export interface Segment {
  shot: Shot
  index: number
  /** Global start time. */
  start: number
  end: number
}

/** Usable overlap between a shot and the next one. */
export function overlap(a: Shot, b: Shot | undefined): number {
  if (!b || a.transition.type === 'cut') return 0
  return Math.min(a.transition.duration, a.duration * 0.5, b.duration * 0.5)
}

export function segments(shots: readonly Shot[]): Segment[] {
  const out: Segment[] = []
  let cursor = 0
  shots.forEach((shot, index) => {
    out.push({ shot, index, start: cursor, end: cursor + shot.duration })
    cursor += shot.duration - overlap(shot, shots[index + 1])
  })
  return out
}

export function totalDuration(project: Pick<Project, 'shots'>): number {
  return segments(project.shots).at(-1)?.end ?? 0
}

/* ------------------------------------------------------------------ loops */

/** What decides which picture a film shows when. */
export type Film = Pick<Project, 'shots'> & Partial<Pick<Project, 'loop'>>

/** Seconds at the end of a film that loops in which it turns into its beginning. They are part of the last shot. */
export function returning({ shots, loop }: Film): number {
  const last = shots.at(-1)
  return last && loop && loop.type !== 'cut' ? Math.min(loop.duration, last.duration * 0.5) : 0
}

/** Movements that go on as they began can begin earlier as well. */
const STEADY = [0.5, 1.5]
const MOVING = /^(camera|devices\.[^.]+\.(position|rotation|scale))\b/

/** The key a movement would have had `lead` seconds before its first one. Null for whatever starts from rest. */
function before(keys: readonly Keyframe[], lead: number, path: string): Keyframe | null {
  const [a, b] = keys
  if (!b || a.t > 1e-3 || typeof a.v !== 'number' || typeof b.v !== 'number' || !MOVING.test(path)) return null
  const x = lead / (b.t - a.t)
  const speed = ease(curveFrom(keys, 0, path), 0.01) / 0.01
  if (x > 0.5 || speed < STEADY[0] || speed > STEADY[1]) return null
  const v = growsByRatio(path, a.v, b.v) ? a.v * (a.v / b.v) ** (speed * x) : a.v - (b.v - a.v) * speed * x
  return { t: 0, v, ease: 'linear' }
}

const openings = new WeakMap<Shot, { lead: number; shot: Shot }>()

/**
 * The first shot as the end of a film turns into it, `lead` seconds before the film starts over. Recordings and
 * entrances wait for that moment, and whatever moves steadily from the start is on its way already.
 */
function opening(shot: Shot, lead: number): Shot {
  const known = openings.get(shot)
  if (known?.lead === lead) return known.shot
  const tracks: Tracks = {}
  for (const [path, keys] of Object.entries(shot.tracks)) {
    if (path.endsWith('.videoSpeed')) continue
    const first = before(keys, lead, path)
    tracks[path] = [...(first ? [first] : []), ...keys.map((k) => ({ ...k, t: k.t + lead }))]
  }
  const devices = shot.devices.map((d) => ({
    ...d,
    screen: { ...d.screen, videoSpeed: 0 },
    ...(d.screen2 && { screen2: { ...d.screen2, videoSpeed: 0 } }),
  }))
  const early = { ...shot, devices, tracks, elapsed: shot.elapsed - lead }
  openings.set(shot, { lead, shot: early })
  return early
}

/* ------------------------------------------------------------------ music */

/** Fade lengths that never overlap, however short the project is. */
export function fades({ fadeIn, fadeOut }: Pick<Soundtrack, 'fadeIn' | 'fadeOut'>, total: number) {
  const out = fadeOut ?? ending(total)
  const k = Math.min(1, total / Math.max(1e-6, fadeIn + out))
  return { fadeIn: fadeIn * k, fadeOut: out * k }
}

/** Seconds music takes to end with a film. One second is heard as a mistake, and more than three as another part. */
const ending = (total: number) => Math.min(3, total / 4)

/** Too short to hear, and long enough for the speaker not to click. */
const CLICK = 0.02
/** A fade in up to here only softens the start. In music that runs on it would be a gap in every round. */
const SOFT = 0.2
/** Seconds a bar may be off without anybody noticing. */
const CLOSE = 0.03

/** Whether the music of a film that loops can run on from its end into its beginning: after whole bars, or all of the song. */
export function musicRunsOn(project: Pick<Project, 'shots' | 'assets' | 'soundtrack'>): boolean {
  const { soundtrack: track, assets, shots } = project
  const length = (assets.find((a) => a.id === track?.assetId)?.duration ?? 0) - (track?.trim ?? 0)
  if (!track || length <= 0) return false
  const total = totalDuration({ shots })
  if (!track.loop && total > length) return false
  const gone = total % length
  const whole = (t: number, every: number) => Math.abs(t - Math.round(t / every) * every) < CLOSE
  return whole(total, length) || (!!track.beat && whole(gone, (track.beat.bar * 60) / track.beat.tempo))
}

/** Seconds over which the music of a project comes and goes. Left alone, it ends the way the film does. */
export function musicFades(project: Pick<Project, 'shots' | 'assets' | 'soundtrack' | 'loop'>) {
  const { soundtrack: track, loop } = project
  const total = totalDuration(project)
  if (!track) return { fadeIn: 0, fadeOut: 0 }
  if (!loop || track.fadeOut !== null) return fades(track, total)
  if (!musicRunsOn(project)) return fades({ ...track, fadeOut: Math.max(0.5, returning(project)) }, total)
  return fades({ fadeIn: track.fadeIn > SOFT ? track.fadeIn : Math.min(track.fadeIn, CLICK), fadeOut: CLICK }, total)
}

/**
 * The project as it is written to a file with `fps` frames a second. The end of a film that loops falls on a frame, so
 * that from the last one to the first it is as far as between any other two.
 */
export function finished(project: Project, fps: number): Project {
  const { soundtrack, loop, shots } = project
  const last = shots.at(-1)
  if (!loop || !last) return project
  const total = totalDuration(project)
  const duration = last.duration + Math.max(1, Math.round(total * fps)) / fps - total
  return {
    ...project,
    soundtrack: soundtrack && { ...soundtrack, ...musicFades(project) },
    shots: shots.with(-1, { ...last, duration }),
  }
}

/* ---------------------------------------------------------------- moments */

export interface Located {
  from: { shot: Shot; index: number; t: number }
  /** Present while two shots overlap. Where a film loops, the last one overlaps with the first. */
  to?: { shot: Shot; index: number; t: number }
  mix: number
  transition: Transition | null
}

/** Finds which shot, or pair of shots, is on screen at global time `time`. */
export function locate(project: Film, time: number): Located | null {
  const segs = segments(project.shots)
  if (!segs.length) return null
  const last = segs[segs.length - 1]
  const T = Math.min(Math.max(0, time), last.end)
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]
    const next = segs[i + 1]
    if (T >= seg.end && next) continue
    const from = { shot: seg.shot, index: i, t: Math.min(T - seg.start, seg.shot.duration) }
    if (next && T >= next.start) {
      const span = seg.end - next.start
      return {
        from,
        to: { shot: next.shot, index: i + 1, t: T - next.start },
        mix: span > 0 ? (T - next.start) / span : 1,
        transition: seg.shot.transition,
      }
    }
    const lead = next ? 0 : returning(project)
    const t = T - (last.end - lead)
    if (!lead || t < 0) return { from, mix: 0, transition: null }
    return { from, to: { shot: opening(segs[0].shot, lead), index: 0, t }, mix: t / lead, transition: project.loop! }
  }
  return { from: { shot: last.shot, index: segs.length - 1, t: last.shot.duration }, mix: 0, transition: null }
}
