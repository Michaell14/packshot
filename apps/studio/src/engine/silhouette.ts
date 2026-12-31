import * as THREE from 'three'

/** Directions in which a hull is exact: an even spread, plus the axes. */
const DIRECTIONS: THREE.Vector3[] = []
for (let i = 0; i < 96; i++) {
  const y = 1 - ((i + 0.5) / 96) * 2
  const r = Math.sqrt(1 - y * y)
  const a = i * 2.39996323
  DIRECTIONS.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r))
}
for (const axis of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)])
  DIRECTIONS.push(axis, axis.clone().negate())

/** Vertices looked at per part. Finer tessellation than this only repeats itself. */
const DETAIL = 6000
/** Extra vertices per part, spread evenly, for straps and displays that bend into a new outline. */
const SPREAD = 64
/** Vertices that are ruled out together. */
const RUN = 16
/** Added to their box, so rounding never rules out one that counts. */
const SLACK = 1e-9

/** The few vertices of a mesh that can ever touch the outline of the whole model. */
interface Part {
  mesh: THREE.Mesh
  geometry: THREE.BufferGeometry
  vertices: number[]
  /** Which copy each vertex belongs to, for instanced meshes. */
  copies: number[] | null
}

const vertex = new THREE.Vector3()
const matrix = new THREE.Matrix4()
const instance = new THREE.Matrix4()
const inverse = new THREE.Matrix4()
const run = new THREE.Box3()

function read({ mesh, vertices, copies }: Part, i: number): THREE.Vector3 {
  vertex.fromBufferAttribute(mesh.geometry.getAttribute('position'), vertices[i])
  if (copies) {
    ;(mesh as THREE.InstancedMesh).getMatrixAt(copies[i], instance)
    vertex.applyMatrix4(instance)
  }
  return vertex
}

/**
 * The first vertex to reach furthest in each direction. Neighbours in a mesh
 * are mostly neighbours in its list too, so whole runs of them are ruled out
 * by the box around them. That leaves a small part of half a million products.
 */
function extremes(part: Part): number[] {
  const count = part.vertices.length
  const runs = Math.ceil(count / RUN)
  const xyz = new Float64Array(count * 3)
  /** Centre and half size of the box around each run. */
  const boxes = new Float64Array(runs * 6)
  const bounds = new Float64Array(runs)
  for (let r = 0; r < runs; r++) {
    run.makeEmpty()
    for (let i = r * RUN; i < Math.min((r + 1) * RUN, count); i++) {
      run.expandByPoint(read(part, i))
      vertex.toArray(xyz, i * 3)
    }
    run.getCenter(vertex).toArray(boxes, r * 6)
    run.getSize(vertex).multiplyScalar(0.5).addScalar(SLACK).toArray(boxes, r * 6 + 3)
  }
  const out: number[] = []
  for (const { x, y, z } of DIRECTIONS) {
    let best = Number.NEGATIVE_INFINITY
    let extreme = -1
    const look = (r: number) => {
      const end = Math.min((r + 1) * RUN, count)
      for (let i = r * RUN, k = i * 3; i < end; i++, k += 3) {
        const reach = xyz[k] * x + xyz[k + 1] * y + xyz[k + 2] * z
        if (reach < best || (reach === best && i >= extreme)) continue
        best = reach
        extreme = i
      }
    }
    // The most promising run goes first, so it rules out nearly all of the others.
    let first = 0
    for (let r = 0, b = 0; r < runs; r++, b += 6) {
      const middle = boxes[b] * x + boxes[b + 1] * y + boxes[b + 2] * z
      bounds[r] = middle + boxes[b + 3] * Math.abs(x) + boxes[b + 4] * Math.abs(y) + boxes[b + 5] * Math.abs(z)
      if (bounds[r] > bounds[first]) first = r
    }
    look(first)
    for (let r = 0; r < runs; r++) if (bounds[r] > best) look(r)
    if (extreme >= 0) out.push(extreme)
  }
  return out
}

/**
 * Extreme points of a model, so exact bounds cost a hundred transforms instead
 * of a full vertex scan. The scan happens once per set of meshes. A new pose
 * only moves the vertices it singled out, which is cheap enough for animation.
 */
export class Silhouette {
  private parts: Part[] = []
  private best = new Float64Array(DIRECTIONS.length)

  constructor(private root: THREE.Object3D) {}

  /** Looks for casters that were added, removed or given other geometry. Call it before the first `measure`. */
  refresh() {
    const known = new Map(this.parts.map((p) => [p.mesh, p]))
    const parts: Part[] = []
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.castShadow) return
      const part = known.get(mesh)
      parts.push(part?.geometry === mesh.geometry ? part : this.scan(mesh))
    })
    this.parts = parts
  }

  private scan(mesh: THREE.Mesh): Part {
    const { count } = mesh.geometry.getAttribute('position')
    const inst = mesh as THREE.InstancedMesh
    const total = count * (inst.isInstancedMesh ? inst.count : 1)
    const step = Math.max(1, Math.floor(total / DETAIL))
    const { geometry } = mesh
    const all: Part = { mesh, geometry, vertices: [], copies: inst.isInstancedMesh ? [] : null }
    for (let i = 0; i < total; i += step) {
      all.vertices.push(i % count)
      all.copies?.push(Math.floor(i / count))
    }
    const picked = new Set(extremes(all))
    const skip = Math.max(1, Math.floor(all.vertices.length / SPREAD))
    for (let i = 0; i < all.vertices.length; i += skip) picked.add(i)
    const keep = [...picked]
    return {
      mesh,
      geometry,
      vertices: keep.map((i) => all.vertices[i]),
      copies: all.copies && keep.map((i) => all.copies![i]),
    }
  }

  /**
   * Writes the extreme points as seen from the parent of the root, and into `all` every point they were picked from.
   * World matrices must be current.
   */
  measure(out: THREE.Vector3[], all: number[] = []) {
    const { best } = this
    all.length = 0
    best.fill(Number.NEGATIVE_INFINITY)
    out.length = this.parts.length ? DIRECTIONS.length : 0
    inverse.copy(this.root.parent!.matrixWorld).invert()
    for (const part of this.parts) {
      matrix.multiplyMatrices(inverse, part.mesh.matrixWorld)
      for (let i = 0; i < part.vertices.length; i++) {
        const v = read(part, i).applyMatrix4(matrix)
        all.push(v.x, v.y, v.z)
        for (let d = 0; d < DIRECTIONS.length; d++) {
          const reach = v.dot(DIRECTIONS[d])
          if (reach <= best[d]) continue
          best[d] = reach
          ;(out[d] ??= new THREE.Vector3()).copy(v)
        }
      }
    }
  }
}
