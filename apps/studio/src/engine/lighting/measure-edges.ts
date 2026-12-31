import * as THREE from 'three'
import { LONGEST } from './fine-edges'

/** Radius from which on an edge is left alone, in world units. It would have to be far away to need this. */
const WIDEST = 0.025
/** Turn between neighbouring normals below which a surface counts as flat. */
const FLAT = 0.03
/** Largest turn of an edge as a whole. Half-round lips have no faces to slide along. */
const MOST_TURN = (130 * Math.PI) / 180
/** Rows of an edge bend at least this much compared to the tightest one. What comes after belongs to the face. */
const BENT = 0.08
/** Share of the face next to it that a rounding may take up. */
const ROOM = 0.8
/** Points closer than this are the same, in world units. */
const TOUCH = 1e-5
/** An edge that cannot gain this share of its radius is not worth the data. */
const WORTH = 0.15

/** Rounding across an edge, from one face to the other. */
interface Edge {
  points: number[]
  radius: number
  /** How much the radius may grow. */
  room: number
}

/** The surface of a mesh, where vertices with the same place and normal are one point. */
class Surface {
  /** Point of each vertex. */
  readonly of: Int32Array
  /** How many points there are. */
  count = 0
  /** One vertex of each point. */
  readonly vertex: Int32Array
  /** Whether another face touches the point at an angle. */
  readonly creased: Uint8Array
  /** Neighbours of point `i` are `near[first[i]]` up to `near[first[i + 1]]`. */
  readonly first: Int32Array
  readonly near: Int32Array

  constructor(
    readonly position: ArrayLike<number>,
    readonly normal: ArrayLike<number>,
    readonly index: Uint32Array,
    touch: number,
  ) {
    this.vertex = new Int32Array(position.length / 3)
    this.creased = new Uint8Array(position.length / 3)
    this.of = this.weld(touch)
    const first = new Int32Array(this.count + 1)
    const each = (visit: (a: number, b: number) => void) => {
      for (let i = 0; i < index.length; i++) {
        const a = this.of[index[i]]
        const b = this.of[index[i % 3 === 2 ? i - 2 : i + 1]]
        if (a === b) continue
        visit(a, b)
        visit(b, a)
      }
    }
    each((a) => first[a + 1]++)
    for (let i = 1; i < first.length; i++) first[i] += first[i - 1]
    const next = first.slice()
    const near = new Int32Array(first[first.length - 1])
    each((a, b) => {
      near[next[a]++] = b
    })
    this.first = first
    this.near = near
  }

  private weld(touch: number): Int32Array {
    const { position: p, normal: n, vertex, creased } = this
    const count = vertex.length
    const of = new Int32Array(count)
    const cell = touch * 16
    const mask = 2 ** Math.ceil(Math.log2(count * 2 + 1)) - 1
    const head = new Int32Array(mask + 1).fill(-1)
    // Close to a corner between cells a point is filed under eight of them.
    const next = new Int32Array(count * 8)
    const filed = new Int32Array(count * 8)
    let files = 0
    const slot = (x: number, y: number, z: number) =>
      (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask
    const at = (v: number) => Math.floor(v / cell)
    for (let i = 0; i < count; i++) {
      const x = p[i * 3]
      const y = p[i * 3 + 1]
      const z = p[i * 3 + 2]
      let point = -1
      let crease = 0
      for (let e = head[slot(at(x), at(y), at(z))]; e >= 0; e = next[e]) {
        const k = vertex[filed[e]] * 3
        if (Math.abs(p[k] - x) > touch || Math.abs(p[k + 1] - y) > touch || Math.abs(p[k + 2] - z) > touch) continue
        if (n[k] * n[i * 3] + n[k + 1] * n[i * 3 + 1] + n[k + 2] * n[i * 3 + 2] > 0.999) {
          point = filed[e]
          break
        }
        crease = creased[filed[e]] = 1
      }
      if (point < 0) {
        point = this.count++
        vertex[point] = i
        creased[point] = crease
        // Filed under every cell that it comes close to, so that looking into one of them is enough.
        for (let cx = at(x - touch); cx <= at(x + touch); cx++)
          for (let cy = at(y - touch); cy <= at(y + touch); cy++)
            for (let cz = at(z - touch); cz <= at(z + touch); cz++) {
              const s = slot(cx, cy, cz)
              next[files] = head[s]
              filed[files] = point
              head[s] = files++
            }
      }
      of[i] = point
    }
    return of
  }
}

/** Finds the roundings across `surface`. Distances are in units of the mesh, `unit` of them make one in the world. */
function roundings(surface: Surface, unit: number): Edge[] {
  const { position: p, normal: n, vertex, first, near, count } = surface
  /** How sharply the surface turns between two points, or 0 where it is flat or hollow. */
  const bend = (a: number, b: number) => {
    const i = vertex[a] * 3
    const j = vertex[b] * 3
    const nx = n[j] - n[i]
    const ny = n[j + 1] - n[i + 1]
    const nz = n[j + 2] - n[i + 2]
    const px = p[j] - p[i]
    const py = p[j + 1] - p[i + 1]
    const pz = p[j + 2] - p[i + 2]
    const turn = nx * nx + ny * ny + nz * nz
    if (turn < FLAT * FLAT || nx * px + ny * py + nz * pz <= 0) return 0
    return Math.sqrt(turn / (px * px + py * py + pz * pz))
  }
  const bends = new Float32Array(near.length)
  const steepest = new Int32Array(count).fill(-1)
  const sharpness = new Float32Array(count)
  for (let a = 0; a < count; a++)
    for (let k = first[a]; k < first[a + 1]; k++) {
      const s = (bends[k] = bend(a, near[k]))
      if (s <= sharpness[a]) continue
      sharpness[a] = s
      steepest[a] = near[k]
    }

  const taken = new Int32Array(count).fill(-1)
  const edges: Edge[] = []
  /** Follows the turn of the normal from `from` over `to` until the surface is flat again. */
  const walk = (from: number, to: number, least: number): number[] => {
    const path = [to]
    for (let a = from, b = to; path.length < 48; ) {
      const i = vertex[a] * 3
      const j = vertex[b] * 3
      const dx = n[j] - n[i]
      const dy = n[j + 1] - n[i + 1]
      const dz = n[j + 2] - n[i + 2]
      const long = Math.hypot(dx, dy, dz)
      let best = least
      let next = -1
      for (let k = first[b]; k < first[b + 1]; k++) {
        const s = bends[k]
        if (s <= best) continue
        const c = near[k]
        const l = vertex[c] * 3
        const ex = n[l] - n[j]
        const ey = n[l + 1] - n[j + 1]
        const ez = n[l + 2] - n[j + 2]
        if (dx * ex + dy * ey + dz * ez < 0.8 * long * Math.hypot(ex, ey, ez)) continue
        best = s
        next = c
      }
      if (next < 0) break
      path.push(next)
      a = b
      b = next
    }
    return path
  }
  for (let seed = 0; seed < count; seed++) {
    if (taken[seed] >= 0 || sharpness[seed] * WIDEST * unit < 1) continue
    const beside = steepest[seed]
    const least = sharpness[seed] * BENT
    const points = [...walk(beside, seed, least).reverse(), ...walk(seed, beside, least)]
    let length = 0
    let turn = 0
    for (let k = 1; k < points.length; k++) {
      const i = vertex[points[k - 1]] * 3
      const j = vertex[points[k]] * 3
      length += Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2])
      turn += 2 * Math.asin(Math.min(1, Math.hypot(n[j] - n[i], n[j + 1] - n[i + 1], n[j + 2] - n[i + 2]) / 2))
    }
    const edge = { points, radius: length / turn, room: Number.POSITIVE_INFINITY }
    if (turn > MOST_TURN || turn < 0.2 || points.some((q) => surface.creased[q])) edge.room = 0
    const own = edges.push(edge) - 1
    for (const q of points) {
      // Two roundings without a face between them have no room to grow.
      if (taken[q] >= 0) edge.room = edges[taken[q]].room = 0
      else taken[q] = own
    }
  }
  return edges
}

/** Limits every edge to the room that the faces next to it have. `move` is the way of each point per unit of growth. */
function fitToFaces(surface: Surface, edges: Edge[], edgeOf: Int32Array, move: Float32Array) {
  const { position: p, normal: n, vertex, of, index } = surface
  /** Ends of roundings that have a face ahead of them. */
  const ahead = new Uint8Array(surface.count)
  const a = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const mb = new THREE.Vector3()
  const mc = new THREE.Vector3()
  const face = new THREE.Vector3()
  const side = new THREE.Vector3()
  const way = new THREE.Vector3()
  const corner = [0, 0, 0]
  const steady = (i: number, j: number) => {
    const k = vertex[i] * 3
    const l = vertex[j] * 3
    return n[k] * n[l] + n[k + 1] * n[l + 1] + n[k + 2] * n[l + 2] > 0.97
  }
  for (let t = 0; t < index.length; t += 3) {
    for (let k = 0; k < 3; k++) corner[k] = of[index[t + k]]
    const [u, v, w] = corner
    if (edgeOf[u] < 0 && edgeOf[v] < 0 && edgeOf[w] < 0) continue
    if (u === v || v === w || u === w || !steady(u, v) || !steady(v, w) || !steady(u, w)) continue
    a.fromArray(p, vertex[u] * 3)
    ab.fromArray(p, vertex[v] * 3).sub(a)
    ac.fromArray(p, vertex[w] * 3).sub(a)
    face.crossVectors(ab, ac)
    const area = face.length()
    if (area < 1e-16) continue
    face.divideScalar(area)
    // The triangle may shrink to a part of itself, but it must not turn over.
    way.fromArray(move, u * 3)
    mb.fromArray(move, v * 3).sub(way)
    mc.fromArray(move, w * 3).sub(way)
    const lost = -(side.crossVectors(mb, ac).dot(face) + way.crossVectors(ab, mc).dot(face))
    const room = lost > 0 ? (ROOM * area) / lost : Number.POSITIVE_INFINITY
    for (let k = 0; k < 3; k++) {
      const q = corner[k]
      if (edgeOf[q] < 0) continue
      const edge = edges[edgeOf[q]]
      edge.room = Math.min(edge.room, room)
      a.fromArray(p, vertex[q] * 3)
      way.fromArray(move, q * 3)
      ab.fromArray(p, vertex[corner[(k + 1) % 3]] * 3).sub(a)
      ac.fromArray(p, vertex[corner[(k + 2) % 3]] * 3).sub(a)
      const slack = -1e-3 * way.length()
      if (side.crossVectors(ab, way).dot(face) < slack * ab.length()) continue
      if (side.crossVectors(way, ac).dot(face) >= slack * ac.length()) ahead[q] = 1
    }
  }
  for (const edge of edges) if (!ahead[edge.points[0]] || !ahead[edge.points[edge.points.length - 1]]) edge.room = 0
}

/** Joins one attribute of several geometries. */
function joined(parts: THREE.BufferGeometry[], name: string): Float32Array {
  const lists = parts.map((g) => g.getAttribute(name).array)
  const all = new Float32Array(lists.reduce((sum, list) => sum + list.length, 0))
  let at = 0
  for (const list of lists) {
    all.set(list, at)
    at += list.length
  }
  return all
}

/**
 * Stores the roundings of `parts` with their vertices. The parts lie in one frame, and the faces on either side of an
 * edge may belong to two of them. `unit` of their units make one in the world.
 */
function measure(parts: THREE.BufferGeometry[], unit: number) {
  const normal = joined(parts, 'normal')
  const index = new Uint32Array(parts.reduce((sum, g) => sum + g.getIndex()!.count, 0))
  let start = 0
  let filled = 0
  for (const g of parts) {
    const own = g.getIndex()!.array
    for (let i = 0; i < own.length; i++) index[filled++] = own[i] + start
    start += g.getAttribute('position').count
  }
  const surface = new Surface(joined(parts, 'position'), normal, index, TOUCH * unit)
  const { vertex, of, count } = surface
  const edges = roundings(surface, unit)
  const edgeOf = new Int32Array(count).fill(-1)
  const move = new Float32Array(count * 3)
  const from = new THREE.Vector3()
  const middle = new THREE.Vector3()
  const turned = new THREE.Vector3()
  edges.forEach(({ points, room }, e) => {
    if (!room) return
    from.fromArray(normal, vertex[points[0]] * 3).normalize()
    middle.fromArray(normal, vertex[points[points.length - 1]] * 3).normalize()
    const both = 1 + from.dot(middle)
    middle.add(from).divideScalar(both)
    for (const q of points) {
      edgeOf[q] = e
      turned.fromArray(normal, vertex[q] * 3).normalize().sub(middle).toArray(move, q * 3)
    }
  })
  fitToFaces(surface, edges, edgeOf, move)

  start = 0
  for (const g of parts) {
    const { count } = g.getAttribute('position')
    const ways = new Int16Array(count * 4)
    const sizes = new Float32Array(count * 2)
    let found = false
    for (let i = 0; i < count; i++) {
      const q = of[start + i]
      if (edgeOf[q] < 0) continue
      const { radius, room } = edges[edgeOf[q]]
      if (room <= WORTH * radius) continue
      found = true
      for (let k = 0; k < 3; k++) ways[i * 4 + k] = Math.round((move[q * 3 + k] / LONGEST) * 32767)
      sizes[i * 2] = radius
      sizes[i * 2 + 1] = radius + room
    }
    start += count
    if (!found || g.hasAttribute('edgeSize')) continue
    g.setAttribute('edgeWay', new THREE.BufferAttribute(ways, 4, true))
    g.setAttribute('edgeSize', new THREE.BufferAttribute(sizes, 2))
  }
}

const measured = new WeakSet<THREE.BufferGeometry>()
const still = new THREE.Matrix4()

/**
 * Whether to measure the edges of a mesh. What bends with a pose would need new data all the time. Instances are the
 * caps of a keyboard: eighty times four edges in black plastic, which cost a lot and draw no line.
 */
const measurable = (mesh: THREE.Mesh) =>
  mesh.isMesh &&
  !(mesh as THREE.InstancedMesh).isInstancedMesh &&
  (mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial &&
  mesh.geometry.getIndex() !== null &&
  mesh.geometry.hasAttribute('normal') &&
  (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).usage !== THREE.DynamicDrawUsage

/** Finds the roundings of every part of a device that has not been seen before. */
export function measureEdges(root: THREE.Object3D) {
  root.updateMatrixWorld(true)
  const whole = root.matrixWorld.getMaxScaleOnAxis()
  root.traverse((o) => {
    const parts = (o.children as THREE.Mesh[]).filter(measurable)
    if (parts.every((c) => measured.has(c.geometry))) return
    for (const c of parts) measured.add(c.geometry)
    const alone = parts.filter((c) => !c.matrix.equals(still))
    const together = parts.filter((c) => !alone.includes(c)).map((c) => c.geometry)
    if (together.length) measure(together, whole / o.matrixWorld.getMaxScaleOnAxis())
    for (const c of alone) measure([c.geometry], whole / c.matrixWorld.getMaxScaleOnAxis())
  })
}
