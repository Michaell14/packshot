import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import type { Paint } from '../kit/assembly'
import {
  type Outline,
  arc,
  circle,
  facet,
  fill,
  flip,
  inset,
  loft,
  merge,
  place,
  plate,
  translate,
  turned,
} from '../kit/geometry'
import { bend, filleted, flare, softEdge, softRect, stadium } from '../kit/housing'
import { mirrored } from '../kit/profile'
import { type Hole, piercedWall, wallFrame } from '../kit/walls'
import type { ArmStand, DisplayFinish, DisplaySpec, Foot, PostStand, TiltStand } from './specs'

type Add = (parts: THREE.BufferGeometry[], paint: Paint<DisplayFinish>, moving?: boolean) => void

/** Stand parts that stay on the desk, plus the mount that tilts with the panel. */
export function buildStand(add: Add, kit: MaterialKit, spec: DisplaySpec, metal: Paint<DisplayFinish>) {
  const { stand } = spec
  if (stand.kind === 'tilt') tiltStand(add, kit, spec, stand, metal)
  else if (stand.kind === 'arm') armStand(add, kit, spec, stand, metal)
  else postStand(add, kit, spec, stand, metal)
}

const EDGE = 0.45

/**
 * Side silhouettes are drawn with x towards the back and y up, then extruded
 * across the width of the stand.
 */
export const upright = (g: THREE.BufferGeometry) => g.rotateY(Math.PI / 2)

/** Extruded silhouette with softened edges. Openings go through its walls, holes through its ends. */
export function extrude(o: Outline, width: number, openings: Hole[] = [], ends: Outline[] = [], edge = EDGE) {
  const z = width / 2
  return merge([
    fill(inset(o, edge), z, 1, ends),
    loft(o, softEdge(edge * 0.8, edge, z, 1, 5)),
    piercedWall(o, z - edge, edge - z, openings),
    loft(o, softEdge(edge * 0.8, edge, -z, -1, 5)),
    fill(inset(o, edge), -z, -1, ends),
  ])
}

/** Width of the rolled lip around a cable passage. */
const LIP = 2.4

/** Passage with rolled lips from z = 0 to -depth. `o` is the opening including its lips. */
function tunnel(o: Outline, depth: number) {
  const entry = softEdge(LIP * 0.8, LIP, 0, 1, 8).map((p) => ({ ...p, inset: LIP - p.inset, nz: -p.nz }))
  const exit = entry.map((p) => ({ ...p, z: -depth - p.z, nz: -p.nz })).reverse()
  return flip(loft(o, [...entry, ...exit]))
}

function foot(add: Add, kit: MaterialKit, f: Foot, width: number, metal: Paint<DisplayFinish>) {
  const length = f.back - f.front
  const middle = -(f.back + f.front) / 2
  const flat = (o: Outline, thickness: number, y: number, r: number) =>
    place(plate(o, thickness, r, r, 6), 0, y, middle, -Math.PI / 2)
  const pad = 1
  add(
    [flat(softRect(width, length, f.corner, f.corner * 1.3), f.thickness, f.bottom + pad + f.thickness / 2, 0.5)],
    metal,
  )
  add(
    [flat(softRect(width - 4, length - 5, f.corner - 2, (f.corner - 2) * 1.3), pad, f.bottom + pad / 2, 0.1)],
    kit.plastic({ color: '#1a1a1b', roughness: 0.8 }),
  )
  return f.bottom + pad + f.thickness
}

/** Radius of the turned caps that close a hinge barrel. */
const CAP = 7.5

/** Runs the grain of a lathe-turned part around its axis. Smooth tangents keep the facets out of its highlight. */
function lathed(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position')
  const tangents = Array.from({ length: p.count }, (_, i) => {
    const r = Math.hypot(p.getX(i), p.getY(i)) || 1
    return [-p.getY(i) / r, p.getX(i) / r, 0, 1]
  })
  return g.setAttribute('tangent', new THREE.Float32BufferAttribute(tangents.flat(), 4))
}

/** Dished caps let into both ends of a barrel, turned on a lathe, with a shadow gap around them. */
function endCaps(add: Add, kit: MaterialKit, x: number, y: number, depth: number) {
  const both = (make: () => THREE.BufferGeometry) =>
    [-1, 1].map((side) => place(make(), side * x, y, -depth, 0, (side * Math.PI) / 2))
  const face: [number, number][] = [[2, -0.55], [CAP - 0.6, -0.1], [CAP - 0.35, -0.3], [CAP - 0.35, -1.6]]
  const gap: [number, number][] = [[CAP - 0.35, -1.6], [CAP, -1.6], [CAP, 0]]
  const centre: [number, number][] = [[0, -1.8], [2, -1.8], [2, -0.55]]
  // Highlights open into the bow tie that every lathe leaves.
  add(
    both(() => lathed(turned(face, 64))),
    (f) =>
      kit.metal({ color: f.painted ? '#cfcfd2' : f.color, roughness: 0.32, brushed: 0.85, brushAngle: Math.PI / 2 }),
  )
  add([...both(() => turned(gap, 64)), ...both(() => turned(centre, 32))], kit.void())
}

function mountBar(w: number, h: number, y: number, from: number, to: number) {
  return place(plate(softRect(w, h, 1), to - from, 0.2), 0, y, -(from + to) / 2)
}

function tiltStand(add: Add, kit: MaterialKit, spec: DisplaySpec, s: TiltStand, metal: Paint<DisplayFinish>) {
  const { hinge, panel } = spec
  const { thickness, curl, fillet } = s.leg
  const lean = THREE.MathUtils.degToRad(s.leg.lean)
  const desk = foot(add, kit, s.foot, s.width, metal)
  // Unit vector out of the leg's rear face, and points on both faces at height y.
  const n = new THREE.Vector2(Math.cos(lean), Math.sin(lean))
  const face = (offset: number, y: number) => hinge.depth + (offset - (y - hinge.y) * n.y) / n.x
  const behind = face(curl, desk)
  const before = face(curl - thickness, desk)
  const inner = Math.sqrt(curl ** 2 - (curl - thickness) ** 2)
  const crease = new THREE.Vector2(hinge.depth, hinge.y).addScaledVector(n, curl - thickness)
  crease.add(new THREE.Vector2(n.y, -n.x).multiplyScalar(inner))
  const end = 360 + THREE.MathUtils.radToDeg(Math.atan2(crease.y - hinge.y, crease.x - hinge.depth))
  const reach = fillet * 2
  const silhouette = filleted([
    [before - reach, desk, 0],
    [before - reach, desk - 1, 0],
    [behind + reach, desk - 1, 0],
    [behind + reach, desk, 0],
    [behind, desk, fillet],
    ...bend(hinge.depth, hinge.y, curl, s.leg.lean, end),
    [crease.x, crease.y, 0],
    [before, desk, fillet],
  ])
  const hole = stadium(s.cableHole.h + 2 * LIP, s.cableHole.w + 2 * LIP, 24)
  const openings = [curl, curl - thickness].map((offset) => ({
    at: new THREE.Vector2(face(offset, s.cableHole.y), s.cableHole.y),
    z: 0,
    shape: hole,
  }))
  // Shift the front opening so both ends of the passage face each other.
  openings[1].at.copy(openings[0].at).addScaledVector(n, -thickness)
  add(
    [
      upright(extrude(silhouette, s.width, openings, [capSeat(hinge.depth, hinge.y)])),
      upright(tunnel(hole, thickness).applyMatrix4(wallFrame(silhouette, openings[0].at, 0))),
    ],
    metal,
  )
  endCaps(add, kit, s.width / 2, hinge.y, hinge.depth)
  add([mountBar(s.mount.w, s.mount.h, hinge.y, panel.thickness - 0.1, hinge.depth)], metal, true)
}

/** Hole that a turned cap sits in. */
const capSeat = (x: number, y: number) => translate(circle(CAP, 48), x, y)

/** The arm is a tray on both sides: a border with a hairline seam around a sunken face. */
const POCKET = { border: 5.4, sunk: 1.8 }

function armStand(add: Add, kit: MaterialKit, spec: DisplaySpec, s: ArmStand, metal: Paint<DisplayFinish>) {
  const { hinge, panel } = spec
  const { arm, upright: u } = s
  const desk = foot(add, kit, s.foot, s.width, metal)
  const half = s.width / 2
  const middle = -u.depth - u.thickness / 2
  const board = filleted(
    [[-half, desk - 1, 0.5], [half, desk - 1, 0.5], [half, u.top, u.corner], [-half, u.top, u.corner]],
    3,
  )
  const hole = stadium(s.cableHole.w + 2 * LIP, s.cableHole.h + 2 * LIP, 24)
  const passage = translate(hole, 0, s.cableHole.y)
  const z = u.thickness / 2
  const fillets = [[u.depth, -1], [u.depth + u.thickness, 1]].map(([x, side]) => {
    const r = u.fillet
    const corners: [number, number, number][] = [
      [x - side, desk - 1, 0],
      [x + side * (r + 0.1), desk - 1, 0],
      [x + side * (r + 0.1), desk, 0],
      [x, desk, r],
      [x, desk + r + 0.1, 0],
      [x - side, desk + r + 0.1, 0],
    ]
    return upright(extrude(filleted(side > 0 ? corners : corners.reverse()), s.width, [], [], 0.05))
  })
  add(
    [
      place(
        merge([
          fill(inset(board, EDGE), z, 1, [passage]),
          loft(board, [...softEdge(EDGE * 0.8, EDGE, z, 1, 5), ...softEdge(EDGE * 0.8, EDGE, -z, -1, 5)]),
          fill(inset(board, EDGE), -z, -1, [passage]),
          place(tunnel(hole, u.thickness), 0, s.cableHole.y, z),
        ]),
        0,
        0,
        middle,
      ),
      ...fillets,
    ],
    metal,
  )

  const centre = arm.depth + arm.length / 2
  const pivot = arm.length / 2 - arm.h / 2
  const body = translate(stadium(arm.length, arm.h, 24), centre, arm.y)
  const caps = [centre - pivot, centre + pivot]
  const end = arm.w / 2
  const { border, sunk } = POCKET
  const face = [
    ...facet(border, end - sunk, border, end - 0.7),
    ...arc(border - 0.7, end - 0.7, 0.7, 180, 90, 6),
    ...facet(border - 0.7, end, 2.75, end),
    ...facet(2.75, end, 2.75, end - 0.35),
    ...facet(2.75, end - 0.35, 2.5, end - 0.35),
    ...facet(2.5, end - 0.35, 2.5, end),
    ...facet(2.5, end, 1.6, end),
    ...softEdge(1.28, 1.6, end, 1, 8),
  ]
  const floor = inset(body, border)
  const seats = caps.map((x) => capSeat(x, arm.y))
  add(
    [
      upright(
        merge([
          fill(floor, end - sunk, 1, seats),
          loft(body, [...face, ...mirrored(face)]),
          fill(floor, sunk - end, -1, seats),
        ]),
      ),
      mountBar(s.mount.w, s.mount.h, arm.y, arm.depth + arm.length - 2, u.depth + 1),
    ],
    metal,
  )
  for (const x of caps) endCaps(add, kit, end - sunk, arm.y, x)
  add([mountBar(s.mount.w, s.mount.h, hinge.y, panel.thickness - 0.1, arm.depth + 3)], metal, true)
}

function postStand(add: Add, kit: MaterialKit, spec: DisplaySpec, s: PostStand, metal: Paint<DisplayFinish>) {
  const { hinge, panel } = spec
  const { radius, thickness, depth, bottom } = s.foot
  const lie = (g: THREE.BufferGeometry, y: number, z: number) => place(g, 0, y, -z, -Math.PI / 2)
  const pad = 1
  const top = bottom + pad + thickness
  const column = s.post.radius
  const height = s.post.top - top
  add(
    [
      lie(plate(circle(radius, 160), thickness, 1.4, 0.4, 10), bottom + pad + thickness / 2, depth),
      lie(
        merge([
          loft(circle(column, 72), [
            ...softEdge(1.2, 1.6, height, 1, 8),
            ...facet(0, height - 1.6, 0, 3),
            ...flare(3, 3, 0),
          ]),
          fill(inset(circle(column, 72), 1.6), height),
        ]),
        top,
        s.post.depth,
      ),
    ],
    metal,
  )
  add(
    [lie(plate(circle(radius - 3, 96), pad, 0.1), bottom + pad / 2, depth)],
    kit.plastic({ color: '#1a1a1b', roughness: 0.8 }),
  )
  const barrel = filleted(bend(hinge.depth, hinge.y, s.knuckle.radius, 0, 360), 4)
  add([upright(extrude(barrel, s.knuckle.w, [], [capSeat(hinge.depth, hinge.y)], 0.8))], metal)
  endCaps(add, kit, s.knuckle.w / 2, hinge.y, hinge.depth)
  const back = panel.thickness + (panel.housing?.height ?? 0)
  add([mountBar(s.knuckle.w - 14, 13, hinge.y, back - 0.1, hinge.depth)], metal, true)
}
