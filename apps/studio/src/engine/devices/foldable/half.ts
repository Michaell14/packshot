import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import type { Assembly, Paint } from '../kit/assembly'
import { type Outline, fill, plate, polygon, roundedRect, translate } from '../kit/geometry'
import { boreMetal, portContacts, portPlastic, usbTongue } from '../kit/holes'
import { buildBack } from './back'
import { rimRows, softRim } from './border'
import { gauze, glassKey, key, screwHead } from './details'
import { type Opening, type Station, arcAt, frame, run, stations, sweep } from './frame'
import type { EdgeSpot, FinishSpec, FoldableSpec, HalfName } from './specs'

/**
 * One rigid half. Local frame: the hinge line is at x = 0 and the half reaches
 * towards +x, the inner display faces +Z and the middle of its thickness is at
 * z = 0. The cover half is the same thing turned half around, which is why
 * positions along the hinge change sign in there.
 */

/** Gap around a key. */
const SLOT = 0.09

export type Parts = THREE.BufferGeometry | THREE.BufferGeometry[]

export interface HalfContext {
  spec: FoldableSpec
  kit: MaterialKit
  assembly: Assembly<FinishSpec>
}

export interface Half extends HalfContext {
  name: HalfName
  /** Sign of positions along the hinge. */
  turn: 1 | -1
  /** Outside of the body, and where its edges turn flat on the display side and on the back. */
  outlines: { body: Outline; front: Outline; back: Outline }
  /** Middle to back. */
  height: number
  group: THREE.Group
  ours<T extends { half: HalfName }>(list: T[]): T[]
  /** Adds a part that sits inside the silhouette, so it need not throw a shadow. */
  detail(parts: Parts, paint: Paint<FinishSpec>, parent?: THREE.Group): THREE.Mesh
}

const CORNER = 18

/**
 * Body outline of a half, optionally pulled in by a margin on the free sides
 * and at the hinge. It starts and ends on the hinge side, where nothing is cut
 * into the frame, and spends fewer points on the tight corners there.
 */
function bodyOutline(s: FoldableSpec, margin = 0, hinge = 0, hingeCorner = s.hingeCorner): Outline {
  const x0 = s.seam + hinge
  const x1 = s.reach - margin
  const r = Math.max(0.2, s.corner - margin)
  const radii: [number, number, number, number] = [r, hingeCorner, hingeCorner, r]
  const { points } = roundedRect(x1 - x0, s.span - margin * 2, radii, s.smoothing, CORNER)
  const upper = points.slice(0, (CORNER + 1) * 2)
  const lower = points.slice((CORNER + 1) * 2)
  const thinned = [...lower, ...upper].filter((p, i) => p.x > 0 || (i % (CORNER + 1)) % 2 === 0)
  return translate(polygon(thinned), (x0 + x1) / 2, 0)
}

export function buildHalf(ctx: HalfContext, name: HalfName): THREE.Group {
  const { spec: s, assembly } = ctx
  const group = new THREE.Group()
  group.name = name
  const half: Half = {
    ...ctx,
    name,
    group,
    turn: name === 'base' ? 1 : -1,
    outlines: {
      body: bodyOutline(s),
      front: bodyOutline(s, s.lip.inset, s.lip.inset, 0.4),
      // The cover display reaches almost to the hinge, so its glass has to be flat further into the corner there.
      back: bodyOutline(
        s,
        s.back.inset,
        s.back.hingeInset,
        s.hingeCorner + s.back.inset * (name === 'base' ? 0.7 : 0.4),
      ),
    },
    height: s.back.flat + s.back.depth,
    ours: (list) => list.filter((f) => f.half === name),
    detail: (parts, paint, parent = group) => {
      const part = assembly.add(parts, paint, parent)
      part.castShadow = false
      return part
    },
  }
  buildFrame(half)
  buildBorder(half)
  buildBack(half)
  return group
}

/** Metal band around the half with everything that is set into it. */
function buildFrame({ spec: s, kit, assembly, outlines, turn, group, ours, detail }: Half) {
  const { body } = outlines
  const locate = ({ edge, at }: EdgeSpot) =>
    edge === 'free'
      ? arcAt(body, s.reach, at * turn)
      : arcAt(body, at, (edge === 'head' ? turn : -turn) * (s.span / 2))
  const hole = (spot: EdgeSpot, length: number, width: number, depth: number, bevel: number): Opening => ({
    s: locate(spot),
    z: spot.z ?? 0,
    length,
    width,
    depth,
    bevel,
  })
  const usb = ours([s.usb])
  const shell = frame({
    outlines,
    front: { ...s.lip, end: 1, drop: 0.6 },
    back: { ...s.back, end: s.back.glass - 0.02, drop: 0.5 },
    openings: [
      ...ours(s.buttons).map((b) => hole(b, b.length + SLOT * 2, b.width + SLOT * 2, 0.7, 0.06)),
      ...s.holes.flatMap((h) =>
        ours(h.at).map((spot) => hole(spot, h.diameter, h.diameter, h.mesh ? 0.5 : 1.8, 0.12)),
      ),
      ...ours(s.screws.at).map((spot) => hole(spot, s.screws.diameter, s.screws.diameter, 0.6, 0.05)),
      ...usb.map((u) => hole(u, u.length, u.width, 6, 0.2)),
    ],
    bands: ours(s.bands.at).map((spot) => ({ s: locate(spot), width: s.bands.width })),
    open: (a: Station, b: Station) => a.outer.x < s.seam + 0.01 && b.outer.x < s.seam + 0.01,
  })
  const metal = (f: FinishSpec) => kit.metal(f.frame)
  assembly.add(shell.body, metal, group)
  if (shell.bands) detail(shell.bands, (f) => kit.plastic(f.band))
  if (shell.bores) detail(shell.bores, (f) => boreMetal(kit, f.frame.color))
  if (shell.floors) detail(shell.floors, kit.void())

  const seat = (spot: EdgeSpot) => shell.seat(locate(spot), spot.z ?? 0)
  const at = (spot: EdgeSpot, parts: Parts) => [parts].flat().map((g) => g.applyMatrix4(seat(spot)))

  const keys: THREE.BufferGeometry[] = []
  for (const b of ours(s.buttons)) {
    if (b.glass) {
      const { collar, face } = glassKey(b.length, b.width, b.proud)
      keys.push(...at(b, collar))
      detail(at(b, face), (f) => kit.glass(f.gloss))
    } else keys.push(...at(b, key(b.length, b.width, b.proud)))
  }
  if (keys.length) detail(keys, metal)

  const steel = (f: FinishSpec) => kit.metal({ color: f.frame.color, roughness: 0.3 })
  const screws = ours(s.screws.at).map((spot) => ({ spot, ...screwHead(s.screws.diameter - 0.1) }))
  if (screws.length) {
    detail(screws.flatMap((k) => at(k.spot, k.head)), steel)
    detail(screws.flatMap((k) => at(k.spot, k.recess)), kit.void())
  }
  const gauzes = s.holes
    .filter((h) => h.mesh)
    .flatMap((h) => ours(h.at).map((spot) => ({ spot, ...gauze(h.diameter, h.diameter) })))
  if (gauzes.length) {
    const sunk = (g: THREE.BufferGeometry) => g.translate(0, 0, -0.42)
    detail(gauzes.flatMap((g) => at(g.spot, sunk(g.plate))), kit.metal({ color: '#8d8b88', roughness: 0.42 }))
    detail(gauzes.flatMap((g) => at(g.spot, g.holes.map(sunk))), kit.void())
  }
  for (const u of usb) {
    const { tongue, contacts } = usbTongue()
    detail(at(u, tongue), portPlastic(kit))
    detail(at(u, contacts), portContacts(kit))
  }
}

const distinct = (p: THREE.Vector2, i: number, all: THREE.Vector2[]) =>
  p.distanceTo(all[(i + all.length - 1) % all.length]) > 1e-4

/** Soft border around the inner display, and dark plates that close the slits between frame, border and back. */
function buildBorder({ spec: s, kit, height, detail }: Half) {
  const { free } = s.hinge
  const outer = bodyOutline(s, s.rim.from)
  const inner = bodyOutline(s, s.rim.to, 0, 0.4)
  const y = s.span / 2 - s.rim.from
  const ring = stations(outer, inner, inner, [arcAt(outer, free, y), arcAt(outer, free, -y)])
  detail(sweep(run(ring, (st) => st.outer.x >= free - 1e-4), rimRows(s)), softRim(kit))

  const shut = bodyOutline(s, 0.55, 0.3)
  const clear = shut.points.map((p) => new THREE.Vector2(Math.max(p.x, free + 0.3), p.y)).filter(distinct)
  detail(
    [
      fill(polygon(clear), s.inner.z - 0.45),
      // Fills the hollow next to the hinge, below the deepest point of the display's loop.
      plate(roundedRect(free, s.span - 2.6, 0.3, 0, 2), height, 0.1, 0.1, 1).translate(
        s.seam + 0.4 + free / 2,
        0,
        0.5 - height / 2,
      ),
    ],
    kit.void(),
  )
}
