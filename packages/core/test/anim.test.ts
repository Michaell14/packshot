import { describe, expect, it } from 'vitest'
import {
  EASES,
  createShot,
  ease,
  evaluateShot,
  getPath,
  limitsOf,
  mixColor,
  passing,
  placeKey,
  sampleKeys,
  setPath,
  trimStart,
  upsertKey,
} from '../src'
import type { Ease, Keyframe } from '../src'

const key = (t: number, v: number | string, e: Ease = 'linear'): Keyframe => ({ t, v, ease: e })

describe('eases', () => {
  it.each(Object.keys(EASES))('%s runs from 0 to 1', (name) => {
    expect(EASES[name](0)).toBeCloseTo(0, 6)
    expect(EASES[name](1)).toBeCloseTo(1, 6)
  })

  it.each(['linear', 'smooth', 'in', 'out', 'expo'])('%s never goes backwards', (name) => {
    let last = 0
    for (let i = 1; i <= 200; i++) {
      const y = EASES[name](i / 200)
      expect(y).toBeGreaterThanOrEqual(last - 1e-6)
      last = y
    }
  })

  it('has overshoot only where it is asked for', () => {
    const peak = (name: string) => Math.max(...Array.from({ length: 101 }, (_, i) => EASES[name](i / 100)))
    expect(peak('back')).toBeGreaterThan(1.02)
    expect(peak('spring')).toBeGreaterThan(1.02)
    expect(peak('smooth')).toBeLessThanOrEqual(1)
  })

  it('holds until the next key', () => {
    expect(ease('hold', 0.999)).toBe(0)
    expect(ease('hold', 1)).toBe(1)
  })

  it('evaluates custom beziers', () => {
    expect(ease([0.25, 0.25, 0.75, 0.75], 0.3)).toBeCloseTo(0.3, 4)
    // CSS `ease-in-out` is symmetric around the middle.
    expect(ease([0.42, 0, 0.58, 1], 0.5)).toBeCloseTo(0.5, 5)
    expect(ease([0.42, 0, 0.58, 1], 0.2) + ease([0.42, 0, 0.58, 1], 0.8)).toBeCloseTo(1, 5)
  })

  it('stays accurate for extreme handles', () => {
    expect(ease([1, 0, 0, 1], 0.5)).toBeCloseTo(0.5, 3)
    expect(ease([0, 1, 1, 0], 0.5)).toBeCloseTo(0.5, 3)
  })

  it.each<[Ease]>([[[-1, 0, 0.5, 1]], [[2, 0, 0.5, 1]], [[0.5, 0, -3, 1]]])('never jumps, even with handles at %j', (e) => {
    let last = 0
    for (let x = 0.01; x <= 1; x += 0.01) {
      const y = ease(e, x)
      expect(Math.abs(y - last)).toBeLessThan(0.2)
      last = y
    }
  })
})

describe('zoom', () => {
  const middle = (e: Ease) => {
    const shot = createShot({ duration: 2, tracks: { 'camera.zoom': [key(0, 1, e), key(2, 16)] } })
    return evaluateShot(shot, 1).camera.zoom
  }

  it('grows by ratio, so it looks even', () => {
    expect(middle('linear')).toBeCloseTo(4, 9)
    expect(middle('smooth')).toBeCloseTo(16 ** ease('smooth', 0.5), 9)
  })

  it('does so for custom curves too', () => {
    expect(middle([0.25, 0.25, 0.75, 0.75])).toBeCloseTo(4, 3)
    expect(middle([0.5, 0, 0.12, 1])).toBeCloseTo(16 ** ease([0.5, 0, 0.12, 1], 0.5), 9)
  })

  it.each<Ease>(['linear', 'smooth', 'expo', [0.4, 0.12, 0.6, 0.88], [0.5, 0, 0.12, 1]])(
    'stays between its keys with %s, however far they are apart',
    (e) => {
      const shot = createShot({ duration: 2, tracks: { 'camera.zoom': [key(0, 7.6, e), key(2, 1.2)] } })
      let last = 7.6
      for (let t = 0; t <= 2; t += 0.02) {
        const { zoom } = evaluateShot(shot, t).camera
        expect(zoom).toBeLessThanOrEqual(last + 1e-9)
        expect(zoom).toBeGreaterThanOrEqual(1.2 - 1e-9)
        last = zoom
      }
    },
  )

  it('treats focal length the same way, and leaves other fields alone', () => {
    const tracks = { 'camera.lens': [key(0, 20), key(2, 80)], 'camera.yaw': [key(0, 20), key(2, 80)] }
    const { camera } = evaluateShot(createShot({ duration: 2, tracks }), 1)
    expect(camera.lens).toBeCloseTo(40, 9)
    expect(camera.yaw).toBeCloseTo(50, 9)
  })
})

describe('sampleKeys', () => {
  it('returns nothing without keys', () => {
    expect(sampleKeys([], 1)).toBeUndefined()
  })

  it('holds the first and last values outside the keys', () => {
    const keys = [key(1, 10), key(2, 20)]
    expect(sampleKeys(keys, 0)).toBe(10)
    expect(sampleKeys(keys, 5)).toBe(20)
    expect(sampleKeys([key(3, 7)], 0)).toBe(7)
  })

  it('finds the right segment among many keys', () => {
    const keys = Array.from({ length: 40 }, (_, i) => key(i, i * i))
    for (const i of [0, 7, 21, 38]) {
      expect(sampleKeys(keys, i)).toBe(i * i)
      expect(sampleKeys(keys, i + 0.5)).toBeCloseTo((i * i + (i + 1) ** 2) / 2, 9)
    }
  })

  it('shapes each segment with the ease of the key it leaves', () => {
    const keys = [key(0, 0, 'hold'), key(1, 1, 'linear'), key(2, 2)]
    expect(sampleKeys(keys, 0.99)).toBe(0)
    expect(sampleKeys(keys, 1.5)).toBeCloseTo(1.5, 9)
  })

  it('mixes colours in linear light', () => {
    expect(sampleKeys([key(0, '#000000'), key(1, '#ffffff')], 0.5)).toBe('#bcbcbc')
    expect(mixColor('#ff0000', '#00ff00', 0)).toBe('#ff0000')
    expect(mixColor('#ff0000', '#00ff00', 1)).toBe('#00ff00')
  })
})

describe('paths', () => {
  const root = { camera: { yaw: 1 }, list: [{ id: 'a', v: 1 }, { id: '0', v: 2 }], point: [1, 2, 3] }

  it('reads through objects, ids and indices', () => {
    expect(getPath(root, 'camera.yaw')).toBe(1)
    expect(getPath(root, 'list.a.v')).toBe(1)
    expect(getPath(root, 'point.2')).toBe(3)
    expect(getPath(root, 'camera.nope.deep')).toBeUndefined()
  })

  it('prefers an id over an index', () => {
    expect(getPath(root, 'list.0.v')).toBe(2)
  })

  it('writes without touching anything else', () => {
    const next = setPath(root, 'list.a.v', 9)
    expect(next.list[0].v).toBe(9)
    expect(root.list[0].v).toBe(1)
    expect(next.camera).toBe(root.camera)
    expect(next.list[1]).toBe(root.list[1])
  })

  it('returns the same object when nothing changes', () => {
    expect(setPath(root, 'camera.yaw', 1)).toBe(root)
    expect(setPath(root, 'camera.missing', 1)).toBe(root)
    expect(setPath(root, 'point.7', 1)).toBe(root)
    expect(setPath(root, 'list.zzz.v', 1)).toBe(root)
  })

  it('does not reach the prototype', () => {
    expect(getPath(root, 'constructor.name')).toBeUndefined()
    expect(setPath(root, '__proto__.polluted', true)).toBe(root)
  })
})

describe('evaluateShot', () => {
  it('applies every track and leaves the shot alone', () => {
    const shot = createShot({ devices: [{ id: 'd' }] })
    shot.tracks = {
      'camera.yaw': [key(0, 0), key(2, 90)],
      'devices.d.pose.lid': [key(0, 10), key(2, 110)],
      'background.color': [key(0, '#000000')],
      'camera.gone': [key(0, 4)],
    }
    const at = evaluateShot(shot, 1)
    expect(at.camera.yaw).toBe(45)
    expect(at.devices[0].pose.lid).toBe(60)
    expect(at.background.color).toBe('#000000')
    expect(shot.camera.yaw).toBe(0)
    expect(at.lighting).toBe(shot.lighting)
  })
})

describe('upsertKey', () => {
  it('keeps keys sorted', () => {
    const keys = upsertKey([key(0, 0), key(2, 2)], key(1, 1))
    expect(keys.map((k) => k.t)).toEqual([0, 1, 2])
  })

  it('replaces a key at the same time', () => {
    const keys = upsertKey([key(0, 0), key(1, 1)], key(1.0004, 5))
    expect(keys).toHaveLength(2)
    expect(keys[1].v).toBe(5)
  })
})

describe('keys that flow', () => {
  const flow = (...points: [number, number][]) => points.map(([t, v]) => key(t, v, 'flow'))
  const at = (keys: Keyframe[], t: number, path?: string) => sampleKeys(keys, t, path) as number
  const speed = (keys: Keyframe[], t: number, path?: string) => (at(keys, t + 0.004, path) - at(keys, t - 0.004, path)) / 0.008
  const turn = flow([2, -15], [4, 5], [5.9, 20])

  it('are passed without a stop, at one speed on both sides', () => {
    expect(speed(turn, 4)).toBeGreaterThan(5)
    expect(speed(turn, 3.99)).toBeCloseTo(speed(turn, 4.01), 0)
    // The same keys at rest, as before.
    expect(Math.abs(speed(turn.map((k) => ({ ...k, ease: 'smooth' as const })), 4))).toBeLessThan(0.5)
  })

  it('never go past their keys, however uneven those are', () => {
    const keys = flow([0, 0], [1, 1], [1.2, 40], [6, 41])
    let last = 0
    for (let t = 0; t <= 6; t += 0.02) {
      expect(at(keys, t)).toBeGreaterThanOrEqual(last - 1e-3)
      last = at(keys, t)
    }
    expect(last).toBeLessThanOrEqual(41)
  })

  it('rest at the ends, where they turn back, and before a curve that rests', () => {
    expect(turn.map((_, i) => passing(turn, i) !== 0)).toEqual([false, true, false])
    expect(passing(flow([0, 0], [1, 5], [2, 3]), 1)).toBe(0)
    expect(passing([key(0, 0, 'flow'), key(1, 5, 'smooth'), key(2, 9)], 1)).toBe(0)
    // After constant speed there is nothing to rest from.
    expect(passing([key(0, 0, 'linear'), key(1, 5, 'flow'), key(2, 9)], 1)).toBe(5)
  })

  it('zoom by ratio on both sides of a key', () => {
    const zoom = flow([0, 1], [1, 2], [2, 4])
    expect(speed(zoom, 0.99, 'camera.zoom')).toBeCloseTo(speed(zoom, 1.01, 'camera.zoom'), 1)
  })

  it('look the same after a cut', () => {
    const cut = trimStart(createShot({ duration: 6, tracks: { 'camera.yaw': turn } }), 3)
    for (const t of [0, 0.4, 1, 1.5, 2.4]) expect(at(cut.tracks['camera.yaw'], t)).toBeCloseTo(at(turn, t + 3), 1)
  })

  it('come from values set by hand, and make way through a move that would have stopped', () => {
    const by = (keys: Keyframe[]) => keys.map((k) => k.ease)
    expect(by(placeKey(placeKey(placeKey([], 0, 1), 2, 3), 1, 2))).toEqual(['flow', 'flow', 'flow'])
    expect(by(placeKey([key(0, 0, 'smooth'), key(2, 10, 'smooth')], 1, 5))).toEqual(['flow', 'flow', 'smooth'])
    expect(by(placeKey([key(0, 0, 'expo'), key(2, 10)], 1, 5))).toEqual(['expo', 'flow', 'linear'])
    expect(placeKey([key(0, 0, 'expo')], 0, 4)).toEqual([key(0, 4, 'expo')])
  })
})

it('knows how far a field goes', () => {
  expect(limitsOf('camera.zoom')).toEqual([0.05, 40])
  expect(limitsOf('layers.any.opacity')).toEqual([0, 1])
  expect(limitsOf('devices.any.pose.lid')).toEqual([0, 180])
  expect(limitsOf('camera.yaw')).toEqual([Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY])
})
