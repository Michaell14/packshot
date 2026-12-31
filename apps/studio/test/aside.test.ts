import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { Aside } from '@/engine/sets/studio/aside'
import { planOf, v3 } from '@/engine/sets/studio/plan'

const plan = planOf({ across: 1, height: 2 }, 1)
const phone = new THREE.Box3(v3(-0.5, 0, -0.1), v3(0.5, 2, 0.1))
const sharp = { strength: 0, distance: 10 }

/** A camera at eye level ten units away, `yaw` degrees around the table. */
function look(yaw: number, fov = 20) {
  const camera = new THREE.PerspectiveCamera(fov, 1.6, 0.1, 200)
  const a = THREE.MathUtils.degToRad(yaw)
  camera.position.set(Math.sin(a) * 10, 1, Math.cos(a) * 10)
  camera.lookAt(0, 1, 0)
  camera.updateMatrixWorld()
  return camera
}

/** Where a lamp of one unit ends up in the frame, from -1 to 1 across it, and how far it was moved. */
function lamp(x: number, y: number, z: number, camera: THREE.PerspectiveCamera, open: number, lens = sharp) {
  const thing = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry().translate(x, y, z)))
  const set = new THREE.Group().add(thing)
  const aside = new Aside(set, plan, [thing])
  aside.settle()
  aside.clear(camera, phone, lens, open)
  const across = Array.from({ length: 8 }, (_, i) =>
    v3(x + (i & 1 ? 0.5 : -0.5), y + (i & 2 ? 0.5 : -0.5), z + (i & 4 ? 0.5 : -0.5))
      .add(thing.position)
      .project(camera).x,
  )
  return { left: Math.min(...across), right: Math.max(...across), moved: thing.position.length() }
}

describe('equipment in the way of the camera', () => {
  it('leaves a picture of the devices, by the shorter way', () => {
    expect(lamp(2, 1, 1, look(0), 0).left).toBeCloseTo(1)
    expect(lamp(-2, 1, 1, look(0), 0).right).toBeCloseTo(-1)
    // From the side the frame is another one.
    expect(lamp(0, 1, -2, look(80), 0).left).toBeCloseTo(1)
  })

  it('goes further when it is out of focus', () => {
    expect(lamp(2, 1, 5, look(0), 0, { strength: 1, distance: 10 }).left).toBeGreaterThan(1.01)
  })

  it('stays in a picture of the studio unless it covers the devices', () => {
    expect(lamp(2, 1, 1, look(0), 1).moved).toBe(0)
    expect(lamp(0.4, 1, -4, look(0), 1).moved).toBe(0)
    const { left, moved } = lamp(0.4, 1, 4, look(0), 1)
    expect(moved).toBeGreaterThan(0)
    expect(left).toBeGreaterThan(v3(0.5, 1, 0.1).project(look(0)).x)
    expect(left).toBeLessThan(1)
  })

  it('stays where nobody sees it', () => {
    expect(lamp(9, 1, 0, look(0), 0).moved).toBe(0)
    expect(lamp(0, 1, plan.paper.back - 3, look(0), 0).moved).toBe(0)
    expect(lamp(0, -3, 0, look(0), 0).moved).toBe(0)
  })
})
