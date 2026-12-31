import * as THREE from 'three'

/**
 * How a folding display bends.
 *
 * The panel cannot stretch, so its shape is described by arc length: a rigid
 * sheet on either side of a short free section. Inside that section the
 * tangent angle overshoots and comes back, which forms the teardrop loop real
 * folding phones use to keep the bend gentle while the halves close flat. The
 * halves are then placed so that they stay glued to the ends of the free
 * section, so there is never a gap between body and display.
 */

const STEPS = 96

export interface FoldLimits {
  /** Free display length on each side of the fold line. */
  free: number
  /** Distance of the display from the centre plane when closed. */
  gap: number
  /** Display height above the outside of the hinge, flat and closed. */
  flat: number
  /** How far the hinge edge of the halves sits behind the outside of the hinge when closed. */
  setback: number
}

export class FoldCurve {
  /** Half of the fold angle in radians: 0 flat, a quarter turn closed. */
  angle = 0
  private x = new Float64Array(STEPS + 1)
  private z = new Float64Array(STEPS + 1)
  private cos = new Float64Array(STEPS + 1)
  private sin = new Float64Array(STEPS + 1)
  private lowered: number

  constructor(readonly limits: FoldLimits) {
    // Closed, the loop reaches deeper than the hinge edge of the halves.
    this.integrate(Math.PI / 2, this.solve(Math.PI / 2))
    this.lowered = limits.setback + limits.free - this.z[STEPS]
    this.set(0)
  }

  /** Reach of the free section for a given centre curvature. */
  private span(angle: number, bend: number): number {
    let x = 0
    for (let i = 0; i < STEPS; i++) x += Math.cos(angle * share((i + 0.5) / STEPS, bend))
    return (x * this.limits.free) / STEPS
  }

  /** Centre curvature that leaves room for both halves at this angle. */
  private solve(angle: number): number {
    const { free, gap } = this.limits
    const want = free * Math.cos(angle) + gap * Math.sin(angle)
    let low = 1
    let high = 4
    for (let i = 0; i < 18; i++) {
      const mid = (low + high) / 2
      if (this.span(angle, mid) > want) low = mid
      else high = mid
    }
    return low
  }

  private integrate(angle: number, bend: number) {
    const step = this.limits.free / STEPS
    let x = 0
    let z = 0
    for (let i = 0; i <= STEPS; i++) {
      const a = angle * share(i / STEPS, bend)
      this.x[i] = x
      this.z[i] = z
      this.cos[i] = Math.cos(a)
      this.sin[i] = Math.sin(a)
      const mid = angle * share((i + 0.5) / STEPS, bend)
      x += Math.cos(mid) * step
      z += Math.sin(mid) * step
    }
  }

  set(angle: number) {
    this.angle = angle
    this.integrate(angle, this.solve(angle))
  }

  /** Height of the fold line above the outside of the hinge. */
  get height(): number {
    return this.limits.flat + (this.lowered - this.limits.flat) * (1 - Math.cos(this.angle))
  }

  /**
   * Origin of the half that opens towards +X: its hinge edge, with the display
   * `depth` above the middle of its thickness.
   */
  place(depth: number, out: THREE.Vector3): THREE.Vector3 {
    const c = Math.cos(this.angle)
    const s = Math.sin(this.angle)
    const { free } = this.limits
    return out.set(this.x[STEPS] - free * c + depth * s, 0, this.height + this.z[STEPS] - free * s - depth * c)
  }

  /**
   * Bends rest geometry given as (across, along, height above the display).
   * Everything past the free section moves rigidly with its half.
   */
  bend(rest: Rest, position: Float32Array, normal: Float32Array, upright: boolean) {
    const { free } = this.limits
    const base = this.height
    for (let i = 0, k = 0; k < position.length; i++, k += 3) {
      const across = rest.position[k]
      const side = across < 0 ? -1 : 1
      const reach = side * across
      const h = rest.position[k + 2]
      let c: number
      let s: number
      let x: number
      let z: number
      if (reach >= free) {
        c = this.cos[STEPS]
        s = this.sin[STEPS]
        x = this.x[STEPS] + (reach - free) * c
        z = this.z[STEPS] + (reach - free) * s
      } else {
        const j = rest.step[i]
        const f = rest.fraction[i]
        c = this.cos[j] + (this.cos[j + 1] - this.cos[j]) * f
        s = this.sin[j] + (this.sin[j + 1] - this.sin[j]) * f
        x = this.x[j] + (this.x[j + 1] - this.x[j]) * f
        z = this.z[j] + (this.z[j + 1] - this.z[j]) * f
      }
      const px = side * (x - h * s)
      const pz = base + z + h * c
      const na = rest.normal[k] * side
      const nh = rest.normal[k + 2]
      const nx = side * (na * c - nh * s)
      const nz = na * s + nh * c
      const py = rest.position[k + 1]
      const ny = rest.normal[k + 1]
      // `upright` writes the frame of a screen whose up is across the fold.
      position[k] = upright ? py : px
      position[k + 1] = upright ? -px : py
      position[k + 2] = pz
      normal[k] = upright ? ny : nx
      normal[k + 1] = upright ? -nx : ny
      normal[k + 2] = nz
    }
  }
}

/** Share of the fold angle reached at `t` along the free section. Overshoots once `bend` passes 1.9. */
function share(t: number, bend: number): number {
  const t2 = t * t
  return t * (bend + t2 * (2.5 - 2 * bend + t2 * (bend - 1.5)))
}

interface Rest {
  position: Float32Array
  normal: Float32Array
  step: Uint8Array
  fraction: Float32Array
}

/** A mesh that follows the fold. Vertices are updated in place, so shadows, picking and bounds all agree. */
export class Bendable {
  private rest: Rest

  constructor(
    readonly geometry: THREE.BufferGeometry,
    private curve: FoldCurve,
    private upright = false,
  ) {
    const position = (geometry.getAttribute('position').array as Float32Array).slice()
    const normal = (geometry.getAttribute('normal').array as Float32Array).slice()
    const count = position.length / 3
    const step = new Uint8Array(count)
    const fraction = new Float32Array(count)
    let reach = 0
    for (let i = 0; i < count; i++) {
      const u = Math.min(1, Math.abs(position[i * 3]) / curve.limits.free) * STEPS
      step[i] = Math.min(STEPS - 1, Math.floor(u))
      fraction[i] = u - step[i]
      reach = Math.max(reach, Math.hypot(position[i * 3], position[i * 3 + 1]))
    }
    this.rest = { position, normal, step, fraction }
    // Wide enough for every pose, so it never has to be measured again.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), reach * 1.2)
    for (const name of ['position', 'normal'])
      (geometry.getAttribute(name) as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage)
  }

  update() {
    const position = this.geometry.getAttribute('position') as THREE.BufferAttribute
    const normal = this.geometry.getAttribute('normal') as THREE.BufferAttribute
    this.curve.bend(this.rest, position.array as Float32Array, normal.array as Float32Array, this.upright)
    position.needsUpdate = true
    normal.needsUpdate = true
    // Picking rejects rays by this box, so it has to follow the bend.
    this.geometry.computeBoundingBox()
  }
}
