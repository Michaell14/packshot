import {
  applyTemplate,
  coverage,
  createProject,
  deviceInfo,
  evaluateShot,
  exchangeDevice,
  groundEnd,
  groundHeight,
  reach,
  reshapeShot,
  resolveCamera,
  shotFraming,
  templateById,
} from '@packshot/core'
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { KIT } from '@/editor/export/plan'
import type { SetContext } from '@/engine/contracts'
import { createFit } from '@/engine/layers/compose'
import { GroundShadow } from '@/engine/lighting/ground-shadow'
import { MaterialKit } from '@/engine/materials'
import { water } from '@/engine/sets/water'

vi.hoisted(() => vi.stubGlobal('location', { origin: 'http://localhost' }))

const WIDE = 16 / 9
const measure = (text: string, font: string) => text.length * 0.5 * Number(/([\d.]+)px/.exec(font)?.[1])
const fit = createFit({ measure, imageAspect: () => 1 })
const template = templateById('before-sunrise')!
const t = template.poster!
const { shots } = applyTemplate(template, createProject({}))

describe('a sunrise that is painted down to the water', () => {
  it.each(['iphone-17-pro', 'ipad-pro-13', 'macbook-pro-14', 'studio-display', 'apple-watch-ultra-3', 'iphone-duo', 'tv', 'browser'])(
    'meets it in every size of the launch kit with %s',
    (model) => {
      const shot = exchangeDevice(shots[0], shots[0].devices[0].id, { model }, WIDE)
      for (const { width, height } of KIT) {
        const aspect = width / height
        const next = reshapeShot(shot, WIDE, aspect, fit)
        const glow = next.background.gradient.stops.at(-2)!.pos
        const { anchor, radius } = shotFraming(next, aspect)
        // A narrow frame has the device across more of it than a wide one.
        if (aspect <= 1) expect(coverage(next, aspect, t).halfWidth).toBeGreaterThan(1.3 * coverage(shot, WIDE, t).halfWidth)
        for (const at of [0, t]) {
          const end = groundEnd(next, aspect, at)
          const name = `${width} x ${height} at ${at} s`
          // Water that begins above the end of the glow covers some of it. Below it there would be a gap.
          expect(Math.abs(end - glow), name).toBeLessThan(0.02)
          const now = evaluateShot(next, at)
          const { position, distance } = resolveCamera(now.camera, anchor, radius, aspect)
          expect((position[1] - groundHeight(now)) / distance, name).toBeGreaterThan(0.02)
        }
      }
    },
  )

  it.each(['macbook-pro-14', 'studio-display', 'apple-watch-ultra-3', 'tv'])('has all of %s over it all along, in any frame', (model) => {
    const shot = exchangeDevice(shots[0], shots[0].devices[0].id, { model }, WIDE)
    for (const { width, height } of KIT) {
      const aspect = width / height
      const next = reshapeShot(shot, WIDE, aspect, fit)
      for (const at of [0, 1, 2, 3, 4, t])
        expect(reach(coverage(next, aspect, at)), `${width} x ${height} at ${at} s`).toBeLessThan(1)
    }
  })

  it.each(['macbook-air-13', 'tv', 'browser', 'iphone-duo'])('meets it all along a tall film that %s comes into', (model) => {
    const [tall, id] = [9 / 16, shots[0].devices[0].id]
    const next = exchangeDevice(reshapeShot(shots[0], WIDE, tall, fit), id, { model }, tall)
    const back = reshapeShot(next, tall, WIDE, fit)
    const { x, halfWidth } = coverage(next, tall, t)
    expect(Math.abs(x) + halfWidth).toBeLessThan(1)
    for (const [shot, aspect] of [[next, tall], [back, WIDE]] as const)
      for (const at of [0, 2, 4, t])
        expect(Math.abs(groundEnd(shot, aspect, at) - shot.background.gradient.stops.at(-2)!.pos), `${at} s`).toBeLessThan(0.03)
  })
})

describe('the end of the water', () => {
  it('is where the renderer draws it', () => {
    const [shot] = createProject({
      shots: [{ devices: [{ model: 'iphone-17-pro' }], set: { id: 'water' }, camera: { pitch: 6, lens: 50 } }],
    } as never).shots
    const { size, anchor: middle } = deviceInfo('iphone-17-pro')
    const [x, y, z] = size.map((v) => v / 200)
    const bounds = new THREE.Box3(new THREE.Vector3(-x, middle[1] - y, -z), new THREE.Vector3(x, middle[1] + y, z))
    const ctx = {
      kit: new MaterialKit(),
      groundY: bounds.min.y,
      bounds,
      shadow: new GroundShadow(),
      light: { key: new THREE.DirectionalLight(), direction: new THREE.Vector3(1, -1, 0) },
      clock: { value: new THREE.Vector2(0, 1) },
      invalidate() {},
    } as SetContext
    const set = water(ctx, shot) as ReturnType<typeof water> & { aim(camera: THREE.Camera): void; edge: { value: number } }
    set.update(shot, ctx)
    const { anchor, radius } = shotFraming(shot, WIDE)
    const { position, target, fov, distance } = resolveCamera(shot.camera, anchor, radius, WIDE)
    const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(fov), WIDE, 0.05, distance + 80)
    camera.position.set(...position)
    camera.lookAt(...target)
    camera.updateMatrixWorld()
    set.aim(camera)
    const ahead = new THREE.Vector3(target[0] - position[0], 0, target[2] - position[2]).normalize()
    const { y: end } = ahead.setY(-set.edge.value).add(camera.position).project(camera)
    // The set rounds the room of the devices up to tenths.
    expect(Math.abs(0.5 - end / 2 - groundEnd(shot, WIDE))).toBeLessThan(0.01)
  })
})
