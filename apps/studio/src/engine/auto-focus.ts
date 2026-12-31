import * as THREE from 'three'
import type { DeviceModel } from './contracts'
import { locate } from './screens'

/**
 * What the lens focuses on when nobody says so: the display a photographer
 * would pick, or the rear cameras of a device that shows its back.
 *
 * Every piece of glass in the picture gets a cost, by its distance from the
 * middle of the frame and from the camera, and the cheapest one is it. The
 * answer depends on nothing but the moment, so a film looks the same however it
 * is played. All of it is smooth: glass gets dearer little by little as it
 * turns away or leaves the frame, and where two cost about the same the focus
 * passes from one to the other.
 */

/** A flat piece of glass in the frame of the mesh it belongs to: its middle, and the way to its right and upper edge. */
interface Pane {
  mesh: THREE.Object3D
  center: THREE.Vector3
  right: THREE.Vector3
  up: THREE.Vector3
  /** Whether it covers cameras instead of a display. */
  lenses: boolean
}

/** A device on the stage. */
interface Subject {
  readonly visible: boolean
  readonly model: DeviceModel
}

/** A display is bent when its middle is further from the line between its edges than this share of its width. */
const BENT = 0.02
/** Cosine to the eye from which glass begins to count, and where it fully does. */
const FACING = [0.04, 0.3] as const
/** Share of the glass that is in the picture, or of the picture that is glass, over which it begins to count. */
const PROMINENT = [0.1, 0.45] as const
/** What being twice as far away costs, against sitting at the upper edge of the frame instead of its middle. */
const FAR = 2
/** Displays come first where cameras are about as close. */
const LENSES = 0.12
/** Difference in cost over which the focus passes from one piece of glass to the next. */
const HANDOVER = 0.3
/** What the spot the camera aims at costs, for pictures that show no more of any glass than a corner or a sliver. */
const AIM = 1.6
/** The spot keeps to the inner part of the glass that is in the picture, this much of it. */
const INNER = 0.6

const { smoothstep } = THREE.MathUtils

/** The glass of one device. Displays that bend are measured again when they have moved. */
class Glass {
  private lenses: Pane[] = []
  private found: Pane[] = []
  private measured = -1

  constructor(private model: DeviceModel) {
    const front = new Set(model.screens.flatMap((s) => s.cutouts ?? []))
    model.root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh && !front.has(mesh) && mesh.geometry.hasAttribute('lensAt')) this.lenses.push(around(mesh))
    })
  }

  get panes(): readonly Pane[] {
    const { screens } = this.model
    let version = 0
    for (const { mesh } of screens) version += (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).version
    if (version !== this.measured) this.found = [...screens.flatMap(({ mesh }) => flats(mesh)), ...this.lenses]
    this.measured = version
    return this.found
  }
}

/** The box around the lenses in a mesh, as one pane that faces the way they do. */
function around(mesh: THREE.Mesh): Pane {
  const box = new THREE.Box3().setFromBufferAttribute(mesh.geometry.getAttribute('position') as THREE.BufferAttribute)
  const center = box.getCenter(new THREE.Vector3())
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5)
  const normals = mesh.geometry.getAttribute('normal')
  const out = new THREE.Vector3()
  for (let i = 0; i < normals.count; i++) out.add(corner.fromBufferAttribute(normals, i))
  const [x, y, z] = out.toArray().map(Math.abs)
  const axis = z >= x && z >= y ? 2 : y >= x ? 1 : 0
  const [a, b] = [(axis + 1) % 3, (axis + 2) % 3]
  const side = Math.sign(out.getComponent(axis)) || 1
  const right = new THREE.Vector3().setComponent(a, half.getComponent(a) * side)
  const up = new THREE.Vector3().setComponent(b, half.getComponent(b))
  center.setComponent(axis, center.getComponent(axis) + half.getComponent(axis) * side)
  return { mesh, center, right, up, lenses: true }
}

/** A display as flat panes: one, or two for one that folds. */
function flats(mesh: THREE.Mesh): Pane[] {
  const at = (u: number, v: number) => locate(mesh.geometry, u, v, new THREE.Vector3())
  // From its middle and the middle of its sides, for the corners of a round display are nowhere.
  const pane = (u: number, v: number, w: number, h: number): Pane => {
    const [left, right, low, high] = [at(u - w, v), at(u + w, v), at(u, v - h), at(u, v + h)]
    // Domed glass falls off towards its sides, so the plane that suits all of it lies a little below its middle.
    const sides = left.clone().add(right).add(low).add(high).multiplyScalar(0.25)
    const center = at(u, v).lerp(sides, 1 / 3)
    return {
      mesh,
      center,
      right: right.sub(left).multiplyScalar(0.5),
      up: high.sub(low).multiplyScalar(0.5),
      lenses: false,
    }
  }
  const middle = at(0.5, 0.5)
  const bent = (from: THREE.Vector3, to: THREE.Vector3) =>
    from.clone().add(to).multiplyScalar(0.5).distanceTo(middle) > BENT * from.distanceTo(to)
  if (bent(at(0, 0.5), at(1, 0.5))) return [pane(0.25, 0.5, 0.25, 0.5), pane(0.75, 0.5, 0.25, 0.5)]
  if (bent(at(0.5, 0), at(0.5, 1))) return [pane(0.5, 0.25, 0.5, 0.25), pane(0.5, 0.75, 0.5, 0.25)]
  return [pane(0.5, 0.5, 0.5, 0.5)]
}

/** Something to focus on: what taking it costs, and how far away it is. */
interface Claim {
  cost: number
  depth: number
}

/** Corners of a pane, cut to the frame. More than a rectangle has, for every edge may add one. */
const from: THREE.Vector3[] = Array.from({ length: 12 }, () => new THREE.Vector3())
const to: THREE.Vector3[] = Array.from({ length: 12 }, () => new THREE.Vector3())

/** Distances to the edges of the frame and to the eye, each negative beyond it. View space, slopes in `lens`. */
const EDGES: ((p: THREE.Vector3) => number)[] = [
  (p) => p.x - p.z * lens.x,
  (p) => -p.x - p.z * lens.x,
  (p) => p.y - p.z * lens.y,
  (p) => -p.y - p.z * lens.y,
  (p) => -p.z - 1e-4,
]

/** Cuts a polygon to the frame, in place. Returns how many corners it has then. */
function cut(polygon: THREE.Vector3[], spare: THREE.Vector3[], count: number): number {
  for (const inside of EDGES) {
    let n = 0
    for (let i = 0; i < count; i++) {
      const [p, q] = [polygon[i], polygon[(i + 1) % count]]
      const [a, b] = [inside(p), inside(q)]
      if (a >= 0) spare[n++].copy(p)
      if (a >= 0 !== b >= 0) spare[n++].lerpVectors(p, q, a / (a - b))
    }
    count = n
    for (let i = 0; i < n; i++) polygon[i].copy(spare[i])
  }
  return count
}

function claim({ mesh, center, right, up, lenses }: Pane, camera: THREE.PerspectiveCamera): Claim | null {
  toView.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
  middle.copy(center).applyMatrix4(toView)
  const place = (i: number, x: number, y: number) =>
    from[i].copy(center).addScaledVector(right, x).addScaledVector(up, y).applyMatrix4(toView)
  place(0, -1, -1)
  place(1, 1, -1)
  place(2, 1, 1)
  place(3, -1, 1)
  across.subVectors(from[1], from[0])
  along.subVectors(from[3], from[0])
  normal.crossVectors(across, along)
  const whole = normal.length()
  normal.divideScalar(whole || 1)
  const plane = normal.dot(middle)
  if (plane >= 0) return null
  const count = cut(from, to, 4)
  if (count < 3) return null

  // Its size in space tells how much of it is in the picture, its outline in the frame where that is.
  corner.set(0, 0, 0)
  for (let i = 0; i < count; i++) corner.add(across.crossVectors(from[i], from[(i + 1) % count]))
  const seen = corner.length() / 2 / whole
  let [area, x, y] = [0, 0, 0]
  for (let i = 0; i < count; i++) from[i].set(-from[i].x / from[i].z, -from[i].y / from[i].z, 0)
  for (let i = 0; i < count; i++) {
    const [p, q] = [from[i], from[(i + 1) % count]]
    const k = p.x * q.y - q.x * p.y
    area += k / 2
    x += ((p.x + q.x) * k) / 6
    y += ((p.y + q.y) * k) / 6
  }
  if (Math.abs(area) < 1e-9) return null
  spot.set(x / area, y / area, 0)
  // How far the frame has to go for its middle to be on the glass, and on the inner part of it.
  const away = nearest(count, 1).length()
  nearest(count, INNER)
  const depth = plane / (normal.x * near.x + normal.y * near.y - normal.z)
  const facing = -plane / depth / Math.hypot(near.x, near.y, 1)
  const share = Math.max(seen, Math.abs(area) / (4 * lens.x * lens.y))
  const say = smoothstep(facing, ...FACING) * smoothstep(share, ...PROMINENT)
  // The price grows beyond all bounds as glass turns away or leaves, so nothing jumps when it is gone.
  return say > 0 ? { cost: away / lens.y + (lenses ? LENSES : 0) - Math.log(say), depth } : null
}

/** Spot of the polygon in `from` closest to the middle of the frame, with it drawn in around `spot`. Written to `near`. */
function nearest(count: number, scale: number): THREE.Vector3 {
  let best = Number.POSITIVE_INFINITY
  let sides = 0
  const inner = (p: THREE.Vector3, out: THREE.Vector3) => out.subVectors(p, spot).multiplyScalar(scale).add(spot)
  for (let i = 0; i < count; i++) {
    inner(from[i], across)
    inner(from[(i + 1) % count], along).sub(across)
    sides += Math.sign(across.x * along.y - across.y * along.x)
    const k = THREE.MathUtils.clamp(-across.dot(along) / Math.max(1e-12, along.lengthSq()), 0, 1)
    across.addScaledVector(along, k)
    if (across.lengthSq() >= best) continue
    best = across.lengthSq()
    near.copy(across)
  }
  // On the same side of every edge, so on the glass.
  return Math.abs(sides) === count ? near.set(0, 0, 0) : near
}

const glasses = new WeakMap<DeviceModel, Glass>()

/**
 * How far away the sharp plane is, along the view of `camera`. `otherwise` is
 * for pictures without a display or a camera in them, like the edge of a phone
 * or a row of keys.
 */
export function autoFocus(subjects: Iterable<Subject>, camera: THREE.PerspectiveCamera, otherwise: number): number {
  const up = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  lens.set(up * camera.aspect, up)
  const claims: Claim[] = [{ cost: AIM, depth: otherwise }]
  for (const { visible, model } of subjects) {
    if (!visible) continue
    let glass = glasses.get(model)
    if (!glass) glasses.set(model, (glass = new Glass(model)))
    for (const pane of glass.panes) {
      const found = claim(pane, camera)
      if (found) claims.push({ ...found, cost: found.cost + FAR * Math.log2(found.depth / otherwise) })
    }
  }
  const least = Math.min(...claims.map((c) => c.cost))
  let [sum, depth] = [0, 0]
  for (const c of claims) {
    const weight = 1 - smoothstep(c.cost - least, 0, HANDOVER)
    sum += weight
    depth += weight * c.depth
  }
  return depth / sum
}

const lens = new THREE.Vector2()
const toView = new THREE.Matrix4()
const normal = new THREE.Vector3()
const middle = new THREE.Vector3()
const across = new THREE.Vector3()
const along = new THREE.Vector3()
const corner = new THREE.Vector3()
const spot = new THREE.Vector3()
const near = new THREE.Vector3()
