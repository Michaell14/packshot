import { describe, expect, it } from 'vitest'
import {
  Camera,
  type MotionRegion,
  type Vec3,
  canTurn,
  createShot,
  deviceInfo,
  deviceToWorld,
  fitDistance,
  frameRegion,
  isTurned,
  lensToFov,
  projectRegion,
  projector,
  resolveCamera,
  screenSize,
  shotFraming,
  standing,
  worldToDevice,
} from '../src'

const cam = (input = {}) => Camera.parse(input)
const O: Vec3 = [0, 0, 0]
const length = (v: Vec3) => Math.hypot(...v)
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const DEG = Math.PI / 180

describe('lens', () => {
  it('matches full-frame fields of view', () => {
    expect(lensToFov(50) / DEG).toBeCloseTo(26.99, 1)
    expect(lensToFov(24) / DEG).toBeCloseTo(53.13, 1)
  })

  it('fits a sphere in the shorter side of the frame', () => {
    const fov = lensToFov(70)
    const wide = fitDistance(1, fov, 1.6)
    expect(Math.sin(fov / 2) * wide).toBeCloseTo(1, 9)
    expect(fitDistance(1, fov, 0.5)).toBeGreaterThan(wide)
    expect(fitDistance(2, fov, 1.6)).toBeCloseTo(wide * 2, 9)
  })
})

describe('resolveCamera', () => {
  it('faces the device from +Z by default', () => {
    const rig = resolveCamera(cam(), O, 1, 1.6)
    expect(rig.position[0]).toBeCloseTo(0, 9)
    expect(rig.position[2]).toBeCloseTo(rig.distance, 9)
    expect(rig.up[1]).toBeCloseTo(1, 9)
  })

  it('moves right for positive yaw and up for positive pitch', () => {
    expect(resolveCamera(cam({ yaw: 30 }), O, 1, 1.6).position[0]).toBeGreaterThan(0)
    expect(resolveCamera(cam({ pitch: 30 }), O, 1, 1.6).position[1]).toBeGreaterThan(0)
  })

  it.each([
    [0, 0, 0],
    [37, -20, 12],
    [-140, 65, -30],
  ])('keeps an orthonormal basis at yaw %s, pitch %s, roll %s', (yaw, pitch, roll) => {
    const rig = resolveCamera(cam({ yaw, pitch, roll }), [1, 2, 3], 1, 1.6)
    const back: Vec3 = [
      rig.position[0] - rig.target[0],
      rig.position[1] - rig.target[1],
      rig.position[2] - rig.target[2],
    ]
    expect(length(rig.up)).toBeCloseTo(1, 9)
    expect(dot(rig.up, back)).toBeCloseTo(0, 9)
    expect(length(back)).toBeCloseTo(rig.distance, 9)
  })

  it('pans in frame radii and zooms by ratio', () => {
    const rig = resolveCamera(cam({ panX: 0.5, zoom: 2 }), [1, 0, 0], 3, 1.6)
    expect(rig.target[0]).toBeCloseTo(2.5, 9)
    expect(rig.distance).toBeCloseTo(resolveCamera(cam(), O, 3, 1.6).distance / 2, 9)
  })

  it('drifts only when asked to, and never off target', () => {
    const still = resolveCamera(cam(), O, 1, 1.6, 3)
    const shaky = resolveCamera(cam({ shake: 1 }), O, 1, 1.6, 3)
    expect(still.position).toEqual(resolveCamera(cam(), O, 1, 1.6, 0).position)
    expect(shaky.position).not.toEqual(still.position)
    expect(shaky.target).toEqual(still.target)
    const a = resolveCamera(cam({ shake: 1 }), O, 1, 1.6, 3 + 1 / 60)
    expect(length([a.position[0] - shaky.position[0], a.position[1] - shaky.position[1], 0])).toBeLessThan(0.01)
  })
})

describe('device space', () => {
  const d = { position: [1, 2, 3] as Vec3, rotation: [20, -50, 80] as Vec3, scale: 1.7 }

  it('round-trips', () => {
    const p: Vec3 = [0.3, -0.8, 0.1]
    worldToDevice(d, deviceToWorld(d, p)).forEach((v, i) => expect(v).toBeCloseTo(p[i], 9))
  })

  it('applies yaw last, like the renderer', () => {
    // Pitched forward by 90 the front faces down; yaw then has nothing to turn it towards.
    const down = deviceToWorld({ position: O, rotation: [90, 45, 0], scale: 1 }, [0, 0, 1])
    expect(down[1]).toBeCloseTo(-1, 9)
    const side = deviceToWorld({ position: O, rotation: [0, 90, 0], scale: 2 }, [0, 0, 1])
    expect(side[0]).toBeCloseTo(2, 9)
  })
})

describe('orientation', () => {
  const phone = { model: 'iphone-17-pro', orientation: 'landscape' as const }
  const placed = { ...phone, position: [1, 2, 3] as Vec3, rotation: [0, 0, 0] as Vec3, scale: 2 }

  it('turns what is held in the hand and nothing else', () => {
    for (const id of ['iphone-17-pro', 'ipad-pro-13', 'flip-phone']) expect(canTurn(id)).toBe(true)
    for (const id of ['iphone-duo', 'macbook-pro-14', 'apple-watch-ultra-3', 'studio-display', 'slab'])
      expect(isTurned({ model: id, orientation: 'landscape' })).toBe(false)
    expect(isTurned({ ...phone, orientation: 'portrait' })).toBe(false)
  })

  it('lays the top edge to the left and keeps the front in front', () => {
    const top = deviceToWorld(placed, [0, 0.75, 0])
    expect(top[0]).toBeCloseTo(1 - 1.5, 9)
    expect(top[1]).toBeCloseTo(2, 9)
    const right = deviceToWorld(placed, [0.36, 0, 0])
    expect(right[1]).toBeCloseTo(2 + 0.72, 9)
    expect(deviceToWorld(placed, [0, 0, 1])[2]).toBeCloseTo(5, 9)
  })

  it('round-trips focus points in any pose', () => {
    const d = { ...placed, rotation: [20, -50, 80] as Vec3, scale: 1.7 }
    const p: Vec3 = [0.3, -0.8, 0.1]
    worldToDevice(d, deviceToWorld(d, p)).forEach((v, i) => expect(v).toBeCloseTo(p[i], 9))
  })

  it('swaps the sides of the screen', () => {
    expect(screenSize(phone)).toEqual({ width: 2622, height: 1206 })
    expect(screenSize({ ...phone, orientation: 'portrait' })).toMatchObject({ width: 1206, height: 2622 })
    expect(screenSize({ model: 'macbook-pro-14', orientation: 'landscape' })).toMatchObject({ width: 3024, height: 1964 })
  })

  it('moves the framing centre along', () => {
    const shot = createShot({ devices: [{ ...phone, position: [0, 1, 0] }] })
    expect(shotFraming(shot, 1.6)).toMatchObject({ anchor: [0, 1, 0], radius: deviceInfo(phone.model).radius })
  })
})

describe('projector', () => {
  const framing = { anchor: O, radius: 1, aspect: 1.6 }

  it('puts the target in the middle and right on the right', () => {
    const at = projector(cam({ yaw: 25, pitch: 10, panX: 0.3 }), framing)
    const middle = at([0.3, 0, 0])
    expect(middle.x).toBeCloseTo(0, 9)
    expect(middle.y).toBeCloseTo(0, 9)
    expect(at([0.5, 0, 0]).x).toBeGreaterThan(0)
    expect(at([0.3, 0.2, 0]).y).toBeGreaterThan(0)
  })

  it('agrees with the framing radius', () => {
    const { x } = projector(cam(), { ...framing, aspect: 0.5 })([1, 0, 0])
    expect(x).toBeGreaterThan(0.9)
    expect(x).toBeLessThanOrEqual(1)
  })
})

describe('shotFraming', () => {
  it('follows the first device', () => {
    const shot = createShot({ devices: [{ model: 'slab', position: [1, 0, 0], scale: 2 }] })
    expect(shotFraming(shot, 1.6)).toEqual({ anchor: [1, 0, 0], radius: deviceInfo('slab').radius * 2, aspect: 1.6 })
  })

  it('makes room for an open strap', () => {
    const radius = (strap: number) =>
      shotFraming(createShot({ devices: [{ model: 'apple-watch-ultra-3', pose: { strap } }] }), 1).radius
    expect(radius(1)).toBe(deviceInfo('apple-watch-ultra-3').radius)
    expect(radius(0)).toBeGreaterThan(1.1)
    expect(radius(0.5)).toBeGreaterThan(radius(0.6))
  })
})

describe('standing', () => {
  const phone = { model: 'iphone-17-pro', grounded: true }

  it('sets grounded devices down next to the first, in any pose and size', () => {
    const half = deviceInfo(phone.model).size.map((v) => v / 200)
    const [first, flat, big] = standing(
      createShot({ devices: [phone, { ...phone, rotation: [-90, 0, 0] }, { ...phone, scale: 2, position: [3, 0.5, 0] }] }),
    )
    expect(first.position).toEqual([0, 0, 0])
    expect(flat.position[1]).toBeCloseTo(half[2] - half[1])
    expect(big.position[1]).toBeCloseTo(half[1] + 0.5)
  })

  it('leaves the others where they were put', () => {
    const { devices } = createShot({ devices: [phone, { model: 'slab', position: [2, 0.3, 0] }] })
    expect(standing({ devices })[1]).toBe(devices[1])
  })
})

describe('frameRegion', () => {
  const region = (input: Partial<MotionRegion> = {}): MotionRegion => ({
    center: [0.4, 0.3, 0],
    normal: [0, 0, 1],
    up: [0, 1, 0],
    width: 0.5,
    height: 0.2,
    hold: 1,
    ...input,
  })
  const extent = (b: ReturnType<typeof projectRegion>) => Math.max(b.right - b.left, b.top - b.bottom) / 2

  it.each([
    [0, 0, 0, 1.6],
    [35, 10, 5, 1.6],
    [-50, -30, 0, 1],
    [20, 40, -10, 0.5625],
    [60, 20, 0, 2.35],
  ])('fills and centres at yaw %s, pitch %s, roll %s, aspect %s', (yaw, pitch, roll, aspect) => {
    const framing = { anchor: O, radius: 1, aspect }
    for (const fill of [0.3, 0.7, 1.2]) {
      const box = projectRegion(frameRegion(region(), framing, cam({ yaw, pitch, roll }), fill), framing, region())
      expect(extent(box)).toBeCloseTo(fill, 2)
      expect(box.left + box.right).toBeCloseTo(0, 2)
      expect(box.top + box.bottom).toBeCloseTo(0, 2)
    }
  })

  it('stops at the zoom limits', () => {
    const framing = { anchor: O, radius: 1, aspect: 1.6 }
    expect(frameRegion(region({ width: 1e-4, height: 1e-4 }), framing, cam(), 0.7).zoom).toBeLessThanOrEqual(32)
    expect(frameRegion(region({ width: 900, height: 900 }), framing, cam(), 0.7).zoom).toBeGreaterThanOrEqual(0.1)
  })

  it('leans inwards at the edge of a screen, keeping the area in frame', () => {
    const framing = { anchor: O, radius: 1, aspect: 1.6 }
    const screen = { center: O, width: 1.3, height: 1 }
    const edge = region({ screen })
    const box = projectRegion(frameRegion(edge, framing, cam(), 0.6), framing, edge)
    expect(box.left + box.right).toBeGreaterThan(0.1)
    expect(box.right).toBeLessThanOrEqual(1)
    expect(extent(box)).toBeCloseTo(0.6, 2)
  })
})
