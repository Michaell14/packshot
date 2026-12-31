import * as THREE from 'three'
import {
  type Outline,
  type ProfilePoint,
  arc,
  circle,
  facet,
  fill,
  inset,
  loft,
  polygon,
  roundedRect,
  translate,
} from '../kit/geometry'
import type { Surface } from '../kit/surface'
import type { CaseSlot } from './case'
import type { Parts } from './parts'
import type { CaseShape } from './shape'
import type { GuardSpec, WatchSpec } from './specs'

/** Rounding of the edge around the plateau. */
const EDGE = 0.2
/** How far its walls reach down into the case. */
const ROOT = 2.75
const LIP = 0.13

/** Whether something at this height on the right side sits on the guard. */
export const onGuard = (guard: GuardSpec | undefined, side: 'left' | 'right', y: number): guard is GuardSpec =>
  !!guard && side === 'right' && Math.abs(y) < guard.half

/** The flat top of the guard, addressed by height and depth. */
export const guardFace =
  (guard: GuardSpec, shape: CaseShape): Surface =>
  (u, v, p, n) => {
    p.set(guard.face, u, shape.z(v))
    n.set(1, 0, 0)
  }

const TIGHT = 0.03

/** Points along an arc, with one more right next to each end so that its corners stay sharp. */
function sweep(x: number, y: number, r: number, from: number, to: number, steps: number): THREE.Vector2[] {
  const at = (a: number) => new THREE.Vector2(x + Math.cos(a) * r, y + Math.sin(a) * r)
  const nudge = (Math.sign(to - from) * TIGHT) / r
  const inner = Array.from({ length: steps - 1 }, (_, i) => at(from + ((to - from) * (i + 1)) / steps))
  return [at(from), at(from + nudge), ...inner, at(to - nudge), at(to)]
}

/** The two pieces the scoop leaves of the plateau. Across is x, up the case is y. */
function pieces(g: GuardSpec): Outline[] {
  const { crown, halfWidth: w } = g
  const bend = g.half - w
  const cut = Math.sqrt(g.scoop ** 2 - w ** 2)
  const tip = Math.atan2(cut, w)
  const side = (x: number, from: number, to: number) => {
    const step = Math.sign(to - from) * TIGHT
    return [new THREE.Vector2(x, from + step), new THREE.Vector2(x, to - step)]
  }
  const upper = [
    ...side(w, crown + cut, bend),
    ...sweep(0, bend, w, 0, Math.PI, 28),
    ...side(-w, bend, crown + cut),
    ...sweep(0, crown, g.scoop, Math.PI - tip, tip, 20),
  ]
  const lower = [
    ...side(-w, crown - cut, -bend),
    ...sweep(0, -bend, w, Math.PI, Math.PI * 2, 28),
    ...side(w, -bend, crown - cut),
    ...sweep(0, crown, g.scoop, -tip, tip - Math.PI, 20),
  ]
  return [upper, lower].map(polygon)
}

/** Rounded lip and wall of a hole, from its floor up to the surface at z = 0. */
const bore = (depth: number): ProfilePoint[] => [
  ...facet(0, -LIP, 0, -depth)
    .reverse()
    .map((p) => ({ ...p, nx: -1 })),
  ...arc(-LIP, -LIP, LIP, 180, 90, 4),
]

/** Plateau around the crown and the side button, with a crisp edge the swelling case runs into. */
export function buildGuard(parts: Parts<CaseSlot>, spec: WatchSpec, shape: CaseShape, guard: GuardSpec) {
  const place = new THREE.Matrix4()
    .makeTranslation(guard.face, 0, shape.z(guard.z))
    .multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2))
  const add = (g: THREE.BufferGeometry, light?: (x: number, y: number, z: number) => number) =>
    parts.add('metal', g.applyMatrix4(place), light)

  const buttons = spec.buttons
    .filter((b) => onGuard(guard, b.side, b.u))
    .map((b) => {
      const [w, h] = [2 * (b.b + b.gap), 2 * (b.a + b.gap)]
      return { hole: translate(roundedRect(w, h, w / 2, 0, 12), b.v - guard.z, b.u), depth: 1.1 }
    })
  const ports = spec.ports
    .filter((p) => onGuard(guard, p.side, p.y))
    .map((p) => ({ hole: translate(circle(p.a, 20), p.z - guard.z, p.y), depth: p.depth }))
  const holes = [...buttons, ...ports]

  const [upper, lower] = pieces(guard)
  const wall = [...arc(EDGE, -EDGE, EDGE, 90, 0, 4), { inset: 0, z: -ROOT, nx: 1, nz: 0 }]
  for (const [outline, cuts] of [
    [upper, []],
    [lower, holes.map((h) => inset(h.hole, -LIP))],
  ] as const) {
    add(loft(outline, wall))
    add(fill(inset(outline, EDGE), 0, 1, [...cuts]))
  }
  for (const { hole, depth } of holes) {
    const top = guard.face - LIP * 1.5
    add(loft(hole, bore(depth)), (x) => (x > top ? 1 : 0.05 + 0.4 * Math.max(0, 1 - (top - x) / depth) ** 2))
    add(fill(hole, -depth), () => 0.04)
  }
}
