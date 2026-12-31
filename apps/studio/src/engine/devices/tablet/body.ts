import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import type { Assembly } from '../kit/assembly'
import { bulge } from '../kit/bulge'
import {
  type Outline,
  circle,
  facet,
  fill,
  inset,
  loft,
  place,
  plate,
  polygon,
  screenSurface,
  translate,
} from '../kit/geometry'
import { portContacts, portPlastic, usbC } from '../kit/holes'
import { cap, socket, softEdge, softRect, stadium } from '../kit/housing'
import { gap, rimIn } from '../kit/profile'
import { tessellate } from '../kit/mesh'
import { type Hole, divide, loftWhere, piercedWall, split, straighten, wallFrame } from '../kit/walls'
import { COATED, bandGlass, bands, borderGlass } from '../kit/coated-glass'
import type { TabletFinish, TabletSpec } from './specs'

/** Aluminium visible around the cover glass, and the hairline between the two. */
const LIP = 1
const GAP = 0.07
/** Edge fillet. Slightly shorter than measured, so that the tallest button still starts on the flat wall. */
const FILLET = { radius: 0.7, extent: 0.97 }
/** Bow of the back in degrees. */
const BOW = 4
/** Clearance around a button. */
const PLAY = 0.12

export interface Paints {
  body: (f: TabletFinish) => THREE.Material
  bore: (f: TabletFinish) => THREE.Material
  plastic: (f: TabletFinish) => THREE.Material
}

/** Aluminium shell with everything that is cut into its side walls. */
export function buildHousing(
  a: Assembly<TabletFinish>,
  kit: MaterialKit,
  paint: Paints,
  spec: TabletSpec,
  [w, h, d]: readonly number[],
  rearHoles: Outline[],
) {
  const front = d / 2
  const z = front - spec.midline
  const top = (x: number) => new THREE.Vector2(x, h / 2)
  const bottom = (x: number) => new THREE.Vector2(x, -h / 2)
  const right = (y: number) => new THREE.Vector2(w / 2, y)

  let outline = softRect(w, h, spec.corner.radius, spec.corner.extent, 32)
  const buttons = [
    { ...spec.top, at: top(spec.top.x) },
    ...spec.volume.y.map((y) => ({ ...spec.volume, at: right(y), sensor: false })),
  ]
  for (const b of buttons) outline = straighten(outline, b.at, b.length / 2 + 0.4)
  if (spec.antenna) {
    const { x, y } = spec.antenna
    outline = split(split(outline, 'x', ...x, ...x.map((v) => -v)), 'y', ...y)
  }

  const holes: (Hole & { lip: number; depth: number })[] = []
  const cut = (at: THREE.Vector2, shape: Outline, lip: number, depth: number) =>
    holes.push({ at, z, shape, lip, depth })
  for (const b of buttons) cut(b.at, stadium(b.length + PLAY, b.width + PLAY), 0.03, 0.8)
  const { diameter, pitch } = spec.speakers
  for (const [edge, groups] of [[top, spec.speakers.top], [bottom, spec.speakers.bottom]] as const)
    for (const [x, count] of groups)
      for (let i = 0; i < count; i++) cut(edge(x + i * pitch), circle(diameter / 2 + 0.08, 24), 0.08, 1.8)
  if (spec.mics) {
    cut(top(spec.mics.top), circle(0.45, 16), 0.05, 1.2)
    cut(right(spec.mics.side), circle(0.45, 16), 0.05, 1.2)
  }
  const { charger } = spec
  cut(right(0), stadium(charger.length + 0.1, charger.width + 0.1), 0.02, 0.5)

  const port = usbC()
  const portFrame = wallFrame(outline, bottom(0), z)

  const isPlastic = antennaTest(spec, w, h)
  const isMetal = (m: THREE.Vector2) => !isPlastic(m)
  const crest = front - 0.02
  const rim = rimIn([{ inset: LIP, z: crest, nx: 0, nz: 1 }, ...softEdge(FILLET.radius, FILLET.extent, crest, 1)], 0.05)
  const base = softEdge(FILLET.radius, FILLET.extent, -front, -1)
  const back = rearFaces(outline, spec)
  const sockets = [
    ...holes.map((o) => ({ ...socket(o.shape, o.lip, o.depth), frame: wallFrame(outline, o.at, z) })),
    { ...port, frame: portFrame },
  ]

  a.add(
    [
      loftWhere(outline, rim, isMetal),
      loftWhere(outline, base, isMetal),
      piercedWall(
        outline,
        crest - FILLET.extent,
        FILLET.extent - front,
        [...holes, { at: bottom(0), z, shape: port.shape }],
        isMetal,
      ),
      fill(back.main, -front, -1, rearHoles),
      ...back.caps.map((o) => fill(o, -front, -1)),
      ...sockets.map((s) => s.lip.applyMatrix4(s.frame)),
      ...buttons.map((b) =>
        cap(stadium(b.length, b.width), 0.4, -0.7, b.sensor ? 0.14 : 0.3).applyMatrix4(wallFrame(outline, b.at, z)),
      ),
    ].map((g) => bulge(g, h / 2, BOW)),
    paint.body,
  )
  a.add(sockets.map((s) => s.bore.applyMatrix4(s.frame)), paint.bore)
  a.add(
    [
      loftWhere(outline, [...rim, ...base], isPlastic),
      ...back.strips.map((o) => fill(o, -front, -1)),
      cap(stadium(charger.length, charger.width), 0, -0.4, 0.05).applyMatrix4(wallFrame(outline, right(0), z)),
    ],
    paint.plastic,
  )
  a.add([fill(inset(outline, LIP), front - 0.6), loft(outline, gap(rim, 'in', 0.6))], kit.void())

  a.add(port.tongue.applyMatrix4(portFrame), portPlastic(kit))
  a.add(port.contacts.applyMatrix4(portFrame), portContacts(kit))

  for (const b of buttons.filter((s) => s.sensor)) {
    const sensor = stadium(b.length - 0.7, b.width - 0.7)
    a.add(place(plate(sensor, 0.06, 0.03), 0, 0, 0.4).applyMatrix4(wallFrame(outline, b.at, z)), (f) =>
      kit.glass({ color: f.sensor, roughness: 0.12 }),
    )
  }
}

/** Cover glass, black border, front camera and the display. */
export function buildFront(
  a: Assembly<TabletFinish>,
  kit: MaterialKit,
  spec: TabletSpec,
  [w, h, d]: readonly number[],
) {
  const front = d / 2
  const rim = LIP + GAP
  const { glassRadius, corner } = spec
  // Narrow triangles that run the whole way across blur what the glass mirrors, and show as rows of dots.
  const cover = softRect(w - 2 * rim, h - 2 * rim, glassRadius, (glassRadius * corner.extent) / corner.radius, 32)
  const glass = divide(cover, 14)
  const active = divide(softRect(spec.active.w, spec.active.h, spec.active.radius, spec.active.radius * 1.3, 16), 14)
  const camera = spec.frontCamera
  const holes = [
    active,
    translate(circle(1.54, 48), camera.x, camera.y),
    translate(circle(0.4, 16), camera.x, -camera.y),
  ]
  a.add(
    [
      tessellate(fill(inset(glass, 0.22), front, 1, holes)),
      loft(glass, [...softEdge(0.16, 0.22, front, 1, 5), ...facet(0, front - 0.22, 0, front - 0.6)]),
    ],
    borderGlass(kit),
  )
  a.add(place(bands([[0.26, '#000000'], [0.4, '#16161a']], 0, 16), camera.x, -camera.y, front), bandGlass(kit, COATED))
  a.add(
    place(
      bands([
        [0.18, '#151a29'],
        [0.34, '#0d101c'],
        [0.52, '#07080f'],
        [0.96, '#010102'],
        [1.08, '#111114'],
        [1.38, '#020203'],
        [1.54, '#0b0b0d'],
      ]),
      camera.x,
      camera.y,
      front,
    ),
    bandGlass(kit, COATED),
  )
  const picture = screenSurface(active, spec.active.w, spec.active.h, front)
  return a.screen(picture, spec.active.w, spec.active.h, a.root, { ior: COATED })
}

function antennaTest({ antenna }: TabletSpec, w: number, h: number) {
  return ({ x, y }: THREE.Vector2) => {
    if (!antenna || y < 0) return false
    const within = (v: number, [from, to]: [number, number]) => Math.abs(v) > from && Math.abs(v) < to
    return (y > h / 2 - 0.1 && within(x, antenna.x)) || (Math.abs(x) > w / 2 - 5 && within(y, antenna.y))
  }
}

/** Splits the back into the main sheet, the radio windows and the metal corners they cut off. */
function rearFaces(outline: Outline, { antenna }: TabletSpec) {
  const flat = inset(outline, FILLET.extent)
  if (!antenna) return { main: flat, strips: [], caps: [] }
  const near = inset(outline, antenna.inset[0]).points
  const far = inset(outline, antenna.inset[1]).points
  const crossing = (axis: 'x' | 'y', v: number, side: number) =>
    outline.points.findIndex((p) => Math.abs(p[axis] - v) < 1e-6 && p.y > 0 && Math.sign(p.x) === side)
  const [x0, x1] = antenna.x
  const [y0, y1] = antenna.y
  // Vertex indices in counter-clockwise order: strip edge, strip edge, strip edge, strip edge.
  const corners = [
    [crossing('y', y0, 1), crossing('y', y1, 1), crossing('x', x1, 1), crossing('x', x0, 1)],
    [crossing('x', -x0, -1), crossing('x', -x1, -1), crossing('y', y1, -1), crossing('y', y0, -1)],
  ]
  const main = flat.points.flatMap((p, i) => {
    const c = corners.find(([from, , , to]) => i >= from && i <= to)
    if (!c) return [p]
    return i === c[0] ? [p, far[i]] : i === c[3] ? [far[i], p] : [far[i]]
  })
  return {
    main: polygon(main),
    strips: corners.map(([i0, i1, j1, j0]) =>
      polygon([
        ...flat.points.slice(i0, i1 + 1),
        ...near.slice(i1, j1 + 1),
        ...flat.points.slice(j1, j0 + 1),
        ...far.slice(i0, j0 + 1).reverse(),
      ]),
    ),
    caps: corners.map(([, i1, j1]) => polygon([...flat.points.slice(i1, j1 + 1), ...near.slice(i1, j1 + 1).reverse()])),
  }
}
