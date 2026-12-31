import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { plate, roundedRect } from '../../devices/kit/geometry'
import { GRAIN } from './materials'
import { v3 } from './plan'

export interface Paint {
  color: string
  rough: number
  metal?: number
  grain?: keyof typeof GRAIN
}

export const PAINT = {
  /** Powder coat on stands and lamp heads. */
  black: { color: '#1b1c1e', rough: 0.34 },
  rubber: { color: '#101011', rough: 0.7 },
  steel: { color: '#b9bcc0', rough: 0.16, metal: 1 },
  satin: { color: '#8f9296', rough: 0.3, metal: 1 },
  cloth: { color: '#17181b', rough: 0.8, grain: 'cloth' },
  canvas: { color: '#27375c', rough: 0.85, grain: 'cloth' },
  birch: { color: '#c9a273', rough: 0.42, grain: 'wood' },
  card: { color: '#a98a62', rough: 0.8 },
} satisfies Record<string, Paint>

type Point = THREE.Vector3
const UP = v3(0, 1, 0)

/** Collects painted parts and turns them into one geometry. */
export class Parts {
  private parts: THREE.BufferGeometry[] = []
  /** Of the box that each of them fits in, turned the way it is: x, y, z of eight. */
  private corners: number[] = []
  private color = new THREE.Color()

  add(g: THREE.BufferGeometry, { color, rough, metal = 0, grain = 'plain' }: Paint, m?: THREE.Matrix4) {
    const n = g.getAttribute('position').count
    const paint = new Float32Array(n * 4)
    const finish = new Float32Array(n * 2)
    this.color.set(color)
    for (let i = 0; i < n; i++) {
      paint.set([this.color.r, this.color.g, this.color.b, rough], i * 4)
      finish.set([metal, GRAIN[grain]], i * 2)
    }
    g.setAttribute('paint', new THREE.BufferAttribute(paint, 4))
    g.setAttribute('finish', new THREE.BufferAttribute(finish, 2))
    this.addPainted(g, m)
  }

  /** Parts that were built and painted elsewhere. */
  addPainted(g: THREE.BufferGeometry, m?: THREE.Matrix4) {
    this.corners.push(...cornersOf(g).flatMap((c) => (m ? c.applyMatrix4(m) : c).toArray()))
    this.parts.push(m ? g.applyMatrix4(m) : g)
  }

  /** A round bar between two points. */
  bar(a: Point, b: Point, r: number, paint: Paint, end = r, segments = 18) {
    const d = v3().subVectors(b, a)
    const turn = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize())
    const m = new THREE.Matrix4().compose(v3().addVectors(a, b).multiplyScalar(0.5), turn, v3(1, 1, 1))
    this.add(new THREE.CylinderGeometry(end, r, d.length(), segments), paint, m)
  }

  /** A turned part: [radius, height] pairs around an axis from `at` along `along`. */
  lathe(at: Point, along: Point, profile: [number, number][], paint: Paint, segments = 28) {
    const turn = new THREE.Quaternion().setFromUnitVectors(UP, along.clone().normalize())
    const points = profile.map(([r, h]) => new THREE.Vector2(r, h))
    this.add(new THREE.LatheGeometry(points, segments), paint, new THREE.Matrix4().compose(at, turn, v3(1, 1, 1)))
  }

  /** A box with worked edges. The grain follows its longest side. */
  box(at: Point, [w, h, d]: [number, number, number], paint: Paint, turn?: THREE.Euler, edge = 0.03) {
    // Plates are thickest along z, so the longest side goes there and the rest is a turn.
    const long = Math.max(w, h, d)
    const g =
      long === d
        ? plate(roundedRect(w, h, edge * 2, 0, 3), d, edge, edge, 2)
        : long === w
          ? plate(roundedRect(d, h, edge * 2, 0, 3), w, edge, edge, 2).rotateY(Math.PI / 2)
          : plate(roundedRect(w, d, edge * 2, 0, 3), h, edge, edge, 2).rotateX(-Math.PI / 2)
    if (paint.grain === 'wood') grainAlong(g, long === d ? 2 : long === w ? 0 : 1)
    const m = new THREE.Matrix4()
    if (turn) m.makeRotationFromEuler(turn)
    this.add(g, paint, m.setPosition(at))
  }

  /** A soft tube through points: cables, straps, bent legs. */
  tube(points: Point[], r: number, paint: Paint, steps = points.length * 8, segments = 8) {
    this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), steps, r, segments), paint)
  }

  /** Tells `cornersOf` where each part is. */
  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts)
    for (const p of this.parts) p.dispose()
    g.userData = { corners: this.corners }
    this.parts = []
    this.corners = []
    return g
  }
}

/** Corners of the boxes that the parts of a geometry fit in, eight for each. Neighbours differ in one bit. */
export function cornersOf(g: THREE.BufferGeometry): THREE.Vector3[] {
  const known = g.userData.corners as number[] | undefined
  if (known) return Array.from({ length: known.length / 3 }, (_, i) => v3().fromArray(known, i * 3))
  const { min, max } = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute)
  return Array.from({ length: 8 }, (_, i) => v3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z))
}

/** Points u along one axis and v around it, both in world units. */
function grainAlong(g: THREE.BufferGeometry, axis: 0 | 1 | 2) {
  const p = g.getAttribute('position')
  const uv = g.getAttribute('uv')
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
    const [along, a, b] = axis === 0 ? [x, y, z] : axis === 1 ? [y, x, z] : [z, x, y]
    uv.setXY(i, along, a + b)
  }
}
