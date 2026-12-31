import * as THREE from 'three'
import { loft, roundedRect } from '../../devices/kit/geometry'
import { PAINT, Parts, type Paint } from './parts'
import { v3 } from './plan'
import { collar, legs } from './stands'

const { black, steel, satin, cloth } = PAINT
/** The lining that shows inside the lip, and the tape that finishes its edge. */
const LINING: Paint = { color: '#3b3c3f', rough: 0.55, grain: 'cloth' }
const PIPING: Paint = { color: '#3d3f43', rough: 0.8 }

/** How far the diffuser sits behind the front edge. */
const RECESS = 0.5
const CORNER = 0.32

/**
 * A softbox that shines along +Z with its diffuser on z = 0: a deep lip, the
 * fabric shell stretched over four rods, the ring that takes the rods and the
 * flash head behind it.
 */
export function softbox(parts: Parts, [w, h]: readonly [number, number], depth: number) {
  const outline = (grow: number) => roundedRect((w + grow) * 2, (h + grow) * 2, CORNER + grow, 0, 5)
  const wall = (z0: number, z1: number, grow: number, facing: 1 | -1, paint: Paint) => {
    const g = loft(outline(grow), [
      { inset: 0, z: z0, nx: facing, nz: 0 },
      { inset: 0, z: z1, nx: facing, nz: 0 },
    ])
    parts.add(g, paint)
  }
  wall(RECESS, -0.12, 0.06, 1, cloth)
  wall(RECESS, 0, 0, -1, LINING)
  // A rounded edge all the way round the opening.
  const hem = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2
    return { inset: -Math.cos(a) * 0.075, z: RECESS + Math.sin(a) * 0.075, nx: Math.cos(a), nz: Math.sin(a) }
  })
  parts.add(loft(outline(0.03), hem.reverse()), PIPING)

  // The rods bow outwards, so the shell stays full before it closes in on the ring.
  const RING = 0.78
  const reach = (t: number) => Math.cos(t * Math.PI * 0.5) ** 0.8
  const at = (half: number, t: number) => RING + (half + 0.06 - RING) * reach(t)
  const rings = Array.from({ length: 13 }, (_, i) => i / 12)
  const shell: number[] = []
  const index: number[] = []
  const side = 6
  rings.forEach((t, r) => {
    const [x, y, z] = [at(w, t), at(h, t), -0.12 - depth * t]
    const loop = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([sx, sy], q, all) => {
      const [nx, ny] = all[(q + 1) % 4]
      return Array.from({ length: side }, (_, i) => {
        const k = i / side
        // Fabric sags a little between the rods.
        const sag = 1 - 0.05 * Math.sin(k * Math.PI) * Math.sin(t * Math.PI)
        return [(sx + (nx - sx) * k) * x * (sx === nx ? sag : 1), (sy + (ny - sy) * k) * y * (sy === ny ? sag : 1), z]
      })
    })
    shell.push(...loop.flat())
    const n = loop.length
    if (r === 0) return
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const [a, b] = [(r - 1) * n, r * n]
      index.push(a + i, b + i, a + j, a + j, b + i, b + j)
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(shell, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((shell.length / 3) * 2), 2))
  g.setIndex(index)
  g.computeVertexNormals()
  parts.add(g, cloth)
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const rod = rings.map((t) => v3(sx * at(w, t), sy * at(h, t), -0.12 - depth * t))
    parts.tube(rod, 0.055, cloth, 26, 8)
  }

  const back = -0.12 - depth
  const axis = v3(0, 0, -1)
  parts.lathe(
    v3(0, 0, back + 0.1),
    axis,
    [[0.8, 0], [1.08, 0.02], [1.12, 0.08], [1.12, 0.3], [1.04, 0.36], [0.74, 0.36]],
    satin,
    40,
  )
  parts.lathe(
    v3(0, 0, back - 0.26),
    axis,
    [[0.7, 0], [0.74, 0.05], [0.74, 2.5], [0.68, 2.62], [0.5, 2.66], [0, 2.66]],
    black,
    40,
  )
  for (let i = 0; i < 5; i++)
    parts.lathe(
      v3(0, 0, back - 1.5 - i * 0.17),
      axis,
      [[0.74, 0], [0.765, 0.02], [0.765, 0.06], [0.74, 0.08]],
      cloth,
      32,
    )
  // The yoke under the head. The pole of the stand ends in it.
  parts.box(v3(0, -0.95, back - 1.1), [0.42, 0.5, 0.7], black, undefined, 0.05)
}

/** Distance from the diffuser to the point that the stand holds. */
export const yokeDepth = (depth: number) => depth + 0.12 + 1.1

/**
 * A softbox on a stand that can be moved without rebuilding anything: feet
 * that stay on the floor, a pole that grows, an arm for lamps that hang over
 * the table, and the box itself.
 */
export class StandingLamp {
  readonly root = new THREE.Group()
  readonly box = new THREE.Group()
  private feet: THREE.Mesh
  private pole: THREE.Mesh
  private arm: THREE.Mesh
  private joint: THREE.Mesh
  /** Height at which the pole leaves the feet. */
  private leave = 0

  constructor(
    readonly half: readonly [number, number],
    private depth: number,
    floor: number,
    things: THREE.Material,
    diffuser: THREE.Material,
  ) {
    const make = (draw: (parts: Parts) => void) => {
      const parts = new Parts()
      draw(parts)
      return new THREE.Mesh(parts.build(), things)
    }
    this.feet = make((parts) => {
      this.leave = legs(parts, 0, 0, floor, 0.4, 4.6)
      collar(parts, v3(0, this.leave, 0), 0.17, 1)
    })
    const rod = (r: number) => (parts: Parts) => parts.bar(v3(0, 0, 0), v3(0, 1, 0), r, steel)
    this.pole = make(rod(0.13))
    this.arm = make(rod(0.11))
    this.joint = make((parts) => collar(parts, v3(), 0.13, 2.4))
    const shell = make((parts) => softbox(parts, half, depth))
    const front = new THREE.Mesh(new THREE.PlaneGeometry(half[0] * 2, half[1] * 2), diffuser)
    this.box.add(shell, front)
    this.box.matrixAutoUpdate = false
    this.root.add(this.feet, this.pole, this.arm, this.joint, this.box)
    this.root.traverse((o) => void (o.frustumCulled = false))
  }

  /** `clear` is how close to the subject the stand may come. */
  place(at: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, size: number, clear: number) {
    const n = v3().crossVectors(u, v).normalize()
    const [side, up] = [u.clone().normalize(), v.clone().normalize()]
    const grow = v3(size, size, size)
    this.box.matrix.makeBasis(side, up, n).scale(grow).setPosition(at)
    this.box.matrixWorldNeedsUpdate = true
    const hold = at.clone().addScaledVector(n, -yokeDepth(this.depth) * size).addScaledVector(up, -1.15 * size)
    const away = Math.hypot(hold.x, hold.z)
    const k = Math.max(1, clear / Math.max(away, 1e-3))
    const foot = away > 0.5 ? v3(hold.x * k, 0, hold.z * k) : v3(0, 0, -clear)
    this.feet.position.set(foot.x, 0, foot.z)
    this.feet.rotation.y = Math.atan2(foot.x, foot.z)
    const top = Math.max(hold.y, this.leave + 0.5)
    stretch(this.pole, foot.clone().setY(this.leave), foot.clone().setY(top + 0.2))
    this.joint.position.set(foot.x, top, foot.z)
    stretch(this.arm, foot.clone().setY(top), hold)
  }

  dispose() {
    this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
  }
}

/** Fits a bar of length one along Y between two points. */
function stretch(bar: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  const d = b.clone().sub(a)
  const length = d.length()
  bar.visible = length > 0.05
  bar.position.copy(a)
  bar.scale.set(1, Math.max(length, 1e-3), 1)
  bar.quaternion.setFromUnitVectors(v3(0, 1, 0), d.normalize())
}
