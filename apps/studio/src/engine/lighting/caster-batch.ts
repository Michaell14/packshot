import * as THREE from 'three'
import { DEVICE_CASTERS, detail } from './casters'

/** Only there to be replaced by the material of a depth pass. */
const blank = new THREE.MeshBasicMaterial()
/** Repeated parts with more vertices than this in total stay instanced. */
const MAX_REPEATED = 100_000
/** Cubes along the longest side that a soft shadow can tell apart. Each is half a texel of the finest map on the ground. */
const CUBES = 320

/** A mesh as it was when it was merged. */
interface Member {
  mesh: THREE.Mesh
  geometry: THREE.BufferGeometry
  version: number
  /** From the mesh to the object that holds the merged one. */
  matrix: THREE.Matrix4
}

interface Batch {
  merged: THREE.Mesh
  holder: THREE.Object3D
  members: Member[]
}

const copiesOf = (mesh: THREE.Mesh) => ((mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1)

const versionOf = (mesh: THREE.Mesh) =>
  (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).version +
  ((mesh as THREE.InstancedMesh).instanceMatrix?.version ?? 0)

const mergeable = ({ geometry }: THREE.Mesh, copies: number) =>
  geometry.drawRange.count === Number.POSITIVE_INFINITY &&
  (copies === 1 || geometry.getAttribute('position').count * copies <= MAX_REPEATED)

/** Whether nothing between a mesh and `holder` hides it. */
function shown(mesh: THREE.Object3D, holder: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = mesh; o && o !== holder; o = o.parent) if (!o.visible) return false
  return true
}

/** Made from local matrices, so it comes out identical wherever the device stands. */
function within(mesh: THREE.Object3D, holder: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4 {
  out.copy(mesh.matrix)
  for (let o = mesh.parent; o && o !== holder; o = o.parent) out.premultiply(o.matrix)
  return out
}

/**
 * Ground shadows and occlusion draw a device from dozens of directions while it
 * moves. This merges its casters into one mesh per rigid part that only those
 * passes see, so each direction costs a few draw calls instead of one per screw.
 */
export class CasterBatch {
  private batches: Batch[] = []
  /** Parts that a pose bends or moves by themselves. They are drawn as they are. */
  private loose = new WeakSet<THREE.Mesh>()

  constructor(private root: THREE.Object3D) {}

  /** Merges anew, after parts were added or removed. Local matrices must be current. */
  refresh() {
    this.release()
    const siblings = new Map<THREE.Object3D, THREE.Mesh[]>()
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.castShadow || this.loose.has(mesh)) return
      if (!mergeable(mesh, copiesOf(mesh)) || !shown(mesh, this.root)) return
      const list = siblings.get(mesh.parent!)
      if (list) list.push(mesh)
      else siblings.set(mesh.parent!, [mesh])
    })
    const single: THREE.Mesh[] = []
    for (const [parent, meshes] of siblings) {
      if (meshes.length > 1) this.merge(parent, meshes)
      else single.push(meshes[0])
    }
    if (single.length > 1) this.merge(this.root, single)
  }

  /** Call after every pose. Parts that changed by themselves leave the merged mesh for good. */
  check() {
    let changed = false
    for (const { holder, members } of this.batches) {
      for (const { mesh, geometry, version, matrix } of members) {
        const same = mesh.geometry === geometry && versionOf(mesh) === version && shown(mesh, holder)
        if (same && within(mesh, holder, placed).equals(matrix)) continue
        this.loose.add(mesh)
        changed = true
      }
    }
    if (changed) this.refresh()
  }

  private merge(holder: THREE.Object3D, meshes: THREE.Mesh[]) {
    const members = meshes.map((mesh) => ({
      mesh,
      geometry: mesh.geometry,
      version: versionOf(mesh),
      matrix: within(mesh, holder, new THREE.Matrix4()),
    }))
    const geometry = join(members)
    const all = geometry.index!.count
    const simple = simplify(geometry)
    const merged = new THREE.Mesh(geometry, blank)
    merged.layers.set(DEVICE_CASTERS)
    merged.onBeforeRender = () => (detail.coarse ? geometry.setDrawRange(all, simple) : geometry.setDrawRange(0, all))
    holder.add(merged)
    merged.updateMatrixWorld(true)
    for (const mesh of meshes) mesh.layers.disable(DEVICE_CASTERS)
    this.batches.push({ merged, holder, members })
  }

  private release() {
    for (const { merged, members } of this.batches) {
      merged.removeFromParent()
      merged.geometry.dispose()
      for (const { mesh } of members) mesh.layers.enable(DEVICE_CASTERS)
    }
    this.batches.length = 0
  }

  dispose() {
    this.release()
  }
}

/** Positions of all members in the frame of their holder. */
function join(members: Member[]): THREE.BufferGeometry {
  let vertices = 0
  let corners = 0
  for (const { mesh, geometry } of members) {
    const { count } = geometry.getAttribute('position')
    vertices += count * copiesOf(mesh)
    corners += (geometry.index?.count ?? count) * copiesOf(mesh)
  }
  const position = new Float32Array(vertices * 3)
  const index = new Uint32Array(corners)
  let v = 0
  let i = 0
  for (const { mesh, geometry, matrix } of members) {
    const from = geometry.getAttribute('position')
    const corner = geometry.index
    const n = corner?.count ?? from.count
    for (let copy = 0; copy < copiesOf(mesh); copy++) {
      placed.copy(matrix)
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
        ;(mesh as THREE.InstancedMesh).getMatrixAt(copy, instance)
        placed.multiply(instance)
      }
      if (corner) for (let k = 0; k < n; k++) index[i++] = v + corner.array[k]
      else for (let k = 0; k < n; k++) index[i++] = v + k
      const m = placed.elements
      for (let k = 0, o = v * 3; k < from.count; k++) {
        const x = from.getX(k)
        const y = from.getY(k)
        const z = from.getZ(k)
        position[o++] = m[0] * x + m[4] * y + m[8] * z + m[12]
        position[o++] = m[1] * x + m[5] * y + m[9] * z + m[13]
        position[o++] = m[2] * x + m[6] * y + m[10] * z + m[14]
      }
      v += from.count
    }
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(position, 3))
  out.setIndex(new THREE.BufferAttribute(index, 1))
  return out
}

/**
 * Puts a second set of triangles behind the first, in which all corners within
 * a small cube are one, and returns how many corners it has. Bevels, threads
 * and grilles collapse, which are most of a device.
 */
function simplify(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position').array
  const index = geometry.index!.array
  const count = position.length / 3
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  const per = CUBES / Math.max(max.x - min.x, max.y - min.y, max.z - min.z, 1e-6)

  // Finds the first corner in the same cube, by way of a table twice as long as there are corners.
  const cube = new Int32Array(count)
  const first = new Uint32Array(count)
  const mask = 2 ** Math.ceil(Math.log2(count * 2 + 1)) - 1
  const table = new Int32Array(mask + 1).fill(-1)
  for (let v = 0, o = 0; v < count; v++, o += 3) {
    const x = Math.floor((position[o] - min.x) * per)
    const y = Math.floor((position[o + 1] - min.y) * per)
    const z = Math.floor((position[o + 2] - min.z) * per)
    const here = (cube[v] = x + (CUBES + 1) * (y + (CUBES + 1) * z))
    let at = Math.imul(here, 0x9e3779b1) >>> 8
    while (table[at & mask] >= 0 && cube[table[at & mask]] !== here) at++
    if (table[at & mask] < 0) table[at & mask] = v
    first[v] = table[at & mask]
  }

  const both = new Uint32Array(index.length * 2)
  both.set(index)
  let end = index.length
  for (let i = 0; i < index.length; i += 3) {
    const a = first[index[i]]
    const b = first[index[i + 1]]
    const c = first[index[i + 2]]
    if (a === b || b === c || c === a) continue
    both[end++] = a
    both[end++] = b
    both[end++] = c
  }
  geometry.setIndex(new THREE.BufferAttribute(both.slice(0, end), 1))
  return end - index.length
}

const placed = new THREE.Matrix4()
const instance = new THREE.Matrix4()
