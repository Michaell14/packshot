import * as THREE from 'three'
import type { ScreenSlot } from '../../contracts'
import type { MaterialKit, MetalOptions } from '../../materials'
import type { Assembly } from '../kit/assembly'
import { bulge } from '../kit/bulge'
import {
  type Outline,
  arc,
  circle,
  facet,
  fill,
  inset,
  loft,
  merge,
  place,
  polygon,
  screenSurface,
  translate,
} from '../kit/geometry'
import { COATED, bandGlass, bands, borderGlass } from '../kit/coated-glass'
import {
  type Grille,
  boreMetal,
  grilleMetal,
  grilleSize,
  grilleStrip,
  portContacts,
  portPlastic,
  usbC,
} from '../kit/holes'
import { flare, softEdge, softRect } from '../kit/housing'
import { tessellate } from '../kit/mesh'
import { type Hole, divide, piercedWall, wallFrame } from '../kit/walls'

/** A flat panel: monitor or television. Millimetres, z = 0 on the front glass, the body behind it. */
export interface PanelSpec {
  w: number
  h: number
  thickness: number
  corner: { radius: number; extent: number }
  active: { w: number; h: number; radius: number }
  /** Glass that runs to the very edge, or glass set into a metal frame. */
  front: { kind: 'glass'; thickness: number; gap: number } | { kind: 'frame'; lip: number }
  /** Fillet between the sides and the back. */
  backEdge: number
  camera?: { y: number; radius: number }
  /** Ventilation drilled into the top or bottom edge, centred `depth` behind the glass. */
  grille?: Grille & { depth: number; edges: ('top' | 'bottom')[] }
  /** Raised electronics housing on the back. */
  housing?: { w: number; h: number; radius: number; height: number; flare: number; y: number; grille: Grille }
  /** Upright USB-C ports, seen from the back. */
  ports: readonly { x: number; y: number }[]
  /** Round power plug that sits flush with the back. */
  power?: { y: number; radius: number }
}

export interface PanelFinish {
  id: string
}

/** Bow of the back in degrees. */
const BOW = 4

const quarterTurn = (o: Outline): Outline => polygon(o.points.map((p) => new THREE.Vector2(-p.y, p.x)))

const rectangle = (w: number, h: number): Outline =>
  polygon([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector2((x * w) / 2, (y * h) / 2)))

export function buildPanel<F extends PanelFinish>(
  a: Assembly<F>,
  kit: MaterialKit,
  spec: PanelSpec,
  skin: (f: F) => MetalOptions,
  parent: THREE.Group,
): ScreenSlot {
  const outline = softRect(spec.w, spec.h, spec.corner.radius, spec.corner.extent, 20)
  const body: THREE.BufferGeometry[] = []
  const strips: { geometry: THREE.BufferGeometry; grille: Grille }[] = []

  const crest = buildFrontEdge(a, kit, spec, outline, body, parent)
  const wallBack = spec.backEdge - spec.thickness
  const openings: Hole[] = []
  if (spec.grille) {
    const { depth, edges, ...grille } = spec.grille
    for (const edge of edges) {
      const at = new THREE.Vector2(0, (edge === 'top' ? 1 : -1) * (spec.h / 2))
      openings.push({ at, z: -depth, shape: rectangle(...grilleSize(grille)) })
      strips.push({ geometry: grilleStrip(grille).applyMatrix4(wallFrame(outline, at, -depth)), grille })
    }
  }
  body.push(
    piercedWall(outline, crest, wallBack, openings),
    loft(outline, softEdge(spec.backEdge * 0.8, spec.backEdge, -spec.thickness, -1)),
  )

  const onBack = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, -spec.thickness)
  const rear = buildBack(a, kit, spec, inset(outline, spec.backEdge), onBack, skin, parent)
  body.push(...rear.body)
  strips.push(...rear.strips)

  a.add(body.map((g) => bulge(g, spec.w / 2, BOW)), (f) => kit.metal(skin(f)), parent)
  for (const { geometry, grille } of strips) a.add(geometry, (f) => grilleMetal(kit, grille, skin(f)), parent)
  return buildDisplay(a, kit, spec, outline, parent)
}

/** Everything between the glass and the side wall. Returns the height at which the wall starts. */
function buildFrontEdge<F>(
  a: Assembly<F>,
  kit: MaterialKit,
  { front }: PanelSpec,
  outline: Outline,
  body: THREE.BufferGeometry[],
  parent: THREE.Group,
): number {
  if (front.kind === 'frame') {
    const edge = 0.5
    body.push(
      loft(outline, [
        ...facet(front.lip, -0.9, front.lip, 0),
        ...facet(front.lip, 0, edge, 0),
        ...softEdge(0.36, edge, 0, 1),
      ]),
    )
    a.add(fill(inset(outline, front.lip), -0.9), kit.void(), parent)
    return -edge
  }
  const top = -front.thickness - front.gap
  const edge = 0.18
  body.push(fill(inset(outline, edge), top), loft(outline, softEdge(0.13, edge, top, 1, 4)))
  a.add(loft(outline, facet(0.45, -front.thickness, 0.45, top)), kit.void(), parent)
  return top - edge
}

function buildDisplay<F>(a: Assembly<F>, kit: MaterialKit, spec: PanelSpec, body: Outline, parent: THREE.Group) {
  const { front, active, camera } = spec
  const edge = 0.35
  const rim = front.kind === 'frame' ? front.lip + 0.08 : 0
  const back = front.kind === 'frame' ? -0.9 : -front.thickness
  // Narrow triangles that run the whole way across blur what the glass mirrors, and show as rows of dots.
  const step = spec.w / 24
  const cover = rim
    ? softRect(
        spec.w - 2 * rim,
        spec.h - 2 * rim,
        Math.max(0.5, spec.corner.radius - rim),
        spec.corner.extent - rim,
        20,
      )
    : body
  const glass = divide(cover, step)
  const picture = divide(softRect(active.w, active.h, active.radius, active.radius * 1.3, 8), step)
  const holes = [picture]
  if (camera) holes.push(translate(circle(camera.radius, 48), 0, camera.y))
  a.add(
    [
      tessellate(fill(inset(glass, edge), 0, 1, holes), step * 1.1),
      loft(glass, [...softEdge(0.27, edge, 0, 1, 6), ...softEdge(0.15, 0.2, back, -1, 4)]),
      fill(inset(glass, 0.2), back, -1),
    ],
    borderGlass(kit),
    parent,
  )
  if (camera) {
    const r = camera.radius
    a.add(
      place(
        bands([
          [r * 0.12, '#151a29'],
          [r * 0.22, '#0d101c'],
          [r * 0.34, '#07080f'],
          [r * 0.6, '#010102'],
          [r * 0.68, '#121215'],
          [r * 0.9, '#020203'],
          [r, '#0b0b0d'],
        ]),
        0,
        camera.y,
      ),
      bandGlass(kit, COATED),
      parent,
    )
  }
  return a.screen(screenSurface(picture, active.w, active.h), active.w, active.h, parent, { ior: COATED })
}

/** Dished plug with a short collar where the cable leaves. */
const plug = (r: number) =>
  loft(circle(r, 64), [
    { inset: r, z: 1.1, nx: 0, nz: 1 },
    { inset: r - 5, z: 1.1, nx: 0, nz: 1 },
    ...arc(r - 5.1, 0.8, 0.3, 90, 0, 4),
    ...facet(r - 5.4, 0.5, r - 5.4, -0.45),
    ...facet(r - 5.4, -0.45, 0.5, 0),
    ...arc(0.5, -0.5, 0.5, 90, 0, 5),
    { inset: 0, z: -2, nx: 1, nz: 0 },
  ])

/** Modelled facing +Z in back-view coordinates and turned around by `onBack`. */
function buildBack<F>(
  a: Assembly<F>,
  kit: MaterialKit,
  spec: PanelSpec,
  sheet: Outline,
  onBack: THREE.Matrix4,
  skin: (f: F) => MetalOptions,
  parent: THREE.Group,
) {
  const { housing, power } = spec
  const body: THREE.BufferGeometry[] = []
  const strips: { geometry: THREE.BufferGeometry; grille: Grille }[] = []
  const level = housing?.height ?? 0
  const add = (g: THREE.BufferGeometry[], paint: Parameters<typeof a.add>[1]) =>
    a.add(merge(g).applyMatrix4(onBack), paint, parent)

  const port = usbC()
  const holes = spec.ports.map((p) => translate(quarterTurn(port.shape), p.x, p.y))
  const seat = (g: THREE.BufferGeometry, p: { x: number; y: number }) => place(g, p.x, p.y, level, 0, 0, Math.PI / 2)
  const ports = spec.ports.map((p) => {
    const { lip, bore, tongue, contacts } = usbC()
    return { lip: seat(lip, p), bore: seat(bore, p), tongue: seat(tongue, p), contacts: seat(contacts, p) }
  })
  body.push(...ports.map((p) => p.lip))
  const bores = ports.map((p) => p.bore)
  if (ports.length) {
    add(ports.map((p) => p.tongue), portPlastic(kit))
    add(ports.map((p) => p.contacts), portContacts(kit))
  }

  if (power) {
    const seatShape = circle(power.radius + 0.35, 64)
    holes.push(translate(seatShape, 0, power.y))
    a.add(place(loft(seatShape, facet(0, -2, 0, 0)), 0, power.y).applyMatrix4(onBack), kit.void(), parent)
    add([place(plug(power.radius), 0, power.y)], kit.plastic({ color: '#161617', roughness: 0.55 }))
  }
  if (bores.length) add(bores, (f) => boreMetal(kit, skin(f).color))

  if (housing) {
    const base = softRect(housing.w, housing.h, housing.radius, housing.radius * 1.4, 24)
    const edge = 2.2
    const vent = rectangle(...grilleSize(housing.grille))
    const ventY = housing.y + housing.h / 2 - 34
    body.push(
      fill(sheet, 0, 1, [translate(inset(base, -housing.flare), 0, housing.y)]),
      place(
        loft(base, [...softEdge(1.7, edge, housing.height, 1), ...flare(housing.flare, housing.height - edge, 0, 16)]),
        0,
        housing.y,
      ),
      fill(translate(inset(base, edge), 0, housing.y), housing.height, 1, [...holes, translate(vent, 0, ventY)]),
    )
    strips.push({
      geometry: place(grilleStrip(housing.grille), 0, ventY, housing.height).applyMatrix4(onBack),
      grille: housing.grille,
    })
  } else body.push(fill(sheet, 0, 1, holes))

  return { body: body.map((g) => g.applyMatrix4(onBack)), strips }
}
