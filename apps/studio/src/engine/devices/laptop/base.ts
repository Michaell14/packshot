import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import type { Assembly, Paint } from '../kit/assembly'
import { bulge } from '../kit/bulge'
import {
  type Outline,
  type ProfilePoint,
  arc,
  circle,
  fill,
  inset,
  loft,
  merge,
  place,
  plate,
  polygon,
  roundedRect,
  translate,
} from '../kit/geometry'
import { grid, ribbon, tessellate } from '../kit/mesh'
import { ellipticArc, lerpPoint, profileAt, softArc, softReach } from '../kit/profile'
import { type Opening, type Shell, type SideName, pocket, shell } from '../kit/walls'
import type { LaptopFinish } from './finishes'
import * as paint from './paints'
import { type PortModel, type PortPaint, port } from './ports'
import type { LaptopSpec } from './specs'

/**
 * The lower half: a milled shell with real openings for ports, slots, the
 * thumb scoop and the hinge. Modelled lying flat with the deck at z = 0, y
 * towards the hinge and the underside at z = -thickness.
 */

type Points = THREE.Vector2[]

/** Bow of the side walls, and of deck and underside, in degrees. */
const WALL_CROWN = 7
const SHEET_BOW = 3

/** Shallow parting line cut straight into the wall at height `z`. */
function groove(profile: ProfilePoint[], z: number, width = 0.14, depth = 0.22): ProfilePoint[] {
  const top = profileAt(profile, z + width / 2)
  const bottom = profileAt(profile, z - width / 2)
  const deep = Math.max(top.inset, bottom.inset) + depth
  return [
    ...profile.filter((p) => p.z > top.z),
    top,
    { ...top, nx: 0, nz: -1 },
    { ...top, inset: deep, nx: 0, nz: -1 },
    { ...top, inset: deep, nx: 1, nz: 0 },
    { ...bottom, inset: deep, nx: 1, nz: 0 },
    { ...bottom, inset: deep, nx: 0, nz: 1 },
    { ...bottom, nx: 0, nz: 1 },
    bottom,
    ...profile.filter((p) => p.z < bottom.z),
  ]
}

/**
 * Turns the normals of a side wall as if it bulged by `tilt` degrees at its upper
 * and lower end. Milled walls are never quite flat and a softbox shows it: they
 * run from bright to dark where a perfect plane would hold one tone.
 */
function crowned(profile: ProfilePoint[], tilt: number): ProfilePoint[] {
  const last = profile.findLastIndex((p) => p.nz > 1e-6)
  return profile.map((p, i) => {
    const angle = Math.atan2(p.nz, p.nx)
    const lean = THREE.MathUtils.degToRad(tilt) * (i <= last + 1 ? 1 : -1)
    const a = lean + angle * (1 - Math.abs(lean) / (Math.PI / 2))
    return { ...p, nx: Math.cos(a), nz: Math.sin(a) }
  })
}

/** Fraction of the scoop's full size at `x`: 1 in the middle, round shoulders at the ends. */
function scoopShape(x: number, half: number) {
  const r = 4.2
  const t = Math.max(0, Math.abs(x) - (half - r)) / r
  const k = Math.sqrt(Math.max(0, 1 - t * t))
  return { k, slope: t > 0 && k > 1e-3 ? (-Math.sign(x) * t) / (r * k) : 0 }
}

function scoopColumns(half: number): number[] {
  const out: number[] = []
  for (let i = 0; i <= 14; i++) {
    const x = half - 4.2 * (1 - Math.sin(((i / 14) * Math.PI) / 2))
    out.push(x, -x)
  }
  return out
}

/**
 * Finger scoop: the front edge is carved by an elliptic cutter. Every row
 * follows a fixed direction out of the sharp corner, so the patch meets the
 * uncut wall exactly at both ends. The strip of wall left standing below the
 * cut is separate, which keeps the lower edge crisp.
 */
function scoopPatch(body: Shell, spec: LaptopSpec, { w, h: tall, depth }: NonNullable<LaptopSpec['scoop']>) {
  const { matrix } = body.walls.front
  const edge = spec.base.deckEdge
  const arcRows = body.profile.filter((p) => p.z >= -edge - 1e-6)
  // Rows in between lie on the chords of the wall's own edge, so both ends still match it.
  const rows = arcRows.flatMap((p, i) =>
    i ? [lerpPoint(arcRows[i - 1], p, 1 / 3), lerpPoint(arcRows[i - 1], p, 2 / 3), p] : [p],
  )
  const xs = columnsOf(body, 'front').filter((x) => Math.abs(x) <= w / 2 + 1e-6)
  const v = new THREE.Vector3()
  const cut = grid(xs.length, rows.length, (i, r, position, normal) => {
    const p = rows[r]
    const x = xs[i]
    const angle = Math.atan2(-p.z, p.inset)
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const { k, slope } = scoopShape(x, w / 2)
    const d = Math.max(depth * k, 1e-6)
    const h = Math.max(tall * k, 1e-6)
    const carved = 1 / Math.hypot(c / d, s / h)
    const reach = Math.max(carved, Math.hypot(p.inset, p.z))
    if (carved === reach) v.set(slope / k, (reach * s) / (h * h), (reach * c) / (d * d)).normalize()
    else v.set(0, p.nz, p.nx)
    normal.copy(v.transformDirection(matrix))
    position.set(x, -reach * s, -reach * c).applyMatrix4(matrix)
  })
  const sill = grid(xs.length, 2, (i, r, position, normal) => {
    const top = Math.max(edge, tall * scoopShape(xs[i], w / 2).k)
    position.set(xs[i], r ? -tall : -top, 0).applyMatrix4(matrix)
    normal.set(0, 0, 1).transformDirection(matrix)
  })
  return merge([cut, sill])
}

/** Positions along a side, measured from its middle. */
function columnsOf(body: Shell, side: 'back' | 'front'): number[] {
  const [first, last] = body.span[side]
  const { lengths } = body.outline
  const out: number[] = []
  for (let i = first; i <= last; i++) out.push(lengths[i] - lengths[first] - body.walls[side].length / 2)
  return out
}

/** Plan of the hinge cut-out as seen on the back wall: x along it and depth into the body. */
function notchPath(half: number, start: number, depth: number, r = 0.8): Points {
  const out = [new THREE.Vector2(-half, start)]
  for (const [cx, from] of [
    [-half + r, Math.PI],
    [half - r, Math.PI / 2],
  ])
    for (let i = 0; i <= 5; i++) {
      const a = from - (i / 5) * (Math.PI / 2)
      out.push(new THREE.Vector2(cx + Math.cos(a) * r, depth - r + Math.sin(a) * r))
    }
  out.push(new THREE.Vector2(half, start))
  return out
}

/** Outline of the deck: the shell's own columns, pulled in by the edge radius and cut by scoop and hinge. */
function deckOutline(body: Shell, spec: LaptopSpec): Outline {
  const { points, normals } = body.outline
  const edge = spec.base.deckEdge
  const half = spec.hinge.width / 2
  const back = columnsOf(body, 'back')
  const front = columnsOf(body, 'front')
  const out: Points = []
  points.forEach((p, i) => {
    const b = back[i - body.span.back[0]]
    const f = front[i - body.span.front[0]]
    if (b !== undefined && Math.abs(b) < half - 1e-6) return
    if (b !== undefined && Math.abs(b + half) < 1e-6) {
      const { matrix } = body.walls.back
      for (const q of notchPath(half, edge, spec.hinge.depth)) {
        const v = new THREE.Vector3(q.x, 0, -q.y).applyMatrix4(matrix)
        out.push(new THREE.Vector2(v.x, v.y))
      }
      return
    }
    if (b !== undefined && Math.abs(b - half) < 1e-6) return
    const cut = f !== undefined && spec.scoop ? spec.scoop.depth * scoopShape(f, spec.scoop.w / 2).k : 0
    const inScoop = f !== undefined && spec.scoop && Math.abs(f) <= spec.scoop.w / 2
    out.push(p.clone().addScaledVector(normals[i], -(inScoop ? Math.max(edge, cut) : edge)))
  })
  return polygon(out)
}

/** Lining of the hinge cut-out, plus the metal cheeks at its ends. */
function hingeBay(body: Shell, spec: LaptopSpec, floor: number) {
  const { matrix } = body.walls.back
  const half = spec.hinge.width / 2
  const { depth } = spec.hinge
  const path = notchPath(half, 0, depth)
  const plan = path.map((q) => {
    const v = new THREE.Vector3(q.x, 0, -q.y).applyMatrix4(matrix)
    return new THREE.Vector2(v.x, v.y)
  })
  const edge = body.profile.filter((p) => p.z >= floor - 1e-6)
  const cheek = polygon([
    ...edge.map((p) => new THREE.Vector2(p.inset, p.z)),
    new THREE.Vector2(depth - 0.8, floor),
    new THREE.Vector2(depth - 0.8, 0),
  ])
  const out = new THREE.Vector3().setFromMatrixColumn(matrix, 2)
  const along = new THREE.Vector3().setFromMatrixColumn(matrix, 0)
  const cheeks = [-1, 1].map((side) => {
    const at = new THREE.Vector3(side * half, 0, 0).applyMatrix4(matrix)
    const basis = new THREE.Matrix4().makeBasis(out.clone().negate(), new THREE.Vector3(0, 0, 1), along)
    return fill(cheek, 0, side === -1 ? 1 : -1).applyMatrix4(basis.setPosition(at))
  })
  return {
    cheeks: merge(cheeks),
    lining: merge([ribbon(plan.slice(1, -1).reverse(), 0, floor), fill(polygon(plan.slice().reverse()), floor)]),
  }
}

/** Deck coordinate to distance from the middle of a side wall, as seen from outside. */
const alongWall = (side: 'left' | 'right', y: number) => (side === 'left' ? -y : y)

const stadium = (w: number, h: number, steps = 10) => roundedRect(w, h, Math.min(w, h) / 2, 0, steps)

/** Tube from an opening in a curved wall down to a dark floor. */
function shaft(body: Shell, side: 'left' | 'right', hole: Outline, depth: number) {
  const { matrix } = body.walls[side]
  const rim = hole.points.map((p) => new THREE.Vector3(p.x, p.y, -profileAt(body.profile, p.y).inset))
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const n = rim.length
  const v = new THREE.Vector3()
  rim.forEach((p, i) => {
    for (const z of [p.z, -depth]) {
      v.set(p.x, p.y, z).applyMatrix4(matrix)
      pos.push(v.x, v.y, v.z)
      v.set(-hole.normals[i].x, -hole.normals[i].y, 0).transformDirection(matrix)
      nor.push(v.x, v.y, v.z)
      uv.push(p.x, z)
    }
    const a = i * 2
    const b = ((i + 1) % n) * 2
    idx.push(a, b, a + 1, a + 1, b, b + 1)
  })
  const wall = new THREE.BufferGeometry()
  wall.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  wall.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  wall.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  wall.setIndex(idx)
  return { wall, floor: fill(hole, -depth).applyMatrix4(matrix) }
}

/** Adds the `cell` attribute of `paint.perforated` from positions in the geometry's own plane. */
function cells(g: THREE.BufferGeometry, pitch: number, x0: number, y0: number): THREE.BufferGeometry {
  const p = g.getAttribute('position')
  const cell = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    cell[i * 2] = (p.getX(i) - x0) / pitch
    cell[i * 2 + 1] = (p.getY(i) - y0) / pitch
  }
  g.setAttribute('cell', new THREE.BufferAttribute(cell, 2))
  return g
}

/** Five-lobed drive, cut into a countersunk head. */
function screws(at: [number, number][], r: number) {
  const star = polygon(
    Array.from({ length: 30 }, (_, i) => {
      const a = (i / 30) * Math.PI * 2
      const q = r * (0.4 + 0.09 * Math.cos(a * 5))
      return new THREE.Vector2(Math.cos(a) * q, Math.sin(a) * q)
    }),
  )
  const head = circle(r - 0.14, 28)
  const each = (make: () => THREE.BufferGeometry) => merge(at.map(([x, y]) => place(make(), x, y)))
  return {
    seat: each(() => pocket(circle(r, 28), 0.9, 0.15)),
    head: each(() =>
      merge([
        fill(inset(head, 0.1), -0.22, 1, [inset(star, -0.04)]),
        loft(head, [...arc(0.1, -0.32, 0.1, 90, 0, 3), { inset: 0, z: -0.9, nx: 1, nz: 0 }]),
        place(pocket(star, 0.6, 0.04, 2), 0, 0, -0.22),
      ]),
    ),
    floor: each(() => merge([fill(star, -0.8), fill(circle(r, 24), -0.9)])),
  }
}

export function base(asm: Assembly<LaptopFinish>, parent: THREE.Group, kit: MaterialKit, spec: LaptopSpec) {
  const { width: w, depth: d } = spec
  const { thickness: b, deckEdge } = spec.base
  const [across, up] = spec.base.bottomEdge.map((r) => softReach(r))
  const add = (g: THREE.BufferGeometry | THREE.BufferGeometry[], p: Paint<LaptopFinish>) => {
    for (const part of [g].flat()) bulge(part, w / 2, SHEET_BOW)
    asm.add(g, p, parent)
  }
  const paints = {
    body: (f: LaptopFinish) => paint.body(kit, f),
    contact: (f: LaptopFinish) => paint.contact(kit, f),
    steel: () => paint.steel(kit),
    gold: () => paint.gold(kit),
    plastic: () => paint.socketPlastic(kit),
    black: () => paint.black(kit),
  } satisfies Record<PortPaint, (f: LaptopFinish) => THREE.Material>

  const floor = -(spec.hinge.drop + spec.hinge.depth / 2 + 0.15)
  const openings: Record<SideName, Opening[]> = { back: [], left: [], front: [], right: [] }
  openings.back.push({ block: { x0: -spec.hinge.width / 2, x1: spec.hinge.width / 2, z0: floor, z1: 0 } })
  if (spec.scoop) {
    const half = spec.scoop.w / 2
    openings.front.push({ block: { x0: -half, x1: half, z0: -spec.scoop.h, z1: 0 }, columns: scoopColumns(half) })
  }
  const bins: Record<PortPaint, THREE.BufferGeometry[]> = {
    body: [],
    contact: [],
    steel: [],
    gold: [],
    plastic: [],
    black: [],
  }
  const models = new Map<string, PortModel>()
  const sockets = spec.ports.map((p) => {
    const kind = `${p.kind}:${p.size}`
    const model = models.get(kind) ?? port(p.kind, p.size)
    models.set(kind, model)
    const x = alongWall(p.side, p.y)
    openings[p.side].push({ hole: translate(model.hole, x, p.z - b) })
    return { side: p.side, model, x, z: p.z - b }
  })
  const slots = (spec.slots ?? []).flatMap((s) =>
    (s.side === 'both' ? (['left', 'right'] as const) : [s.side]).map((side) => {
      const length = s.y[1] - s.y[0]
      const height = s.z[1] - s.z[0]
      const x = alongWall(side, (s.y[0] + s.y[1]) / 2)
      const z = (s.z[0] + s.z[1]) / 2 - b
      const hole = translate(stadium(length, height), x, z)
      const m = 0.04
      openings[side].push({
        hole,
        block: { x0: x - length / 2 - m, x1: x + length / 2 + m, z0: z - height / 2 - m, z1: z + height / 2 + m },
      })
      return { side, hole, mesh: s.mesh }
    }),
  )

  const plain = crowned(
    [...softArc(-deckEdge, deckEdge, deckEdge, 90, 0, 10), ...softArc(-b + up, across, up, 0, -90)],
    WALL_CROWN,
  )
  const body = shell({
    width: w,
    height: d,
    ...spec.corner,
    profile: spec.base.seam ? groove(plain, spec.base.seam - b) : plain,
    openings,
  })

  /* Deck */
  const pad = roundedRect(spec.trackpad.w, spec.trackpad.h, spec.trackpad.radius, 0.4, 12)
  const padHole = translate(inset(pad, -0.2), 0, spec.trackpad.y)
  const { well } = spec.keyboard
  const wellHole = translate(inset(roundedRect(well.w, well.h, well.radius, 0.4, 10), -0.25), 0, spec.keyboard.y)
  const holes = [wellHole, inset(padHole, -0.06)]
  const { grille } = spec
  const panels = grille
    ? [-1, 1].map((side) => {
        const x = side === 1 ? grille.x : ([-grille.x[1], -grille.x[0]] as [number, number])
        const rect = polygon(
          [
            [x[0], grille.y[0]],
            [x[1], grille.y[0]],
            [x[1], grille.y[1]],
            [x[0], grille.y[1]],
          ].map(([a, c]) => new THREE.Vector2(a, c)),
        )
        holes.push(rect)
        return cells(tessellate(fill(rect)), grille.pitch, x[0], grille.y[0])
      })
    : []
  add(tessellate(fill(deckOutline(body, spec), 0, 1, holes)), (f) => paint.deck(kit, f))
  if (grille) add(panels, (f) => paint.perforated(kit, f.deck ?? f.body, grille.hole / 2 / grille.pitch))
  add(pocket(padHole, 0.7, 0.06, 2), (f) => paint.deck(kit, f))
  add(
    tessellate(
      merge([
        fill(translate(inset(pad, 0.14), 0, spec.trackpad.y), -0.03),
        loft(translate(pad, 0, spec.trackpad.y), [
          ...arc(0.14, -0.17, 0.14, 90, 0, 2),
          { inset: 0, z: -0.7, nx: 1, nz: 0 },
        ]),
      ]),
    ),
    (f) => paint.trackpad(kit, f),
  )

  /* Walls */
  bins.body.push(body.geometry)
  if (spec.scoop) bins.body.push(scoopPatch(body, spec, spec.scoop))
  for (const { side, model, x, z } of sockets) {
    const at = body.walls[side].matrix.clone().multiply(new THREE.Matrix4().makeTranslation(x, z, 0))
    for (const [name, g] of model.parts) bins[name].push(g.clone().applyMatrix4(at))
  }
  const bay = hingeBay(body, spec, floor)
  bins.body.push(bay.cheeks)
  bins.black.push(bay.lining, fill(padHole, -0.7))
  for (const s of slots) {
    const { wall, floor: end } = shaft(body, s.side, s.hole, s.mesh ? 0.35 : 3.2)
    if (s.mesh) {
      bins.body.push(wall)
      const net = place(cells(fill(s.hole), 0.42, 0, 0), 0, 0, -0.35).applyMatrix4(body.walls[s.side].matrix)
      add(net, () => paint.perforated(kit, { color: '#2a2a2c', roughness: 0.45, oxide: 0 }, 0.33, true))
      end.dispose()
    } else bins.black.push(wall, end)
  }

  /* Underside */
  const under = (g: THREE.BufferGeometry) => place(g, 0, 0, -b, Math.PI)
  // The underside is modelled face up, so y runs the other way until it is flipped.
  const flipY = ([x, y]: [number, number]): [number, number] => [x, -y]
  const heads = spec.screws.at.map(flipY)
  const rim = inset(body.outline, across)
  const face = polygon(rim.points.map((p) => new THREE.Vector2(p.x, -p.y)).reverse())
  const cuts = heads.map(([x, y]) => translate(circle(spec.screws.radius + 0.15, 28), x, y))
  const { vents } = spec
  if (vents) {
    const louvres: Outline[] = []
    const parts = 4
    const rib = 5
    const length = (vents.w - rib * (parts - 1)) / parts
    for (let r = 0; r < vents.count; r++)
      for (let c = 0; c < parts; c++) {
        const x = (c - (parts - 1) / 2) * (length + rib)
        const y = (r - (vents.count - 1) / 2) * vents.pitch - vents.y
        louvres.push(translate(stadium(length, vents.h, 5), x, y))
      }
    cuts.push(...louvres.map((o) => inset(o, -0.2)))
    bins.body.push(under(merge(louvres.map((o) => pocket(o, 1.2, 0.2, 2)))))
    bins.black.push(under(merge(louvres.map((o) => fill(o, -1.2)))))
  }
  bins.body.push(under(tessellate(fill(face, 0, 1, cuts))))
  const driven = screws(heads, spec.screws.radius)
  bins.body.push(under(driven.seat))
  bins.black.push(under(driven.floor))
  add(under(driven.head), (f) => paint.screw(kit, f))

  const { feet } = spec
  const tall = spec.base.feetHeight
  const rubber: THREE.BufferGeometry[] = []
  if (feet.kind === 'disc') {
    for (const [x, y] of [-1, 1].flatMap((a) => [-1, 1].map((c) => [a * feet.x, c * feet.y]))) {
      if (feet.collar) {
        const collar = circle(feet.collar, 64)
        const lift = 0.62
        const top = feet.collar - feet.radius - 0.12
        const flank = arc(top, lift - 0.12, 0.12, 90, 40, 4)
        const ring = loft(collar, [{ ...flank[0], inset: top + 0.5 }, ...flank, { ...flank[4], inset: 0, z: 0 }])
        bins.body.push(under(place(ring, x, y)))
      }
      const edge = feet.collar
        ? arc(0.4, tall - 0.4, 0.4, 90, 0, 6)
        : ellipticArc(3.6, 0, 3.6, tall, 90, 0, 14)
      const disc = circle(feet.radius, 64)
      const tread = fill(inset(disc, edge[0].inset), tall)
      const side = loft(disc, [...edge, { inset: 0, z: 0, nx: 1, nz: 0 }])
      rubber.push(under(place(merge([tread, side]), x, y)))
    }
  } else {
    const bar = roundedRect(feet.w, feet.h, 2.2, 0.3, 8)
    for (const y of [-feet.y, feet.y])
      rubber.push(under(place(plate(bar, tall * 2, 0.5, 0.1), 0, y)))
  }
  add(rubber, (f) => paint.foot(kit, f))

  for (const name of Object.keys(bins) as PortPaint[]) if (bins[name].length) add(bins[name], paints[name])
}
