import * as THREE from 'three'
import {
  type Outline,
  circle,
  fill,
  inset,
  loft,
  merge,
  place,
  roundedEdge,
  roundedRect,
} from '../../devices/kit/geometry'
import { rivenEdge } from './riven'
import { MAX_PIECES } from './surface-shader'

/** One simple body of a set, in set space with Y up. */
export interface Piece {
  kind: 'box' | 'cylinder' | 'arch'
  /** Centre of the body. */
  center: [number, number, number]
  /** Half sizes along x, y and z. Cylinders use x as their radius. */
  half: [number, number, number]
  /** Radius of the worked edge. */
  edge: number
  /** Turn around Y in radians. */
  turn?: number
  /** Radius of vertical corners. */
  corner?: number
  /** Arches only: half width of the opening. */
  opening?: number
  material?: THREE.Material
}

const KIND = { box: 0, cylinder: 1, arch: 2 } as const

/** Cap made of concentric rings. The lens model bends per vertex, so large faces need some. */
function cap(outline: Outline, z: number, rings = 10): THREE.BufferGeometry {
  const n = outline.points.length
  const pos: number[] = [0, 0, z]
  const idx: number[] = []
  for (let r = 1; r <= rings; r++) {
    for (const p of outline.points) pos.push((p.x * r) / rings, (p.y * r) / rings, z)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const outer = 1 + (r - 1) * n
      if (r === 1) idx.push(0, 1 + i, 1 + j)
      else idx.push(outer - n + i, outer + i, outer + j, outer - n + i, outer + j, outer - n + j)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  const normals = Array.from({ length: pos.length }, (_, i) => (i % 3 === 2 ? 1 : 0))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
  g.setIndex(idx)
  return g
}

/** Horseshoe with its feet on y = -half height. */
function archOutline(x: number, height: number, opening: number, segments = 48): Outline {
  const spring = height / 2 - x
  const foot = -height / 2
  const sweep = (r: number, from: number, to: number) =>
    Array.from({ length: segments + 1 }, (_, i) => {
      const a = from + ((to - from) * i) / segments
      return new THREE.Vector2(Math.cos(a) * r, spring + Math.sin(a) * r)
    })
  // A second point just above each corner keeps the shading of the long legs flat.
  const leg = (at: number, up: boolean) => {
    const ends = [new THREE.Vector2(at, foot), new THREE.Vector2(at, foot + 0.01)]
    return up ? ends : ends.reverse()
  }
  return outlineOf([
    ...leg(x, true),
    ...sweep(x, 0, Math.PI),
    ...leg(-x, false),
    ...leg(-opening, true),
    ...sweep(opening, Math.PI, 0),
    ...leg(opening, false),
  ])
}

function outlineOf(points: THREE.Vector2[]): Outline {
  const n = points.length
  const normals = points.map((_, i) => {
    const a = points[(i + n - 1) % n]
    const b = points[(i + 1) % n]
    return new THREE.Vector2(b.y - a.y, a.x - b.x).normalize()
  })
  const lengths = [0]
  for (let i = 0; i < n; i++) lengths.push(lengths[i] + points[i].distanceTo(points[(i + 1) % n]))
  return { points, normals, lengths }
}

function pieceGeometry(p: Piece, riven: number): THREE.BufferGeometry {
  const [x, y, z] = p.half
  if (p.kind === 'arch') return archGeometry(p)
  const outline = p.kind === 'cylinder' ? circle(x, 128) : roundedRect(x * 2, z * 2, p.corner ?? p.edge, 0.4, 8)
  if (riven) {
    const { side, top, bottom } = rivenEdge(outline, y, riven)
    return place(merge([cap(top, y), side, fill(bottom, -y, -1)]), 0, 0, 0, -Math.PI / 2)
  }
  return place(
    merge([
      cap(inset(outline, p.edge), y),
      loft(outline, roundedEdge(y * 2, p.edge, Math.min(p.edge, 0.01), 8)),
      fill(inset(outline, Math.min(p.edge, 0.01)), -y, -1),
    ]),
    0,
    0,
    0,
    -Math.PI / 2,
  )
}

/** A thick wall that follows its opening around the top, as if cast in one pour. */
function archGeometry({ half: [x, y, z], opening = x * 0.6, edge }: Piece): THREE.BufferGeometry {
  const outline = archOutline(x, y * 2, opening)
  const face = inset(outline, edge)
  return merge([fill(face, z, 1), fill(face, -z, -1), loft(outline, roundedEdge(z * 2, edge))])
}

/**
 * The bodies of a set: their meshes, and the same shapes as distance
 * functions for soft occlusion where they meet.
 */
export class Solids {
  readonly group = new THREE.Group()
  readonly uniforms = {
    uToSet: { value: new THREE.Matrix4() },
    uPieceCenter: { value: vectors() },
    uPieceHalf: { value: vectors() },
    uPieceTurn: { value: Array.from({ length: MAX_PIECES }, () => new THREE.Vector2(1, 0)) },
    uPieces: { value: 0 },
    uRoom: { value: new THREE.Vector2(-1e3, 0.5) },
  }

  /**
   * Replaces all bodies. `floor` is the ground below them, `reach` the size of the largest crevice.
   * `riven` breaks their edges instead of working them.
   */
  build(pieces: Piece[], material: THREE.Material, floor: number, reach: number, riven = false) {
    this.clear()
    this.outline(pieces, floor, reach)
    pieces.forEach((p, i) => {
      const g = pieceGeometry(p, riven ? i * 7.3 + 1.7 : 0)
      const shift = new THREE.Vector3(i * 5.31, i * 2.17, i * 3.73)
      const surface = (g.getAttribute('position') as THREE.BufferAttribute).clone()
      for (let v = 0; v < surface.count; v++)
        surface.setXYZ(v, surface.getX(v) + shift.x, surface.getY(v) + shift.y, surface.getZ(v) + shift.z)
      g.setAttribute('surface', surface)
      const mesh = new THREE.Mesh(g, p.material ?? material)
      mesh.position.set(...p.center)
      mesh.rotation.y = p.turn ?? 0
      mesh.castShadow = true
      this.group.add(mesh)
    })
  }

  /** Only darkens the surroundings, for bodies whose mesh is drawn elsewhere. */
  outline(pieces: Piece[], floor: number, reach: number) {
    const u = this.uniforms
    u.uPieces.value = pieces.length
    u.uRoom.value.set(floor, reach)
    pieces.forEach((p, i) => {
      u.uPieceCenter.value[i].set(...p.center, KIND[p.kind])
      u.uPieceHalf.value[i].set(...p.half, p.opening ?? 0)
      u.uPieceTurn.value[i].set(Math.cos(p.turn ?? 0), Math.sin(p.turn ?? 0))
    })
  }

  /** Call when the set moved. */
  sync() {
    this.group.updateWorldMatrix(true, true)
    this.uniforms.uToSet.value.copy(this.group.matrixWorld).invert()
  }

  private clear() {
    for (const m of this.group.children) (m as THREE.Mesh).geometry.dispose()
    this.group.clear()
  }

  dispose() {
    this.clear()
  }
}

const vectors = () => Array.from({ length: MAX_PIECES }, () => new THREE.Vector4())
