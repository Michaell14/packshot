import './no-page'
import { DEVICES } from '@packshot/core'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { DeviceModel } from '@/engine/contracts'
import { loadBuilder } from '@/engine/devices'
import { MaterialKit } from '@/engine/materials'

/** A sheet this close behind a picture shines through it in a wide shot, where depth is coarse. In millimetres. */
const CLOSE = 0.25
type Corners = [THREE.Vector3, THREE.Vector3, THREE.Vector3]

/** Triangles in millimetres, in the space that `matrix` leads to. */
function triangles({ geometry }: THREE.Mesh, matrix: THREE.Matrix4): Corners[] {
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const points = Array.from({ length: position.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix).multiplyScalar(100),
  )
  const order = index ? Array.from(index.array) : points.map((_, i) => i)
  const corners = (i: number) => order.slice(i * 3, i * 3 + 3).map((k) => points[k]) as Corners
  return Array.from({ length: order.length / 3 }, (_, i) => corners(i))
}

const area = ([a, b, c]: Corners) => ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2

/** Length of all sides that no other triangle shares: the way around a surface, and along every crack in it. */
function openEdges(shape: Corners[]): number {
  const open = new Map<string, number>()
  const name = (p: THREE.Vector3) => p.toArray().map((v) => Math.round(v * 1e3)).join()
  for (const t of shape)
    for (let i = 0; i < 3; i++) {
      const [a, b] = [t[i], t[(i + 1) % 3]]
      if (!open.delete(name(b) + name(a))) open.set(name(a) + name(b), a.distanceTo(b))
    }
  return [...open.values()].reduce((sum, l) => sum + l, 0)
}

/** Height of a triangle above or below a spot, or null when it is beside it. */
function heightAt(t: Corners, { x, y }: THREE.Vector3): number | null {
  const whole = area(t)
  if (Math.abs(whole) < 1e-6) return null
  const p = new THREE.Vector3(x, y, 0)
  const [a, b, c] = t
  const shares = [area([p, b, c]), area([a, p, c]), area([a, b, p])].map((s) => s / whole)
  return shares.some((s) => s < 0) ? null : shares[0] * a.z + shares[1] * b.z + shares[2] * c.z
}

function solids(model: DeviceModel): THREE.Mesh[] {
  const pictures = new Set<THREE.Object3D>(model.screens.flatMap((s) => [s.mesh, ...(s.cutouts ?? [])]))
  const out: THREE.Mesh[] = []
  const visit = (o: THREE.Object3D) => {
    if (pictures.has(o)) return
    const mesh = o as THREE.Mesh
    // An offset puts a sheet behind the picture wherever the two are too close to tell.
    if (mesh.isMesh && !(mesh.material as THREE.Material).polygonOffset) out.push(mesh)
    o.children.forEach(visit)
  }
  visit(model.root)
  return out
}

describe.each(DEVICES.map((info) => ({ info, name: info.name })))('displays of $name', ({ info }) => {
  it('are whole and have nothing right behind them', async () => {
    const build = await loadBuilder(info.family)
    const model = build({ info, kit: new MaterialKit() }, info.finishes[0].id)
    model.setPose({ lid: 90, unfold: 1, strap: 1, tilt: 0 })
    model.root.updateMatrixWorld(true)
    const others = solids(model)
    for (const { mesh, width, height } of model.screens) {
      // Its own frame in the size of the world, so that heights are millimetres.
      const place = new THREE.Matrix4().extractRotation(mesh.matrixWorld)
      const frame = place.copyPosition(mesh.matrixWorld).invert()
      const inFrame = (o: THREE.Mesh) => triangles(o, frame.clone().multiply(o.matrixWorld))
      const shape = inFrame(mesh)
      expect(openEdges(shape)).toBeLessThan((width + height) * 200 * 1.12)

      const spots = shape.flatMap((t) => {
        const middle = t[0].clone().add(t[1]).add(t[2]).divideScalar(3)
        return [middle, ...t.map((p) => p.clone().lerp(middle, 0.1))]
      })
      const inside = new THREE.Box3().setFromPoints(spots).expandByScalar(CLOSE)
      const near = others
        .flatMap(inFrame)
        .map((t) => ({ t, box: new THREE.Box3().setFromPoints(t).expandByVector(new THREE.Vector3(0, 0, 1e3)) }))
        .filter(({ t }) => inside.intersectsBox(new THREE.Box3().setFromPoints(t)))
      for (const s of spots)
        for (const { t, box } of near) {
          const z = box.containsPoint(s) ? heightAt(t, s) : null
          if (z !== null) expect(s.z - z).toBeGreaterThan(CLOSE)
        }
    }
    model.dispose()
  }, 30_000)
})
