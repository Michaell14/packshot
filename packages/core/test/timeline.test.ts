import { describe, expect, it } from 'vitest'
import {
  LONGEST,
  type Shot,
  type ShotInput,
  changeTransition,
  cloneShot,
  createProject,
  createShot,
  evaluateShot,
  locate,
  overlap,
  playedTime,
  screenTiming,
  segments,
  cutMoves,
  fitMoves,
  setLength,
  shareTransition,
  sourceTime,
  splitShot,
  stretchShot,
  totalDuration,
  trimStart,
} from '../src'

const shot = (duration: number, transition: ShotInput['transition'] = {}, rest: ShotInput = {}): Shot =>
  createShot({ duration, transition, ...rest })
const fade = (duration: number) => ({ type: 'fade' as const, duration })

describe('segments', () => {
  it('lays cuts end to end', () => {
    const s = segments([shot(2), shot(3), shot(1)])
    expect(s.map((x) => [x.start, x.end])).toEqual([
      [0, 2],
      [2, 5],
      [5, 6],
    ])
  })

  it('overlaps shots during a transition', () => {
    const shots = [shot(4, fade(1)), shot(4)]
    expect(segments(shots)[1].start).toBe(3)
    expect(totalDuration({ shots })).toBe(7)
  })

  it('never lets a transition eat more than half of either shot', () => {
    expect(overlap(shot(4, fade(5)), shot(1))).toBe(0.5)
    expect(overlap(shot(0.4, fade(5)), shot(10))).toBeCloseTo(0.2)
  })

  it('ignores the transition of the last shot', () => {
    expect(totalDuration({ shots: [shot(4, fade(1))] })).toBe(4)
    expect(totalDuration({ shots: [] })).toBe(0)
  })
})

describe('locate', () => {
  const shots = [shot(4, fade(1)), shot(4), shot(2)]

  it('finds a single shot away from transitions', () => {
    const at = locate({ shots }, 1)!
    expect(at.from.index).toBe(0)
    expect(at.from.t).toBe(1)
    expect(at.to).toBeUndefined()
    expect(at.transition).toBeNull()
  })

  it('returns both shots and the mix during a transition', () => {
    const at = locate({ shots }, 3.25)!
    expect([at.from.index, at.to?.index]).toEqual([0, 1])
    expect(at.from.t).toBeCloseTo(3.25)
    expect(at.to?.t).toBeCloseTo(0.25)
    expect(at.mix).toBeCloseTo(0.25)
    expect(at.transition?.type).toBe('fade')
  })

  it('switches exactly on a cut', () => {
    expect(locate({ shots }, 6.9999)!.from.index).toBe(1)
    const at = locate({ shots }, 7)!
    expect([at.from.index, at.from.t]).toEqual([2, 0])
  })

  it('clamps to the ends', () => {
    expect(locate({ shots }, -3)!.from).toMatchObject({ index: 0, t: 0 })
    expect(locate({ shots }, 99)!.from).toMatchObject({ index: 2, t: 2 })
    expect(locate({ shots: [] }, 0)).toBeNull()
  })

  it('covers every moment with rising mixes', () => {
    let mix = 0
    for (let t = 3; t < 4; t += 0.05) {
      const at = locate({ shots }, t)!
      expect(at.mix).toBeGreaterThanOrEqual(mix)
      mix = at.mix
    }
  })
})

/** A shot with something moving in each of the ways that matter to a cut. */
const animated = () => {
  const s = shot(4, fade(0.5), {
    devices: [{ id: 'd', screen: { assetId: 'clip', videoSpeed: 2, videoStart: 1 } }],
    layers: [{ id: 'l', type: 'text' }],
    focus: { target: 'point', deviceId: 'd' },
    motion: { areas: [{ id: 'a', deviceId: 'd', x: 0, y: 0, w: 1, h: 1 }] },
  })
  s.tracks = {
    'camera.yaw': [
      { t: 0.5, v: 0, ease: 'smooth' },
      { t: 3.5, v: 90, ease: 'out' },
    ],
    'devices.d.pose.lid': [{ t: 1, v: 20, ease: 'smooth' }],
    'layers.l.color': [
      { t: 0, v: '#000000', ease: 'expo' },
      { t: 4, v: '#ffffff', ease: 'smooth' },
    ],
    'layers.l.opacity': [
      { t: 0, v: 0, ease: 'hold' },
      { t: 3, v: 1, ease: 'linear' },
    ],
    'camera.zoom': [
      { t: 0, v: 1, ease: 'smooth' },
      { t: 4, v: 5, ease: 'smooth' },
    ],
    'camera.lens': [
      { t: 0, v: 24, ease: 'smooth' },
      { t: 4, v: 105, ease: 'smooth' },
    ],
  }
  return s
}

/** The moment of a recording of `length` seconds that a screen shows. */
const footage = (s: Shot, t: number, length: number, slot: 'screen' | 'screen2' = 'screen') => {
  const [d] = s.devices
  return sourceTime(screenTiming(s, `devices.${d.id}.${slot}`, evaluateShot(s, t).devices[0][slot]!, t), length)
}

describe('cloneShot', () => {
  it('renews every id and keeps references intact', () => {
    const a = animated()
    const b = cloneShot(a)
    const d = b.devices[0].id
    expect(d).not.toBe('d')
    expect(b.id).not.toBe(a.id)
    expect(b.focus.deviceId).toBe(d)
    expect(b.motion.areas[0].deviceId).toBe(d)
    expect(Object.keys(b.tracks)).toEqual([
      'camera.yaw',
      `devices.${d}.pose.lid`,
      `layers.${b.layers[0].id}.color`,
      `layers.${b.layers[0].id}.opacity`,
      'camera.zoom',
      'camera.lens',
    ])
    expect(evaluateShot(b, 2).camera).toEqual(evaluateShot(a, 2).camera)
  })
})

describe('trimStart', () => {
  it('never leaves less than the shortest shot there can be', () => {
    for (const duration of [4.1, 3.3, 5.7, 0.3]) expect(trimStart(createShot({ duration }), 9).duration).toBeGreaterThanOrEqual(0.1)
  })

  it.each([0.2, 0.5, 1.3, 2.4, 3.6])('looks the same after cutting %s s', (by) => {
    const a = animated()
    const b = trimStart(a, by)
    expect(b.duration).toBeCloseTo(4 - by)
    for (let t = 0.05; t <= b.duration; t += 0.1) {
      const [x, y] = [evaluateShot(a, t + by), evaluateShot(b, t)]
      expect(Math.abs(x.camera.yaw - y.camera.yaw)).toBeLessThan(0.7)
      expect(Math.abs(y.camera.zoom / x.camera.zoom - 1)).toBeLessThan(0.01)
      expect(Math.abs(y.camera.lens / x.camera.lens - 1)).toBeLessThan(0.01)
      expect(y.devices[0].pose.lid).toBe(20)
      expect(y.layers[0].opacity).toBe(x.layers[0].opacity)
    }
    for (const keys of Object.values(b.tracks)) expect(keys[0].t).toBeGreaterThanOrEqual(0)
  })

  it('keeps screen recordings in sync', () => {
    expect(trimStart(animated(), 1.5).devices[0].screen.videoStart).toBe(4)
  })

  it('adds time in front', () => {
    const a = animated()
    const b = trimStart(a, -1)
    expect(b.duration).toBe(5)
    expect(b.tracks['camera.yaw'][0].t).toBe(1.5)
    // At double speed a second reaches further back than the recording goes, so its first frame holds.
    expect(footage(b, 0.25, 20)).toBe(0)
    for (const t of [0.5, 1, 3]) expect(footage(b, t + 1, 20)).toBeCloseTo(footage(a, t, 20), 6)
    expect(trimStart(b, 1).devices).toEqual(trimStart(a, 0).devices)
  })

  it('keeps drift and moving backdrops where they were', () => {
    const b = trimStart(trimStart(animated(), 1.5), 0.5)
    expect(b.elapsed).toBeCloseTo(2)
    expect(trimStart(b, -5).elapsed).toBe(0)
  })

  it('always leaves something, and never more than a shot can last', () => {
    expect(trimStart(animated(), 100).duration).toBeCloseTo(0.1)
    expect(trimStart(animated(), -1000).duration).toBe(LONGEST)
    const film = createProject({ shots: [{ id: 'long', duration: LONGEST }, {}] })
    expect(changeTransition(film, 'long', { type: 'fade', duration: 1 }).shots[0].duration).toBe(LONGEST)
  })
})

describe('splitShot', () => {
  it('plays back like the original', () => {
    const a = animated()
    const [x, y] = splitShot(a, 1.7)
    expect(x.duration + y.duration).toBeCloseTo(4)
    expect(x.transition.type).toBe('cut')
    expect(y.transition).toEqual(a.transition)
    expect(evaluateShot(x, 1.7).camera.yaw).toBeCloseTo(evaluateShot(y, 0).camera.yaw, 4)
    expect(evaluateShot(y, 0).camera.zoom).toBeCloseTo(evaluateShot(x, 1.7).camera.zoom, 9)
    expect(evaluateShot(y, 0).camera.lens).toBeCloseTo(evaluateShot(x, 1.7).camera.lens, 9)
    expect(evaluateShot(y, 1).camera.yaw).toBeCloseTo(evaluateShot(a, 2.7).camera.yaw, 0)
    expect(y.devices[0].id).not.toBe(x.devices[0].id)
    expect(y.elapsed).toBeCloseTo(1.7)
  })

  it.each([2, 5, 8.5])('keeps recordings running when cut at %s s', (at) => {
    const screen = { assetId: 'clip', videoStart: 0.5 }
    const s = shot(10, {}, { devices: [{ id: 'd', screen, screen2: { ...screen, videoLoop: false, videoStart: 0 } }] })
    s.tracks = {
      'devices.d.screen.videoSpeed': [
        { t: 1, v: 1, ease: 'smooth' },
        { t: 7, v: 3, ease: 'smooth' },
      ],
    }
    const [x, y] = splitShot(s, at)
    // The first pass through a 3 second clip is over long before the end.
    for (let t = 0.05; t < y.duration; t += 0.35) {
      const [want, got] = [footage(s, at + t, 3), footage(y, t, 3)]
      const gap = Math.abs(want - got)
      expect(Math.min(gap, 2.5 - gap)).toBeLessThan(0.05)
      expect(footage(y, t, 3, 'screen2')).toBeCloseTo(footage(s, at + t, 3, 'screen2'), 6)
    }
    expect(footage(y, 0, 3)).toBeCloseTo(footage(x, at, 3), 4)
  })

  it('keeps recordings running that have keyframes where they start', () => {
    const start = (...keys: [number, number][]) => ({
      ...shot(6, {}, { devices: [{ id: 'd', screen: { assetId: 'clip', videoStart: 1, videoSpeed: 2 } }] }),
      tracks: { 'devices.d.screen.videoStart': keys.map(([t, v]) => ({ t, v, ease: 'linear' as const })) },
    })
    for (const s of [start([0, 2]), start([1, 2], [4, 5])])
      for (const at of [0.5, 2, 5]) {
        const [, half] = splitShot(s, at)
        const early = trimStart(s, -at)
        for (let t = 0.05; t < half.duration; t += 0.35) {
          expect(footage(half, t, 40)).toBeCloseTo(footage(s, at + t, 40), 6)
          expect(footage(early, at + t, 40)).toBeCloseTo(footage(s, t, 40), 6)
        }
      }
    // A looping one goes on from where it started over in the whole shot.
    const [, half] = splitShot(start([0, 2]), 3)
    expect(footage(half, 1, 7)).toBeCloseTo(footage(start([0, 2]), 4, 7), 6)
  })
})

describe('stretchShot', () => {
  it('scales keys with the shot', () => {
    const a = animated()
    const b = stretchShot(a, 8)
    expect(b.duration).toBe(8)
    expect(evaluateShot(b, 4).camera.yaw).toBeCloseTo(evaluateShot(a, 2).camera.yaw, 9)
  })
})

describe('focus areas with a time', () => {
  const area = (at: number | null) => ({ id: `a${at}`, deviceId: 'd', x: 0, y: 0, w: 1, h: 1, hold: 1, at })
  const visiting = shot(8, {}, { devices: [{ id: 'd' }], motion: { areas: [area(1), area(4), area(null)] } })
  const times = (s: Shot) => s.motion.areas.map((a) => a.at)

  it('stay with what they show when the beginning goes, and are left out with it', () => {
    expect(times(trimStart(visiting, 2))).toEqual([2, null])
    expect(times(trimStart(visiting, -1))).toEqual([2, 5, null])
  })

  it('go to the half they are in', () => {
    const [first, second] = splitShot(visiting, 3)
    expect(times(first)).toContain(1)
    expect(times(first)).not.toContain(4)
    expect(times(second)).toContain(1)
    expect(second.motion.areas.map((a) => a.deviceId)).toEqual(second.motion.areas.map(() => second.devices[0].id))
  })

  it('keep what is left of them where a shot is cut while the camera rests there', () => {
    const rests = (s: Shot) => s.motion.areas.map((a) => [a.at, a.hold])
    expect(rests(trimStart(visiting, 1.25))).toEqual([[0, 0.75], [2.75, 1], [null, 1]])
    const [first, second] = splitShot(visiting, 4.25)
    expect(rests(first)).toEqual([[1, 1], [4, 0.25], [null, 1]])
    expect(rests(second)).toEqual([[0, 0.75], [null, 1]])
    // At the cut itself it is all in the second half.
    expect(splitShot(visiting, 4).map(rests)).toEqual([[[1, 1], [null, 1]], [[0, 1], [null, 1]]])
  })

  it('go with the beginning where the camera has left them for the next one already', () => {
    const area = (at: number, hold: number) => ({ id: `a${at}`, deviceId: 'd', x: 0, y: 0, w: 1, h: 1, at, hold })
    const shot = createShot({ duration: 8, devices: [{ id: 'd' }], motion: { areas: [area(1, 5), area(3, 1)] } })
    const rests = (cut: number) => trimStart(shot, cut).motion.areas.map((a) => [a.at, Number(a.hold.toFixed(3))])
    expect([2, 2.8, 3.5, 4.5].map(rests)).toEqual([[[0, 0.7], [1, 1]], [[expect.closeTo(0.2), 1]], [[0, 0.5]], []])
  })

  it('keep their place in a shot that is stretched', () => {
    expect(times(stretchShot(visiting, 16))).toEqual([2, 8, null])
    expect(times(stretchShot(trimStart(visiting, 1), 14))).toEqual([0, 6, null])
  })
})

describe('recordings', () => {
  const at = (played: number, start = 1, loop = true) => sourceTime({ start, loop, speed: 1, played }, 3)

  it('loop back to where they started', () => {
    expect(at(1.5)).toBeCloseTo(2.5, 4)
    expect(at(2)).toBeCloseTo(1, 4)
    expect(at(10, 1, false)).toBe(3)
  })

  it('play a clip that is shorter than its start from the top', () => {
    expect([0, 1, 4].map((t) => at(t, 5))).toEqual([0, 1, expect.closeTo(1, 4)])
    expect(sourceTime({ start: 0, loop: true, speed: 1, played: 2 }, 0)).toBe(0)
  })

  it('counts an animated speed back before the shot', () => {
    const keys = [
      { t: 0, v: 2, ease: 'linear' as const },
      { t: 2, v: 4, ease: 'linear' as const },
    ]
    expect(playedTime(keys, 1, 2)).toBeCloseTo(6, 3)
    expect(playedTime(keys, 1, -1)).toBe(-2)
    expect(playedTime(undefined, 3, -1)).toBe(-3)
  })
})

describe('setLength', () => {
  const keyed = (...times: number[]) =>
    shot(4, {}, { tracks: { 'camera.yaw': times.map((t, i) => ({ t, v: i })), 'camera.zoom': [{ t: 0, v: 1 }, { t: 1.5, v: 2 }] } })
  const times = (s: Shot, path = 'camera.yaw') => s.tracks[path].map((k) => k.t)

  it('keeps moving until the new end', () => {
    const longer = setLength(keyed(0, 4), 6)
    expect(longer.duration).toBe(6)
    expect(times(longer)).toEqual([0, 6])
    expect(times(longer, 'camera.zoom')).toEqual([0, 1.5])
  })

  it('slows a rhythm down and keeps what was timed by hand', () => {
    expect(times(setLength(keyed(0, 1, 2, 3, 4), 8))).toEqual([0, 2, 4, 6, 8])
    expect(times(setLength(keyed(0, 0.6, 3.2, 4), 8))).toEqual([0, 0.6, 3.2, 8])
  })

  it('speeds the same things up when it gets shorter, and gets it all back', () => {
    const back = (...ts: number[]) => times(setLength(setLength(keyed(...ts), 3), 4))
    expect(times(setLength(keyed(0, 4), 3))).toEqual([0, 3])
    expect(back(0, 4)).toEqual([0, 4])
    expect(times(setLength(keyed(0, 1, 2, 3, 4), 2))).toEqual([0, 0.5, 1, 1.5, 2])
    expect(times(setLength(keyed(0, 0.6, 1.2, 4), 3))).toEqual([0, 0.6, 1.2, 3])
    expect(back(0, 0.6, 1.2, 4)).toEqual([0, 0.6, 1.2, 4])
  })

  it('says what is cut off where keys were timed by hand, and makes it fit when asked', () => {
    const cut = setLength(keyed(0, 0.6, 3.2, 4), 2)
    expect(times(cut)).toEqual([0, 0.6, 3.2, 4])
    expect(cutMoves(cut).map((c) => c.path)).toEqual(['camera.yaw'])
    expect(cutMoves(setLength(keyed(0, 4), 2))).toEqual([])
    const fitted = fitMoves(cut)
    expect(times(fitted)).toEqual([0, 0.3, 1.6, 2])
    expect(cutMoves(fitted)).toEqual([])
    // Nothing is lost until then.
    expect(times(setLength(cut, 4))).toEqual([0, 0.6, 3.2, 4])
  })

  it('keeps the way out of a layer at the end, and as long as it was', () => {
    const shot = createShot({ duration: 4, layers: [{ id: 'l', type: 'text' }] })
    const opacity = [[0, 0], [0.7, 1], [3.4, 1], [4, 0]].map(([t, v]) => ({ t, v, ease: 'smooth' as const }))
    const at = (d: number) => times(setLength({ ...shot, tracks: { 'layers.l.opacity': opacity } }, d), 'layers.l.opacity')
    expect(at(6)).toEqual([0, 0.7, 5.4, 6])
    expect(at(2)).toEqual([0, 0.7, 1.4, 2])
    expect(at(1)).toEqual([0, 0.7, 3.4, 4])
  })

  it('does so in every format', () => {
    const s = keyed(0, 4)
    s.compositions = [{ aspect: 1, camera: {}, layers: {}, tracks: { 'camera.zoom': [{ t: 0, v: 1, ease: 'smooth' }, { t: 4, v: 2, ease: 'smooth' }] } }]
    expect(setLength(s, 5).compositions[0].tracks['camera.zoom'].map((k) => k.t)).toEqual([0, 5])
    s.compositions[0] = {
      ...s.compositions[0],
      camera: { yaw: 9, pitch: 0, roll: 0 },
      tracks: { 'camera.yaw': [{ t: 0, v: 9, ease: 'smooth' }, { t: 4, v: 20, ease: 'smooth' }] },
    }
    expect(setLength(s, 5).compositions[0].tracks['camera.yaw'].map(({ t, v }) => [t, v])).toEqual([[0, 9], [5, 20]])
    expect(trimStart(s, 2).compositions[0].tracks['camera.yaw'][0].v).toBeGreaterThan(9)
  })
})

describe('changeTransition', () => {
  const film = (first: ShotInput = {}) =>
    createProject({ shots: [{ id: 'a', duration: 4, ...first }, { id: 'b', duration: 3 }, { id: 'c', duration: 3 }] })

  it('keeps the length of the film', () => {
    const faded = changeTransition(film(), 'a', { type: 'fade', duration: 0.8 })
    expect(faded.shots[0].duration).toBeCloseTo(4.8)
    expect(totalDuration(faded)).toBeCloseTo(10)
    const longer = changeTransition(faded, 'a', { duration: 1.2 })
    expect(totalDuration(longer)).toBeCloseTo(10)
    const cut = changeTransition(longer, 'a', { type: 'cut' })
    expect(cut.shots[0].duration).toBeCloseTo(4)
    expect(totalDuration(cut)).toBeCloseTo(10)
  })

  it('takes no more than either shot has', () => {
    const faded = changeTransition(film({ duration: 1 }), 'a', { type: 'fade', duration: 3 })
    expect(faded.shots[0].duration).toBeCloseTo(2)
    expect(totalDuration(faded)).toBeCloseTo(7)
  })

  it('leaves the last shot as it is', () => {
    const next = changeTransition(film(), 'c', { type: 'fade', duration: 1 })
    expect(next.shots[2]).toMatchObject({ duration: 3, transition: { type: 'fade' } })
  })

  it('does not show the start of a recording again', () => {
    const recording = { id: 'v', name: 'v', kind: 'video' as const, mime: 'video/mp4', duration: 4 }
    const project = { ...film({ devices: [{ screen: { assetId: 'v' } }] }) }
    project.assets = createProject({ assets: [recording] }).assets
    const faded = changeTransition(project, 'a', { type: 'fade', duration: 0.8 })
    expect(faded.shots[0].duration).toBe(4)
    expect(totalDuration(faded)).toBeCloseTo(9.2)
    expect(changeTransition(faded, 'a', { type: 'cut' }).shots[0].duration).toBe(4)
  })
})

describe('shareTransition', () => {
  it('gives every cut the transition of one shot, and the film keeps its length', () => {
    const film = createProject({ shots: [{ id: 'a', duration: 3 }, { id: 'b', duration: 2, transition: { type: 'dip', duration: 0.4 } }, { duration: 4 }, { duration: 3 }] })
    const next = shareTransition(film, 'b')
    expect(next.shots.map((s) => s.transition.type)).toEqual(['dip', 'dip', 'dip', 'cut'])
    expect(totalDuration(next)).toBeCloseTo(totalDuration(film))
    expect(segments(next.shots).map((s) => s.start)).toEqual(segments(film.shots).map((s) => expect.closeTo(s.start)))
    const cut = shareTransition(changeTransition(next, 'a', { type: 'cut' }), 'a')
    expect(cut.shots.map((s) => s.duration)).toEqual([3, 1.6, 4, 3].map((d) => expect.closeTo(d)))
  })

  it('takes no more than short shots have', () => {
    const film = createProject({ shots: [{ id: 'a', duration: 3, transition: { type: 'fade', duration: 1 } }, { duration: 0.5 }, { duration: 0.4 }] })
    const next = shareTransition(film, 'a')
    const [a, b] = next.shots
    expect(overlap(a, b)).toBeLessThanOrEqual(b.duration / 2)
    expect(totalDuration(next)).toBeCloseTo(totalDuration(film))
  })
})
