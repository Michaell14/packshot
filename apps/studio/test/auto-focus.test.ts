import { Camera, DeviceInstance, type Vec3, createDevice, createShot, deviceInfo, resolveCamera, shotFraming } from '@packshot/core'
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Actor } from '@/engine/actor'
import { autoFocus } from '@/engine/auto-focus'
import { loadBuilder } from '@/engine/devices'
import { MaterialKit } from '@/engine/materials'
import { screenRegion } from '@/engine/screens'

// What is printed on keys takes a canvas to draw.
vi.mock('@/engine/devices/laptop/legends', async () => {
  const three = await import('three')
  const region = () => ({ u0: 0, v0: 0, u1: 1, v1: 1, w: 1, h: 1, x: 0, y: 0 })
  return { marks: () => [], atlasFor: () => ({ texture: null, region }), legendPaint: () => new three.MeshPhysicalMaterial() }
})

const kit = new MaterialKit()
const ASPECT = 1.5

/** Real hardware, seen by a real camera. */
async function scene(devices: Partial<DeviceInstance>[]) {
  const shot = createShot({ devices: devices.map((d, i) => createDevice({ id: `d${i}`, ...d })) } as never)
  const actors = await Promise.all(
    shot.devices.map(async (d) => {
      const info = deviceInfo(d.model)
      const actor = new Actor((await loadBuilder(info.family))({ info, kit }, d.finish), d, kit)
      actor.sync(d, d)
      return actor
    }),
  )
  const lens = new THREE.PerspectiveCamera()
  const look = (camera: Partial<Camera>) => {
    const { anchor, radius } = shotFraming(shot, ASPECT)
    const rig = resolveCamera(Camera.parse(camera), anchor, radius, ASPECT)
    lens.fov = THREE.MathUtils.radToDeg(rig.fov)
    lens.aspect = ASPECT
    lens.position.set(...rig.position)
    lens.up.set(...rig.up)
    lens.lookAt(...rig.target)
    lens.updateMatrixWorld()
    return rig.distance
  }
  const depth = (p: Vec3) => -new THREE.Vector3(...p).applyMatrix4(lens.matrixWorldInverse).z
  return {
    actors,
    /** Distance of the sharp plane from an angle, and of the spot the camera aims at. */
    from(camera: Partial<Camera>) {
      const target = look(camera)
      return { focus: autoFocus(actors, lens, target), target }
    },
    /** Distance of the nearest and the furthest spot well inside a screen. */
    glass(device = 0, screen = 0): [number, number] {
      const at = (x: number, y: number) =>
        depth(screenRegion(actors[device].model.screens[screen], actors[device].turned, x, y, 0, 0).center)
      const all = [0.2, 0.5, 0.8].flatMap((x) => [0.2, 0.5, 0.8].map((y) => at(x, y)))
      return [Math.min(...all), Math.max(...all)]
    },
    depth,
  }
}

const expectOn = (focus: number, [near, far]: [number, number], what?: string) => {
  expect(focus, what).toBeGreaterThan(near - 0.02)
  expect(focus, what).toBeLessThan(far + 0.02)
}

describe('auto focus', () => {
  it('is on the display of a watch, not on the middle of its strap', async () => {
    for (const model of ['apple-watch-series-11', 'pixel-watch-4']) {
      const watch = await scene([{ model }])
      for (const camera of [{}, { yaw: -25, pitch: 12, zoom: 1.8 }, { yaw: 40, pitch: 30 }]) {
        const { focus, target } = watch.from(camera)
        expectOn(focus, watch.glass(), model)
        expect(target - focus, model).toBeGreaterThan(0.1)
      }
    }
  })

  it('is on the display of a laptop seen from above', async () => {
    const laptop = await scene([{ model: 'macbook-pro-14', pose: { lid: 110 } as never }])
    expectOn(laptop.from({ pitch: 45, yaw: 15 }).focus, laptop.glass())
    // Close to the keys there is no display in the picture, and what the camera aims at is what is meant.
    const keys = laptop.from({ pitch: 40, zoom: 6, panY: -0.55, panZ: 0.7 })
    expect(keys.focus).toBeCloseTo(keys.target)
  })

  it('is on the rear cameras of a phone from behind', async () => {
    const phone = await scene([{ model: 'iphone-17-pro' }])
    const { focus, target } = phone.from({ yaw: 150 })
    const lenses = phone.depth([0.2, 0.51, -0.08])
    expect(Math.abs(focus - lenses)).toBeLessThan(0.12)
    expect(Math.abs(target - lenses)).toBeGreaterThan(0.15)
    // Further down there are none.
    const low = phone.from({ yaw: 170, zoom: 4, panY: -0.6 })
    expect(low.focus).toBeCloseTo(low.target)
  })

  it('picks the closer of two devices, unless the other one is what the camera looks at', async () => {
    const pair = await scene([
      { model: 'macbook-pro-14' },
      { model: 'iphone-17-pro', position: [0.9, 0.75, 2.4] },
    ])
    expectOn(pair.from({ zoom: 0.6, panX: 0.45 }).focus, pair.glass(1))
    expectOn(pair.from({ zoom: 1.6, panX: -0.5 }).focus, pair.glass(0))
  })

  it('follows both halves of a folding display', async () => {
    const open = await scene([{ model: 'iphone-duo', pose: { unfold: 1 } as never }])
    expectOn(open.from({ yaw: 20 }).focus, open.glass())
    const flip = await scene([{ model: 'flip-phone', pose: { unfold: 0.6 } as never }])
    expectOn(flip.from({ pitch: 15 }).focus, flip.glass())
  })

  it('never jumps while the camera travels', async () => {
    const pair = await scene([{ model: 'iphone-17-pro' }, { model: 'apple-watch-ultra-3', position: [1, -0.3, 0.3] }])
    const steps = Array.from({ length: 1441 }, (_, i) => i / 4)
    for (const at of [
      (k: number) => ({ yaw: k, pitch: 10 }),
      (k: number) => ({ yaw: 30, panX: k / 180 - 0.5, zoom: 2.4 }),
      (k: number) => ({ yaw: 200, panY: k / 180 - 1, zoom: 3 }),
      (k: number) => ({ pitch: k / 4.1 }),
    ]) {
      const seen = steps.map((k) => pair.from(at(k)).focus)
      const jumps = seen.slice(1).map((v, i) => Math.abs(v - seen[i]) / v)
      expect(Math.max(...jumps)).toBeLessThan(0.02)
    }
  })
})
