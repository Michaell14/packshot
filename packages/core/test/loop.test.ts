import { describe, expect, it } from 'vitest'
import {
  type Project,
  type ProjectInput,
  Project as ProjectSchema,
  createProject,
  endOnBar,
  evaluateShot,
  fades,
  finished,
  locate,
  musicFades,
  musicRunsOn,
  returning,
  runCommand,
  screenTiming,
  totalDuration,
} from '../src'

const FADE = { type: 'fade' as const, duration: 0.6 }
const LINE = { ease: 'linear' as const }

/** A drift, a headline that comes in and a recording, and then something calm. */
const film = (more: ProjectInput = {}): Project =>
  createProject({
    assets: [{ id: 'take', kind: 'video', name: 'take', duration: 30 }],
    shots: [
      {
        duration: 4,
        devices: [{ id: 'd', screen: { assetId: 'take', videoStart: 2 } }],
        layers: [{ id: 't', type: 'text', text: 'Tide' }],
        tracks: {
          'camera.yaw': [{ t: 0, v: 10, ...LINE }, { t: 4, v: 30 }],
          'camera.zoom': [{ t: 0, v: 1 }, { t: 2, v: 2 }],
          'layers.t.opacity': [{ t: 0, v: 0, ...LINE }, { t: 0.5, v: 1 }],
        },
      },
      { duration: 5 },
    ],
    loop: FADE,
    ...more,
  })

describe('a film that loops', () => {
  it('turns into its beginning over the end of its last shot, and is no longer for it', () => {
    const p = film()
    expect(returning(p)).toBe(0.6)
    expect(totalDuration(p)).toBe(9)
    expect(locate(p, 8.3)).toMatchObject({ from: { index: 1, t: expect.closeTo(4.3, 6) }, mix: 0, transition: null })
    expect(locate(p, 8.3)!.to).toBeUndefined()
    const at = locate(p, 8.7)!
    expect(at).toMatchObject({ from: { index: 1 }, to: { index: 0 }, transition: { type: 'fade' } })
    expect([at.from.t, at.to!.t, at.mix].map((v) => Number(v.toFixed(6)))).toEqual([4.7, 0.3, 0.5])
    expect(at.to!.shot.id).toBe(p.shots[0].id)
    // The stage and its caches go by the object, so it has to be the same one from frame to frame.
    expect(locate(p, 8.8)!.to!.shot).toBe(at.to!.shot)
  })

  it('has got to its first picture when it ends', () => {
    const p = film()
    const { from, to, mix } = locate(p, totalDuration(p))!
    expect(from.index).toBe(1)
    expect(mix).toBeCloseTo(1, 9)
    const [first] = p.shots
    const { camera, layers } = evaluateShot(to!.shot, to!.t)
    expect(camera).toEqual({ ...evaluateShot(first, 0).camera, yaw: expect.closeTo(10, 9) })
    expect(layers).toEqual(evaluateShot(first, 0).layers)
    expect(to!.shot.elapsed + to!.t).toBeCloseTo(first.elapsed, 9)
  })

  it('is moving already where it begins with a movement, and waits with what starts from rest', () => {
    const { shot } = locate(film(), 8.7)!.to!
    const early = evaluateShot(shot, 0.1)
    // Half a second before the start, at five degrees a second.
    expect(early.camera.yaw).toBeCloseTo(7.5, 1)
    expect(early.camera.zoom).toBe(1)
    expect(early.layers[0]).toMatchObject({ opacity: 0 })
    const timing = (t: number) => screenTiming(shot, 'devices.d.screen', shot.devices[0].screen, t)
    expect([0, 0.3, 0.6].map((t) => timing(t).start + timing(t).played)).toEqual([2, 2, 2])
  })

  it('takes half of a short shot at most, and nothing with a cut', () => {
    const one = film({ shots: [{ duration: 1 }] })
    expect(returning(one)).toBe(0.5)
    expect(locate(one, 0.75)).toMatchObject({ from: { index: 0 }, to: { index: 0 }, mix: 0.5 })
    expect(returning(film({ loop: { type: 'cut' } }))).toBe(0)
    expect(locate(film({ loop: { type: 'cut' } }), 8.9)!.to).toBeUndefined()
  })

  it('leaves files from before as they are', () => {
    const { loop: _, ...old } = JSON.parse(JSON.stringify(film({ shots: [{ transition: FADE }] })))
    const p = ProjectSchema.parse(old)
    expect(p.loop).toBeNull()
    expect(finished(p, 30)).toBe(p)
    expect(locate(p, 3.9)!.to).toBeUndefined()
    expect(ProjectSchema.parse({ ...old, soundtrack: { assetId: 'song' } }).soundtrack!.fadeOut).toBe(1)
  })

  it('ends on a frame in a file, whatever that is written with', () => {
    const p = film({ shots: [{ duration: 2.4 }, { duration: 3.137 }] })
    for (const fps of [10, 23.976, 24, 25, 30, 50, 60]) {
      const frames = totalDuration(finished(p, fps)) * fps
      expect(frames).toBeCloseTo(Math.round(frames), 6)
      expect(Math.abs(totalDuration(finished(p, fps)) - totalDuration(p))).toBeLessThanOrEqual(0.5 / fps + 1e-9)
    }
  })
})

describe('music at the end', () => {
  const beat = { tempo: 120, at: 0, bar: 4 }
  const scored = (more: ProjectInput = {}, track: object = {}) =>
    film({
      assets: [{ id: 'song', kind: 'audio', name: 'song', duration: 24 }],
      shots: [{ duration: 9 }],
      loop: null,
      soundtrack: { assetId: 'song', fadeIn: 0, fadeOut: null, beat, ...track },
      ...more,
    })

  it('takes a quarter of a short film to go, three seconds of a long one, and what somebody asks for', () => {
    expect([4, 8, 12, 60].map((total) => fades({ fadeIn: 0, fadeOut: null }, total).fadeOut)).toEqual([1, 2, 3, 3])
    expect(musicFades(scored()).fadeOut).toBe(2.25)
    expect(musicFades(scored({}, { fadeOut: 1 })).fadeOut).toBe(1)
    expect(musicFades(scored({ loop: FADE }, { fadeOut: 1 })).fadeOut).toBe(1)
  })

  it('runs on into the beginning after whole bars or the whole song, and else goes with the picture', () => {
    const ends = (duration: number, track?: object) => {
      const p = scored({ loop: FADE, shots: [{ duration }] }, track)
      return [musicRunsOn(p), musicFades(p).fadeOut]
    }
    expect(ends(8)).toEqual([true, 0.02])
    expect(ends(24)).toEqual([true, 0.02])
    expect(ends(24, { beat: null })).toEqual([true, 0.02])
    expect(ends(9)).toEqual([false, 0.6])
    expect(ends(8, { beat: null })).toEqual([false, 0.6])
    expect(ends(30, { loop: false })).toEqual([false, 0.6])
  })

  it('has no gap where it runs on, unless somebody asked for a long fade in', () => {
    const fadeIn = (duration: number, track: object) =>
      musicFades(scored({ loop: FADE, shots: [{ duration }] }, track)).fadeIn
    expect(fadeIn(8, { fadeIn: 0.2 })).toBe(0.02)
    expect(fadeIn(8, { fadeIn: 0 })).toBe(0)
    expect(fadeIn(8, { fadeIn: 1 })).toBe(1)
    expect(fadeIn(9, { fadeIn: 0.2 })).toBe(0.2)
  })

  it('is written to a file the way it is heard', () => {
    const p = scored({ loop: FADE, shots: [{ duration: 8 }] })
    expect(finished(p, 30).soundtrack!.fadeOut).toBe(0.02)
    const soft = scored({ loop: FADE, shots: [{ duration: 8 }] }, { fadeIn: 0.2 })
    expect(finished(soft, 30).soundtrack!.fadeIn).toBe(0.02)
  })

  it('can have the film end on the bar next to where it ends', () => {
    const p = scored({ loop: FADE, shots: [{ duration: 4 }, { duration: 4.7 }] })
    const next = endOnBar(p)!
    expect(next.shots.map((s) => s.duration)).toEqual([4, 4])
    expect(musicRunsOn(next)).toBe(true)
    expect(endOnBar(next)).toBeNull()
    expect(totalDuration(endOnBar(scored({ shots: [{ duration: 9.4 }] }))!)).toBe(10)
    // The last shot would hardly be there.
    expect(totalDuration(endOnBar(scored({ shots: [{ duration: 8 }, { duration: 0.8 }] }))!)).toBe(10)
    expect(endOnBar(scored({}, { beat: null }))).toBeNull()
  })
})

describe('the end of a film for whoever sets it by command', () => {
  const p = film({ loop: null })

  it('loops with what is asked for, or a crossfade, and stops again', () => {
    const { project, summary } = runCommand(p, 'set_transition', { atEnd: 'loop' })
    expect(project.loop).toEqual({ type: 'fade', duration: 0.6, color: '#000000' })
    expect(summary).toContain('its last 0.6 s turn into its first picture (fade)')
    const dipped = runCommand(project, 'set_transition', { atEnd: 'loop', type: 'dip', color: '#ffffff' }).project
    expect(dipped.loop).toEqual({ type: 'dip', duration: 0.6, color: '#ffffff' })
    expect(dipped.shots).toBe(p.shots)
    expect(runCommand(dipped, 'get_project', {}).summary).toContain('loops with dip 0.6 s')
    expect(runCommand(dipped, 'set_transition', { atEnd: 'stop' }).project.loop).toBeNull()
  })

  it('is no business of a shot', () => {
    expect(() => runCommand(p, 'set_transition', { atEnd: 'loop', allCuts: true })).toThrow(/end of the film/)
  })
})
