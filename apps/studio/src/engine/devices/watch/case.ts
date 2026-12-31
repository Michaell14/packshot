import * as THREE from 'three'
import { type Outline, type ProfilePoint, loft } from '../kit/geometry'
import { type Opening, type Outlined, Sheet, boss, gridLines, skin, steps } from '../kit/surface'
import { buildBack } from './back'
import { crystalBorder, frontEdge } from './front'
import { buildGuard, guardFace, onGuard } from './guard'
import { Parts, darkInset, smooth } from './parts'
import type { CaseShape } from './shape'
import type { ButtonSpec, WatchSpec } from './specs'

export type CaseSlot = 'metal' | 'polymer' | 'crystal' | 'ceramic' | 'sensor' | 'electrode' | 'accent'

/** Opening through which a strap enters the case, leaning with it. */
function strapSlot(shape: CaseShape, spec: WatchSpec, side: 'top' | 'bottom'): Opening {
  const { strap } = spec
  const { rail } = shape
  const lean = THREE.MathUtils.degToRad(strap.angle)
  const u = rail.find(side, 0)
  const sign = side === 'top' ? 1 : -1
  const edge = rail.find(side, -sign * (strap.lug.halfW + 0.1))
  const top = shape.spec.halfH - shape.insetAt(strap.z)
  return {
    u,
    v: strap.z,
    a: edge - u,
    b: (strap.lug.thickness / 2 + 0.09) / Math.cos(lean),
    margin: 0.35,
    lip: 0.12,
    depth: 8,
    floor: false,
    detail: 7,
    axis: new THREE.Vector3(0, sign * Math.cos(lean), -Math.sin(lean)),
    skew: (du, dv) => {
      const at = rail.sample(u + du)
      let shift = 0
      for (let i = 0; i < 3; i++) {
        const y = Math.abs(at.y - at.ny * shape.insetAt(strap.z + dv + shift))
        shift = (y - top) * Math.tan(lean)
      }
      return shift
    },
  }
}

/** Convex top from the middle to the edge, a skirt into the well, and an optional groove. */
function buttonProfile(b: ButtonSpec): (ProfilePoint & { light: number })[] {
  const top: [number, number][] = []
  const drop = Math.min(b.bevel * 0.7, 0.4)
  if (b.groove) {
    const wall = b.b - b.groove.b
    top.push([b.b, b.proud - 0.24], [wall + 0.3, b.proud - 0.24], [wall + 0.16, b.proud - 0.21])
    top.push([wall, b.proud - 0.12], [wall - 0.14, b.proud - 0.025])
  } else top.push([b.b, b.proud], [b.b * 0.7, b.proud])
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * (Math.PI / 2)
    top.push([b.bevel * (1 - Math.sin(a) ** 0.85), b.proud - drop * (1 - Math.cos(a) ** 0.85)])
  }
  top.push([0, b.proud - drop - 0.2], [0, -0.9])
  return smooth(top).map((k) => ({ ...k, light: k.z < -0.3 ? 0.2 : 1 }))
}

const sorted = (v: number[]) => v.sort((a, b) => a - b)

export function buildCase(spec: WatchSpec, shape: CaseShape): { parts: Parts<CaseSlot>; outline: Outline } {
  const parts = new Parts<CaseSlot>()
  const { rail, side } = shape
  const { back, crown } = spec
  const c = spec.case
  const { guard, antenna } = c
  const end = shape.backAt(back.crystal ?? c.back.reach * 0.42)
  const edge = frontEdge(shape)

  const openings: Opening[] = [
    strapSlot(shape, spec, 'top'),
    strapSlot(shape, spec, 'bottom'),
  ]
  const hub = { u: rail.find('right', crown.y), v: crown.z }
  if (crown.seat) {
    const axis = new THREE.Vector3(1, 0, 0)
    openings.push({ ...hub, ...crown.seat, margin: 0.2, lip: 0.14, axis, light: 0.08, detail: 9 })
  }
  /** Shade under a crown that hovers over the case. */
  const shade = (u: number, v: number) => {
    if (crown.seat) return 1
    const away = Math.hypot(u - hub.u, v - hub.v) - crown.r
    return 0.06 + 0.94 * THREE.MathUtils.smoothstep(away, -0.5, 1)
  }
  for (const b of spec.buttons) {
    if (onGuard(guard, b.side, b.u)) continue
    const at = { u: rail.find(b.side, b.u), v: b.v, a: b.a + b.gap, b: b.b + b.gap }
    openings.push({ ...at, margin: 0.35, lip: 0.13, depth: 1, light: 0.04, detail: 7 })
  }
  for (const p of spec.ports) {
    if (onGuard(guard, p.side, p.y)) continue
    const { a, b, margin, depth } = p
    openings.push({ u: rail.find(p.side, p.y), v: p.z, a, b, margin, depth, lip: 0.07, detail: 4 })
  }

  const caps = { metal: new Sheet(), accent: new Sheet(), polymer: new Sheet(), electrode: new Sheet() }
  /** Fills an opening with a flush part, leaving a hairline around it. A flange underneath closes the view inside. */
  const inlay = (sheet: Sheet, on: Outlined, margin: Opening['margin'], gap = 0.03) => {
    openings.push({ ...on, a: on.a + gap, b: on.b + gap, margin, lip: 0.04, depth: 0.1, floor: false, detail: 8 })
    const r = on.r ?? on.b
    const top = smooth([[r, 0], [r * 0.5, 0], [0.05, 0], [0.015, -0.01], [0, -0.03], [0, -0.09]])
    const flange = [0, -0.2].map((inset) => ({ inset, z: -0.09, nx: 0, nz: 1, light: 0.05 }))
    boss(sheet, side, on, [...top, ...flange], 32)
  }
  if (antenna) {
    const [from, to] = [rail.find('right', antenna.gap), rail.find('right', -antenna.gap)]
    const b = (antenna.to - antenna.from) / 2
    inlay(caps.polymer, { u: (from + to) / 2, v: antenna.from + b, a: (to - from) / 2, b }, [0.3, 0.12])
  }
  for (const lid of spec.covers ?? []) inlay(caps.metal, { ...lid, u: rail.find(lid.side, lid.u) }, 0.3, 0.05)
  if (spec.strip) {
    const { slot, ...on } = { ...spec.strip, u: rail.find(spec.strip.side, spec.strip.u) }
    inlay(caps.polymer, on, 0.3)
    boss(caps.polymer, side, { ...on, ...slot, r: slot.b }, darkInset(slot.b), 32)
  }

  const around = [rail.bends(0.75, 2.4)]
  const down = [steps(edge.from, end, 0.42)]
  if (guard) {
    // The case swells towards the guard within a millimetre or two, so it needs a finer grid there.
    const { z, half, halfWidth, skirt } = guard
    around.push(
      steps(half - halfWidth, half + skirt.end, 0.36).flatMap((y) => [rail.find('right', -y), rail.find('right', y)]),
      steps(guard.crown - guard.scoop - 1.5, half - halfWidth, 0.5).map((y) => rail.find('right', y)),
    )
    down.push(steps(0, skirt.side, 0.27).flatMap((d) => [z - halfWidth - d, z + halfWidth + d]).filter((v) => v < end))
  }
  const us = gridLines(sorted(around.flat()), openings, 'u')
  const vs = gridLines(sorted(down.flat()), openings, 'v')
  parts.add('metal', skin(side, us, vs, openings, { light: shade }))
  if (guard) buildGuard(parts, spec, shape, guard)

  const outline = rail.outline(us.slice(0, -1))
  parts.add('metal', loft(outline, edge.profile), edge.light)
  const border = crystalBorder(shape)
  // Same outline as the metal, or the hairline between them would break up into dashes.
  parts.add('crystal', loft(outline, border.glass)).add('metal', loft(outline, border.gap), 0.02)
  buildBack(parts, spec, shape, outline, end)

  for (const b of spec.buttons) {
    const raised = onGuard(guard, b.side, b.u)
    const on: Outlined = { u: raised ? b.u : rail.find(b.side, b.u), v: b.v, a: b.a, b: b.b }
    boss(caps[b.accent ? 'accent' : 'metal'], raised ? guardFace(guard, shape) : side, on, buttonProfile(b), 48)
  }
  if (spec.dots) {
    const { r, at } = spec.dots
    const hole = darkInset(r)
    for (const [y, z] of at) boss(caps.metal, side, { u: rail.find(spec.dots.side, y), v: z, a: r, b: r }, hole, 16)
  }
  for (const pad of spec.contacts ?? []) {
    const on = { ...pad, u: rail.find(pad.side, pad.u) }
    boss(caps.electrode, side, on, smooth([[on.b, 0.03], [0.12, 0.03], [0.04, 0.02], [0, 0.005]]), 32)
  }
  for (const slot of ['metal', 'accent', 'polymer', 'electrode'] as const) parts.add(slot, caps[slot])
  return { parts, outline }
}
