import * as THREE from 'three'
import { fill, roundedRect } from '../../kit/geometry'
import { Parts } from '../parts'
import type { StrapSpec } from '../specs'
import { type Loop, ROOT } from '../strap'
import type { BandDesign, BandSlot } from './index'
import { TRIM } from '../textures'
import { slab } from './slab'

const CLOTH = 1.55
/** Centre of the bar the cloth folds around, measured from the case. */
const BAR = 3.5
const BAR_HALF = { s: 1.15, z: 1.2 }

const { smoothstep } = THREE.MathUtils

/** Half width of the cloth. Narrower on a case with a short lug. */
const clothWidth = (strap: StrapSpec) => Math.min(12.9, strap.lug.halfW - 3.3)

/** A path through the thickness of the strap, for layers that fold back on themselves. */
class Fold {
  readonly length: number
  private curve: THREE.CatmullRomCurve3
  private p = new THREE.Vector3()
  private t = new THREE.Vector3()

  constructor(points: [s: number, z: number][]) {
    this.curve = new THREE.CatmullRomCurve3(points.map(([s, z]) => new THREE.Vector3(0, s, z)), false, 'centripetal')
    this.curve.arcLengthDivisions = 600
    this.length = this.curve.getLength()
  }

  /** Moves geometry modelled along a straight strap onto the path. */
  apply(g: THREE.BufferGeometry): THREE.BufferGeometry {
    const position = g.getAttribute('position')
    const normal = g.getAttribute('normal')
    const { p, t } = this
    for (let i = 0; i < position.count; i++) {
      const s = position.getY(i)
      const h = position.getZ(i)
      const k = THREE.MathUtils.clamp(s / this.length, 0, 0.99999)
      this.curve.getPointAt(k, p)
      this.curve.getTangentAt(k, t)
      const over = s - k * this.length
      position.setXYZ(i, position.getX(i), p.y + t.y * over - t.z * h, p.z + t.z * over + t.y * h)
      const ny = normal.getY(i)
      const nz = normal.getZ(i)
      normal.setXYZ(i, normal.getX(i), t.y * ny - t.z * nz, t.z * ny + t.y * nz)
    }
    return g
  }
}

/** Metal end piece that slides into the case, with the bar the cloth is looped around. */
function lug(parts: Parts<BandSlot>, strap: StrapSpec) {
  const w = strap.lug.halfW
  const inner = clothWidth(strap)
  const tip = BAR + BAR_HALF.s
  const { body, edge } = slab({
    from: -ROOT,
    to: tip,
    halfW: (s) => w + (inner + 2.4 - w) * smoothstep(s, -5.5, tip + 1),
    tip: 2,
    tipReach: 2,
    thickness: (s) => strap.lug.thickness + (BAR_HALF.z * 2 - strap.lug.thickness) * smoothstep(s, -2, tip),
    edge: { reach: 1.5, p: 2 },
    step: 1,
    holes: [{ x: 0, s: BAR - BAR_HALF.s - 0.85, a: inner + 0.2, b: 0.85, r: 0.6, lip: 0.15, margin: 0.2 }],
    underside: 0.8,
  })
  // A dark strip stops daylight from showing between the cloth and the slot.
  const gasket = roundedRect(inner * 2 + 0.3, 0.7, 0.1, 0, 2)
  for (const facing of [1, -1] as const) {
    parts.add('hardware', fill(gasket, 0, facing).translate(0, BAR - BAR_HALF.s - 1.75, 0), 0.02)
  }
  parts.add('hardware', body).add('hardware', edge)
}

/** Cloth half that starts folded around the bar. `lift` is where the outer layer settles. */
function sleeve(parts: Parts<BandSlot>, halfW: number, reach: number, stub: number, lift: number, tip: number): Fold {
  const r = BAR_HALF.z + CLOTH / 2 + 0.05
  const back = BAR - BAR_HALF.s - CLOTH / 2 - 0.05
  const fold = new Fold([
    [stub, -CLOTH],
    [BAR + 8, -CLOTH],
    [BAR + 4, -CLOTH - 0.1],
    [BAR + 0.6, -r],
    [back + 0.65, -r * 0.8],
    [back, 0],
    [back + 0.65, r * 0.8],
    [BAR + 0.6, r],
    [BAR + 4, lift + (r - lift) * 0.55],
    [BAR + 9, lift + 0.04],
    [BAR + 14, lift],
    [reach * 0.6, lift],
    [reach, lift],
  ])
  const turn = stub - BAR + 1
  const rows: number[] = []
  for (let s = turn - 6; s < turn + 14; s += 0.4) rows.push(s)
  const { body, edge, trim } = slab({
    from: 0,
    to: fold.length,
    halfW: () => halfW,
    tip,
    tipReach: tip,
    thickness: () => CLOTH,
    edge: { reach: 0.62, p: 2 },
    step: 1.4,
    rows,
    trim: TRIM,
    underside: 0.85,
  })
  parts.add('strap', fold.apply(body.geometry())).add('trim', fold.apply(edge)).add('trim', fold.apply(trim.geometry()))

  // Two rows of stitches hold the fold together.
  for (const s of [stub - 1.6, stub - 2.9]) {
    const count = Math.floor((halfW - 1.4) / 1.02)
    for (let k = -count; k <= count; k++) {
      const stitch = new THREE.CapsuleGeometry(0.17, 0.62, 1, 5).rotateZ(Math.PI / 2).scale(1, 1, 0.8)
      stitch.translate(k * 1.02, s, lift + CLOTH / 2 + 0.03)
      parts.add('tab', stitch, 1.3)
    }
  }
  return fold
}

/**
 * Woven loop. One long layer runs from the upper lug around the wrist to the
 * lower one; the lower half folds over its bar and closes on the outside with
 * a pull tab.
 */
export function trailBand(strap: StrapSpec, loop: Loop): BandDesign {
  const top = new Parts<BandSlot>()
  lug(top, strap)
  const width = clothWidth(strap)
  const joint = 14
  const long = loop.length - joint
  sleeve(top, width, long, 21, 0, 2.4)

  const bottom = new Parts<BandSlot>()
  lug(bottom, strap)
  const end = 66
  sleeve(bottom, width, end, joint, CLOTH, 4.5)
  const tab = slab({
    from: end - 5,
    to: end + 9,
    halfW: () => 6.4,
    tip: 1.8,
    tipReach: 1.8,
    thickness: () => 1,
    edge: { reach: 0.42, p: 2 },
    step: 1,
  })
  bottom.add('tab', tab.body.geometry().translate(0, 0, CLOTH)).add('tab', tab.edge.translate(0, 0, CLOTH))

  return {
    top: { parts: top, length: long + 1, rise: (s) => -CLOTH * smoothstep(s, long - 14, long - 3) },
    bottom: { parts: bottom, length: end + 10, rise: () => 0 },
  }
}
