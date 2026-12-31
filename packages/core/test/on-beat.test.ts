import { describe, expect, it } from 'vitest'
import {
  type Project,
  type ProjectInput,
  type ShotInput,
  createProject,
  cutsOnBeat,
  evaluateShot,
  overlap,
  pulses,
  screenTiming,
  segments,
  splitShot,
  startsOver,
  totalDuration,
  withEndCard,
} from '../src'

const song = (rest: object = {}) => ({ assetId: 'song', beat: { tempo: 120, at: 0, bar: 4 }, ...rest })
const assets = [
  { id: 'song', name: 'song', kind: 'audio' as const, mime: 'audio/mpeg', duration: 60 },
  { id: 'clip', name: 'clip', kind: 'video' as const, mime: 'video/mp4', duration: 8 },
]
const film = (shots: ShotInput[], soundtrack: ProjectInput['soundtrack'] = song()): Project => createProject({ assets, shots, soundtrack })
const lasting = (...durations: number[]) => durations.map((duration) => ({ duration }))
/** Where the cuts are, in the middle of any transition. */
const cuts = ({ shots }: Project) =>
  segments(shots)
    .slice(1)
    .map(({ start }, i) => Number((start + overlap(shots[i], shots[i + 1]) / 2).toFixed(4)))
const times = ({ shots }: Project, shot: number, path: string) => shots[shot].tracks[path].map((k) => Number(k.t.toFixed(4)))
const onBeats = (project: Project) => {
  const beats = pulses(project.soundtrack!, 60, totalDuration(project))
  return cuts(project).every((c) => beats.some((b) => Math.abs(b.t - c) < 1e-3))
}

describe('cuts on the beat', () => {
  it('go to the nearest beat, or to a bar that is about as near, and the film stays as long as it was', () => {
    // Beats every half second, bars every two seconds. The first goes to a bar, the second is far from one.
    const { project, ...said } = cutsOnBeat(film(lasting(2.3, 2.6, 3.1)))!
    expect(cuts(project)).toEqual([2, 5])
    expect(totalDuration(project)).toBeCloseTo(8)
    expect(said).toMatchObject({ cuts: 2, on: 2, moved: 2 })
    expect(said.most).toBeCloseTo(0.3)
  })

  it('are right for a song that starts later, has its first beat elsewhere, or starts over', () => {
    const later = song({ trim: 3.2, beat: { tempo: 96, at: 0.31, bar: 4 } })
    const next = cutsOnBeat(film(lasting(2.3, 2.9, 3.1, 2.2), later))!
    expect(next.on).toBe(3)
    expect(onBeats(next.project)).toBe(true)
    // Three seconds are left of the song, and the second round begins off the grid of the first.
    const round = song({ trim: 57.3, loop: true })
    const looped = cutsOnBeat(film(lasting(2.3, 2.9, 3.1), round))!
    expect(looped.on).toBe(2)
    expect(onBeats(looped.project)).toBe(true)
  })

  it('stay where the song is over, and where nobody knows its beat', () => {
    const short = song({ trim: 57, loop: false })
    const { project, on, moved } = cutsOnBeat(film(lasting(2.3, 4.3, 3), short))!
    expect(cuts(project)).toEqual([2.5, 6.6])
    expect([on, moved]).toEqual([1, 1])
    expect(cutsOnBeat(film(lasting(2, 3), song({ beat: null })))).toBeNull()
    expect(cutsOnBeat(film(lasting(2, 3), null))).toBeNull()
    expect(cutsOnBeat(film(lasting(3)))).toBeNull()
  })

  it('never leave a shot too short to be seen', () => {
    const { project } = cutsOnBeat(film(lasting(1.2, 1.1, 0.4, 1.2, 3)))!
    const [a, b, c, d] = cuts(project)
    for (const length of [a, b - a, d - c]) expect(length).toBeGreaterThan(0.6)
    // It was short on purpose, and stays so.
    expect(c - b).toBeGreaterThan(0.23)
    expect(c - b).toBeLessThan(1.1)
  })

  it('are in the middle of a transition', () => {
    const fade = { type: 'fade' as const, duration: 0.6 }
    const { project } = cutsOnBeat(film([{ duration: 2.6, transition: fade }, { duration: 3, transition: fade }, { duration: 3 }]))!
    expect(onBeats(project)).toBe(true)
    expect(totalDuration(project)).toBeCloseTo(7.4)
    expect(project.shots.map((s) => s.transition.duration)).toEqual([0.6, 0.6, 0.6].map((d, i) => (i < 2 ? d : expect.any(Number))))
  })

  it('stay the second time', () => {
    const once = cutsOnBeat(film(lasting(2.3, 2.6, 3.1)))!.project
    const twice = cutsOnBeat(once)!
    expect(twice.project).toBe(once)
    expect(twice).toMatchObject({ on: 2, moved: 0, most: 0 })
  })

  it('leave everything in a shot in its place', () => {
    const tracks = { 'camera.yaw': [{ t: 0, v: 0 }, { t: 0.45, v: 5 }, { t: 1.35, v: 9 }], 'camera.zoom': [0, 0.75, 1.5, 2.25].map((t, i) => ({ t, v: 1 + (i % 2) })) }
    const { project } = cutsOnBeat(film([{ duration: 2.25, tracks }, { duration: 3 }]))!
    expect(project.shots[0].duration).toBe(2)
    expect(times(project, 0, 'camera.yaw')).toEqual([0, 0.4, 1.2])
    expect(times(project, 0, 'camera.zoom')).toEqual([0, 0.6667, 1.3333, 2])
  })
})

describe('cuts on the beat next to a recording', () => {
  const plays = (rest: object = {}) => ({ devices: [{ id: 'd', screen: { assetId: 'clip', ...rest } }] })

  it('do not show its beginning again', () => {
    // It ends with the shot, so the cut can only come earlier.
    const { project } = cutsOnBeat(film([{ duration: 7.8, ...plays({ videoStart: 0.2 }) }, { duration: 3 }]))!
    expect(cuts(project)[0]).toBeLessThan(7.8)
    expect(onBeats(project)).toBe(true)
  })

  it('keep keys at the moment of it they were set to', () => {
    const tracks = { 'camera.yaw': [{ t: 0.4, v: 0 }, { t: 1.3, v: 9 }] }
    const { project } = cutsOnBeat(film([{ duration: 2.25, tracks, ...plays() }, { duration: 3 }]))!
    expect(project.shots[0].duration).toBe(2)
    expect(times(project, 0, 'camera.yaw')).toEqual([0.4, 1.3])
  })

  it('leave the camera on its way to an area in step with what happens there', () => {
    const area = { id: 'a', deviceId: 'd', x: 0, y: 0, w: 0.5, h: 0.5, hold: 0.5, at: 1.5 }
    const move = [0, 0.8, 1.5, 2.6, 3.4].map((t, i) => ({ t, v: i }))
    const planned = { tracks: { 'camera.zoom': move, 'focus.point.0': move.slice(0, 4) }, motion: { areas: [area] }, ...plays() }
    const { project } = cutsOnBeat(film([{ duration: 3.4, ...planned }, { duration: 3 }], song({ beat: { tempo: 60, at: 0, bar: 3 } })))!
    expect(project.shots[0].duration).toBe(3)
    expect(times(project, 0, 'camera.zoom').slice(0, 3)).toEqual([0, 0.8, 1.5])
    expect(times(project, 0, 'camera.zoom').at(-1)).toBe(3)
    // Fields of one move that end earlier are still in step with the others.
    expect(times(project, 0, 'focus.point.0')[3]).toBe(times(project, 0, 'camera.zoom')[3])
  })

  const seconds = (project: Project, shot: number, t: number) => {
    const { shots } = project
    const { start, played } = screenTiming(shots[shot], `devices.${shots[shot].devices[0].id}.screen`, shots[shot].devices[0].screen, t)
    return start + played
  }

  it('let it run on where a shot was split', () => {
    const [first, second] = splitShot(film([{ duration: 6, ...plays() }]).shots[0], 2.3)
    const { project } = cutsOnBeat({ ...film(lasting(3, 3)), shots: [first, second] })!
    expect(cuts(project)).toEqual([2])
    expect(seconds(project, 1, 0)).toBeCloseTo(seconds(project, 0, 2))
    expect(project.shots[1].elapsed).toBeCloseTo(2)
  })

  it('take the cut to an end card along, which holds the last picture of the recording', () => {
    const { project, on } = cutsOnBeat(withEndCard(film([{ duration: 2.3 }, { duration: 3.4, ...plays() }])))!
    expect(on).toBe(2)
    expect(onBeats(project)).toBe(true)
    expect(project.shots[2].tracks['camera.panY'][1].t).toBe(1.3)
  })

  it('stay in the middle of a move that runs on through them', () => {
    const tracks = { 'camera.yaw': [{ t: 0, v: 0 }, { t: 6, v: 30 }] }
    const [first, second] = splitShot(film([{ duration: 6, tracks, ...plays() }]).shots[0], 2.3)
    const opening = film(lasting(1.8)).shots[0]
    const { project, on } = cutsOnBeat({ ...film(lasting(3, 3)), shots: [opening, first, second] })!
    const [, a, b] = project.shots
    expect(on).toBe(1)
    expect(a.duration).toBeCloseTo(2.3)
    expect(evaluateShot(b, 0).camera.yaw).toBeCloseTo(evaluateShot(a, a.duration).camera.yaw)
  })
})

it('holds for any film', () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const round = (v: number) => Number(v.toFixed(3))
  const types = ['cut', 'fade', 'slide'] as const
  for (let n = 0; n < 400; n++) {
    const shots: ShotInput[] = Array.from({ length: 2 + Math.floor(random() * 7) }, () => ({
      duration: round(0.3 + random() * 5),
      transition: { type: types[Math.floor(random() * 3)], duration: round(0.1 + random()) },
      devices: random() < 0.4 ? [{ id: 'd', screen: { assetId: 'clip', videoStart: round(random() * 4), videoLoop: random() < 0.7 } }] : [],
    }))
    const beat = { tempo: round(60 + random() * 120), at: round(random() * 3), bar: 3 + Math.floor(random() * 2) }
    const before = film(shots, song({ trim: round(random() * 40), beat }))
    if (n % 3 === 0) before.shots.splice(0, 1, ...splitShot(before.shots[0], before.shots[0].duration * 0.6))
    const { project, on, moved } = cutsOnBeat(before)!
    const [was, now] = [cuts(before), cuts(project)]
    expect(totalDuration(project)).toBeCloseTo(totalDuration(before), 4)
    const beats = pulses(project.soundtrack!, 60, totalDuration(project))
    expect(now.filter((c) => beats.some((b) => Math.abs(b.t - c) < 2e-3)).length).toBeGreaterThanOrEqual(on)
    expect(now.filter((c, i) => Math.abs(c - was[i]) > 2e-3).length).toBeLessThanOrEqual(moved)
    const lengths = (list: number[]) => [...list, totalDuration(before)].map((c, i) => c - (list[i - 1] ?? 0))
    for (const [i, length] of lengths(now).entries()) expect(length).toBeGreaterThan(Math.min(1, lengths(was)[i] * 0.6) - 2e-3)
    for (const [i, shot] of project.shots.entries()) {
      const old = before.shots[i]
      if (!startsOver(before, old, 0.02, old.duration - 0.02)) expect(startsOver(project, shot, 0.02, shot.duration - 0.02)).toBe(false)
    }
    const again = cutsOnBeat(project)!
    expect(again.on).toBeGreaterThanOrEqual(on)
  }
})
