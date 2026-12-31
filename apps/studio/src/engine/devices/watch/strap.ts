import * as THREE from 'three'
import type { StrapSpec } from './specs'

/**
 * Straps are modelled flat and bent along a curve in the plane of the wrist.
 *
 * Flat space: x across, y along the strap from the case (y = 0) to its tip,
 * z through its thickness with the outside at +z. A curve is a table of
 * directions, so its length never changes. Two curves, open and worn, are
 * blended by direction, which rolls the strap up like the real thing.
 */

const RAD = Math.PI / 180

/** Distance between curve samples. */
const STEP = 0.5
/** Part of the strap that sits inside the case and never bends. */
export const ROOT = 8

/** Directions along a strap in radians: 0 points up along the case, 90 degrees towards the wrist. */
export type Course = Float64Array

/** The closed loop as a dense polyline from the top lug to the bottom one. */
export class Loop {
  readonly length: number
  private y: number[] = []
  private z: number[] = []
  private s: number[] = [0]

  /** `origin` is where the strap leaves the top of the case. */
  constructor(origin: { y: number; z: number }, spec: StrapSpec) {
    const { height, crest, back } = spec.loop
    const a = spec.angle * RAD
    // Bezier spans through the lugs, both crests and the back. The lower crest
    // is flatter, because that is where the watch rests on the table.
    const knots = [
      { y: origin.y, z: origin.z, a, h: 9 },
      { y: height, z: origin.z - crest, a: 90 * RAD, h: 11.5, out: 12 },
      { y: 0, z: origin.z - back, a: 180 * RAD, h: 17 },
      { y: -height, z: origin.z - crest, a: 270 * RAD, h: 14, out: 14.5 },
      { y: -origin.y, z: origin.z, a: 360 * RAD - a, h: 7 },
    ]
    for (let k = 0; k < knots.length - 1; k++) {
      const p = knots[k]
      const q = knots[k + 1]
      const out = p.out ?? p.h
      const c1 = [p.y + Math.cos(p.a) * out, p.z - Math.sin(p.a) * out]
      const c2 = [q.y - Math.cos(q.a) * q.h, q.z + Math.sin(q.a) * q.h]
      for (let i = k === 0 ? 0 : 1; i <= 160; i++) {
        const t = i / 160
        const m = 1 - t
        const w = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t]
        this.y.push(w[0] * p.y + w[1] * c1[0] + w[2] * c2[0] + w[3] * q.y)
        this.z.push(w[0] * p.z + w[1] * c1[1] + w[2] * c2[1] + w[3] * q.z)
      }
    }
    for (let i = 1; i < this.y.length; i++) {
      this.s.push(this.s[i - 1] + Math.hypot(this.y[i] - this.y[i - 1], this.z[i] - this.z[i - 1]))
    }
    this.length = this.s[this.s.length - 1]
  }

  private at(s: number) {
    const c = THREE.MathUtils.clamp(s, 0, this.length)
    let lo = 0
    let hi = this.s.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.s[mid] <= c) lo = mid
      else hi = mid
    }
    const h = this.s[hi] - this.s[lo]
    const t = (c - this.s[lo]) / h
    const dy = (this.y[hi] - this.y[lo]) / h
    const dz = (this.z[hi] - this.z[lo]) / h
    // Past the lugs the curve runs on straight.
    const over = s - c
    return {
      y: this.y[lo] + dy * t * h + dy * over,
      z: this.z[lo] + dz * t * h + dz * over,
      ny: -dz,
      nz: dy,
    }
  }

  /**
   * Course of a strap that follows the loop from either lug, `rise(s)` outside
   * of it. Crossing layers dodge each other this way.
   */
  course(from: 'top' | 'bottom', length: number, rise: (s: number) => number): Course {
    const flip = from === 'top' ? 1 : -1
    const spot = (s: number) => {
      const p = this.at(from === 'top' ? s : this.length - s)
      const d = rise(s)
      return { y: flip * (p.y + p.ny * d), z: p.z + p.nz * d }
    }
    const out = new Float64Array(Math.ceil(length / STEP) + 1)
    let s = 0
    let p = spot(0)
    for (let i = 0; i < out.length; i++) {
      // Advance along the loop until one step of strap is used up.
      let ds = STEP
      let q = spot(s + ds)
      for (let k = 0; k < 4; k++) {
        ds *= STEP / Math.hypot(q.y - p.y, q.z - p.z)
        q = spot(s + ds)
      }
      out[i] = Math.atan2(p.z - q.z, q.y - p.y)
      if (i > 0) out[i] += Math.round((out[i - 1] - out[i]) / (2 * Math.PI)) * 2 * Math.PI
      s += ds
      p = q
    }
    return out
  }
}

/** Course of an open strap: over the edge of the case, then draped flat with a slight curl at the tip. */
export function openCourse(length: number, angle: number): Course {
  const out = new Float64Array(Math.ceil(length / STEP) + 1)
  const ease = (a: number, b: number, s: number) => THREE.MathUtils.smoothstep(s, a, b)
  for (let i = 0; i < out.length; i++) {
    const s = i * STEP
    const fall = angle + 7 * ease(0, 7, s) - (angle + 4) * ease(5, 34, s)
    out[i] = (fall - 8 * ease(length * 0.55, length, s) + 2.5 * Math.sin(s / 13)) * RAD
  }
  return out
}

interface Bent {
  mesh: THREE.Mesh
  flat: Float32Array
  normals: Float32Array
}

/** One half of a band. Holds the flat geometry and writes the bent one into the meshes. */
export class Strap {
  readonly group = new THREE.Group()
  private parts: Bent[] = []
  /** Per curve sample: y, z, cosine, sine. */
  private frames: Float64Array

  constructor(
    side: 'top' | 'bottom',
    private origin: { y: number; z: number },
    private open: Course,
    private worn: Course,
  ) {
    this.frames = new Float64Array(open.length * 4)
    // The lower half is the upper one turned around, so both share all their code.
    if (side === 'bottom') this.group.rotation.z = Math.PI
  }

  add(mesh: THREE.Mesh) {
    const g = mesh.geometry
    const flat = (g.getAttribute('position').array as Float32Array).slice()
    const normals = (g.getAttribute('normal').array as Float32Array).slice()
    ;(g.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage)
    ;(g.getAttribute('normal') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage)
    g.boundingSphere = new THREE.Sphere()
    this.parts.push({ mesh, flat, normals })
    this.group.add(mesh)
  }

  /** 0 is open, 1 is worn. One pass over the vertices, no allocation. */
  bend(k: number) {
    const { frames, open, worn } = this
    const last = open.length - 1
    let y = this.origin.y
    let z = this.origin.z
    let before = open[0] + (worn[0] - open[0]) * k
    let reach = 0
    for (let i = 0; i <= last; i++) {
      const a = open[i] + (worn[i] - open[i]) * k
      const mid = (a + before) / 2
      frames[i * 4] = y
      frames[i * 4 + 1] = z
      frames[i * 4 + 2] = Math.cos(mid)
      frames[i * 4 + 3] = Math.sin(mid)
      reach = Math.max(reach, Math.hypot(y, z))
      y += Math.cos(a) * STEP
      z -= Math.sin(a) * STEP
      before = a
    }
    for (const { mesh, flat, normals } of this.parts) {
      const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
      const normal = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute
      const p = position.array as Float32Array
      const n = normal.array as Float32Array
      for (let i = 0; i < flat.length; i += 3) {
        const s = flat[i + 1] / STEP
        // Straight beyond both ends of the table.
        const j = s <= 0 ? 0 : s >= last ? last - 1 : s | 0
        const t = s - j
        const u = t < 0 ? 0 : t > 1 ? 1 : t
        const a = j * 4
        const b = a + 4
        const c = frames[a + 2] + (frames[b + 2] - frames[a + 2]) * u
        const d = frames[a + 3] + (frames[b + 3] - frames[a + 3]) * u
        const over = (t - u) * STEP
        const h = flat[i + 2]
        p[i] = flat[i]
        p[i + 1] = frames[a] + (frames[b] - frames[a]) * u + c * over + d * h
        p[i + 2] = frames[a + 1] + (frames[b + 1] - frames[a + 1]) * u - d * over + c * h
        const ny = normals[i + 1]
        const nz = normals[i + 2]
        n[i] = normals[i]
        n[i + 1] = c * ny + d * nz
        n[i + 2] = c * nz - d * ny
      }
      position.needsUpdate = true
      normal.needsUpdate = true
      mesh.geometry.boundingSphere!.radius = reach + 30
    }
  }
}
