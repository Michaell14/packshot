import { DeviceInstance } from '@packshot/core'
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Actor } from '@/engine/actor'
import type { DeviceModel, ScreenSlot } from '@/engine/contracts'
import { CasterBatch } from '@/engine/lighting/caster-batch'
import { DEVICE_CASTERS, detail, markCasters } from '@/engine/lighting/casters'
import { shadowCatcher } from '@/engine/lighting/catcher'
import { MaterialKit } from '@/engine/materials'
import { screenPoint, screenRegion } from '@/engine/screens'
import { Silhouette } from '@/engine/silhouette'

const slotOf = (geometry: THREE.BufferGeometry, width: number, height: number, material = new THREE.Material()) => {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.updateMatrixWorld()
  return { mesh, width, height } satisfies ScreenSlot
}

describe('screen regions', () => {
  const flat = slotOf(new THREE.PlaneGeometry(2, 4), 2, 4)

  it('measures from the top left of the picture', () => {
    const r = screenRegion(flat, false, 0, 0, 0.5, 0.25)
    expect(r.center[0]).toBeCloseTo(-0.5)
    expect(r.center[1]).toBeCloseTo(1.5)
    expect([r.width, r.height]).toEqual([expect.closeTo(1), expect.closeTo(1)])
    expect(r.normal[2]).toBeCloseTo(1)
  })

  it('turns with the picture', () => {
    // On its side, the left of the picture is the top of the hardware.
    const r = screenRegion(flat, true, 0, 0, 0.5, 0.25)
    expect(r.center[0]).toBeCloseTo(0.75)
    expect(r.center[1]).toBeCloseTo(1)
    expect([r.width, r.height]).toEqual([expect.closeTo(2), expect.closeTo(0.5)])
    expect(r.up[0]).toBeCloseTo(1)
    const uv = new THREE.Vector2(r.center[0] / 2 + 0.5, r.center[1] / 4 + 0.5)
    expect(screenPoint(uv, true)).toEqual([expect.closeTo(0.25), expect.closeTo(0.125)])
    expect(screenPoint(new THREE.Vector2(1.2, -0.1), false)).toEqual([1, 1])
  })

  it('follows a display that folds', () => {
    const bent = new THREE.PlaneGeometry(2, 2, 2, 1)
    const p = bent.getAttribute('position')
    // The right half stands up towards the viewer.
    for (let i = 0; i < p.count; i++) if (p.getX(i) > 0.5) p.setXYZ(i, 0, p.getY(i), 1)
    const slot = slotOf(bent, 2, 2)
    expect(screenRegion(slot, false, 0, 0, 0.4, 1).normal[2]).toBeCloseTo(1)
    const r = screenRegion(slot, false, 0.6, 0, 0.4, 1)
    expect(r.normal[0]).toBeCloseTo(-1)
    expect(r.center[2]).toBeCloseTo(0.6)
    expect(r.width).toBeCloseTo(0.8)
  })

  it('has a direction even for a single point', () => {
    const r = screenRegion(flat, false, 1, 1, 0, 0)
    expect(r.center[1]).toBeCloseTo(-2)
    expect(r.normal[2]).toBeCloseTo(1)
    expect([r.width, r.height]).toEqual([0, 0])
  })
})

describe('silhouette', () => {
  it('finds the bounds of moved, bent and repeated parts', () => {
    const root = new THREE.Group()
    const parent = new THREE.Group()
    parent.add(root)
    const caster = <T extends THREE.Mesh>(m: T) => Object.assign(m, { castShadow: true })
    const ball = caster(new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32)))
    const keys = caster(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), undefined, 2))
    keys.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, 0))
    keys.setMatrixAt(1, new THREE.Matrix4().makeTranslation(3, 0, 0))
    root.add(ball, keys, new THREE.Mesh(new THREE.BoxGeometry(50, 50, 50)))
    parent.updateMatrixWorld(true)
    const s = new Silhouette(root)
    s.refresh()
    const hull: THREE.Vector3[] = []
    s.measure(hull)
    const box = new THREE.Box3().setFromPoints(hull)
    expect(box.max.x).toBeCloseTo(3.5, 5)
    expect(box.min.y).toBeCloseTo(-1, 2)

    ball.position.y = -2
    parent.updateMatrixWorld(true)
    s.measure(hull)
    expect(box.setFromPoints(hull).min.y).toBeCloseTo(-3, 2)
  })

  it('misses no vertex when it rules out whole runs of them', () => {
    const parent = new THREE.Group()
    const root = new THREE.Group()
    parent.add(root)
    const knot = new THREE.TorusKnotGeometry(3, 0.7, 180, 24, 2, 5)
    root.add(Object.assign(new THREE.Mesh(knot), { castShadow: true }))
    parent.updateMatrixWorld(true)
    const s = new Silhouette(root)
    s.refresh()
    const hull: THREE.Vector3[] = []
    s.measure(hull)
    const whole = new THREE.Box3().setFromBufferAttribute(knot.getAttribute('position') as THREE.BufferAttribute)
    expect(new THREE.Box3().setFromPoints(hull)).toEqual(whole)
  })
})

describe('caster batch', () => {
  it('merges what is rigid and leaves alone what moves by itself', () => {
    const root = new THREE.Group()
    const box = (x: number) => {
      const m = Object.assign(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), { castShadow: true })
      m.position.x = x
      root.add(m)
      return m
    }
    const [a, b, c] = [box(0), box(2), box(4)]
    const pass = new THREE.Layers()
    pass.set(DEVICE_CASTERS)
    const drawn = () => {
      const out: THREE.Mesh[] = []
      root.traverse((o) => void (o.layers.test(pass) && (o as THREE.Mesh).isMesh && out.push(o as THREE.Mesh)))
      return out
    }
    const reach = (m: THREE.Mesh) => new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position')).max.x
    root.updateMatrixWorld(true)
    markCasters(root, DEVICE_CASTERS)
    const batch = new CasterBatch(root)
    batch.refresh()
    expect(drawn()).toHaveLength(1)
    expect(reach(drawn()[0])).toBe(4.5)

    c.position.x = 9
    root.updateMatrixWorld(true)
    batch.check()
    expect(drawn()).toHaveLength(2)
    expect(drawn()).toContain(c)
    batch.dispose()
    expect(drawn()).toEqual([a, b, c])
  })

  it('leaves out for soft shadows what they cannot show', () => {
    const root = new THREE.Group()
    const slab = new THREE.BoxGeometry(2, 2, 0.1)
    const screw = new THREE.SphereGeometry(0.002, 16, 12).translate(0.203, 0.203, 0.053)
    for (const g of [slab, screw]) root.add(Object.assign(new THREE.Mesh(g), { castShadow: true }))
    root.updateMatrixWorld(true)
    new CasterBatch(root).refresh()
    const merged = root.children.at(-1) as THREE.Mesh
    const drawn = (coarse: boolean) => {
      detail.coarse = coarse
      ;(merged.onBeforeRender as () => void)()
      detail.coarse = false
      const { start, count } = merged.geometry.drawRange
      return merged.geometry.index!.array.slice(start, start + count)
    }
    expect(drawn(false)).toHaveLength(slab.index!.count + screw.index!.count)
    expect(drawn(true)).toHaveLength(slab.index!.count)
  })
})

describe('actor', () => {
  /** A case, a band that only some finishes have, and a screen. */
  function model(kit: MaterialKit) {
    const root = new THREE.Group()
    const body = Object.assign(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), kit.metal({ color: '#111' })), {
      castShadow: true,
    })
    const screen = slotOf(new THREE.PlaneGeometry(1, 1), 1, 1, kit.screen())
    root.add(body, screen.mesh)
    let band: THREE.Mesh | undefined
    const setFinish = vi.fn((finish: string) => {
      body.material = kit.metal({ color: finish === 'long' ? '#222' : '#111' })
      band?.removeFromParent()
      if (finish !== 'long') return
      band = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4, 0.1), kit.plastic({ color: '#333' }))
      band.castShadow = true
      root.add(band)
    })
    const built = { root, screens: [screen], setPose() {}, setFinish, dispose() {} } satisfies DeviceModel
    return { built, body, screen, band: () => band }
  }
  const device = (over: Partial<DeviceInstance>) => DeviceInstance.parse({ id: 'd', model: 'slab', finish: 'short', ...over })

  it('keeps the look on every part when the finish changes', () => {
    const kit = new MaterialKit()
    const { built, body, screen, band } = model(kit)
    const first = device({ look: 'clay' })
    const actor = new Actor(built, first, kit)
    actor.sync(first, first)
    const clay = body.material
    expect(clay.metalness).toBe(0)

    const next = { ...first, finish: 'long' }
    expect(actor.sync(next, next)).toBe(true)
    expect(body.material).toBe(clay)
    expect(band()!.material).toBe(clay)
    expect(screen.mesh.material).not.toBe(clay)
    expect(actor.now.box.max.y).toBeCloseTo(2)

    const real = { ...next, look: 'real' as const }
    actor.sync(real, real)
    expect(body.material.color.getHexString()).toBe('222222')
    expect((band()!.material as THREE.MeshPhysicalMaterial).color.getHexString()).toBe('333333')
  })

  it('stands where the document says while an animation moves it', () => {
    const kit = new MaterialKit()
    const base = device({})
    const actor = new Actor(model(kit).built, base, kit)
    actor.sync({ ...base, position: [0, 3, 0], rotation: [0, 0, 45] }, base)
    expect(actor.now.box.min.y).toBeCloseTo(3 - Math.SQRT1_2)
    expect(actor.rest.box.min.y).toBeCloseTo(-0.5)
    expect(actor.sync({ ...base, position: [0, 3, 0], rotation: [0, 0, 45] }, base)).toBe(false)
  })

  it('stands on a ground until it is told not to', () => {
    const kit = new MaterialKit()
    const base = device({ position: [0, 0.25, 0], rotation: [0, 0, 45] })
    const actor = new Actor(model(kit).built, base, kit)
    actor.sync(base, base)
    expect(actor.stand(-2)).toBe(true)
    expect(actor.rest.box.min.y).toBeCloseTo(-1.75)
    expect(actor.stand(-2)).toBe(false)

    const jump = { ...base, position: [0, 1.25, 0] as [number, number, number] }
    actor.sync(jump, base)
    expect(actor.stand(-2)).toBe(false)
    expect(actor.now.box.min.y).toBeCloseTo(-0.75)

    expect(actor.stand(null)).toBe(true)
    expect(actor.rest.box.min.y).toBeCloseTo(0.25 - Math.SQRT1_2)
  })

  it('keeps its feet on the ground while an animation turns it, when asked to', () => {
    const kit = new MaterialKit()
    const base = device({ position: [0, 1, 0] })
    const actor = new Actor(model(kit).built, base, kit)
    actor.sync({ ...base, rotation: [0, 0, 45] }, base, true)
    expect(actor.now.box.min.y).toBeCloseTo(0.5)
    actor.sync({ ...base, rotation: [0, 0, 45], position: [0, 3, 0] }, base, true)
    expect(actor.now.box.min.y).toBeCloseTo(2.5)
    expect(actor.rest.box.min.y).toBeCloseTo(0.5)
    actor.sync({ ...base, rotation: [0, 0, 45] }, base, false)
    expect(actor.now.box.min.y).toBeCloseTo(1 - Math.SQRT1_2)
  })

  it('lets materials that belong to the picture keep their look', () => {
    const kit = new MaterialKit()
    const { built, body, screen } = model(kit)
    const button = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshPhysicalMaterial())
    button.material.userData.ownLook = true
    const { material } = button
    built.root.add(button)
    const d = device({ look: 'clay' })
    new Actor(built, d, kit).sync(d, d)
    expect(button.material).toBe(material)
    expect(body.material).not.toBe(screen.mesh.material)
  })
})

it('gives a shadow on the ground a depth of its own, which the lens blur of a single frame goes by', () => {
  // Finished pictures blur it by moving the lens. Without a depth, the first frame blurred it like the horizon.
  const { material } = shadowCatcher({ uniforms: {} } as never)
  expect(material.depthWrite).toBe(true)
  expect(material.transparent).toBe(true)
})
