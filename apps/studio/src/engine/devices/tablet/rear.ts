import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import type { Assembly } from '../kit/assembly'
import { COATED, bandGlass, bands, clearGlass } from '../kit/coated-glass'
import {
  type Outline,
  type ProfilePoint,
  circle,
  facet,
  fill,
  inset,
  loft,
  merge,
  place,
  translate,
  turned,
} from '../kit/geometry'
import { flare, socket, softEdge, softRect } from '../kit/housing'
import { lensGlass, lensMaterial, wide } from '../kit/lens'
import { gap, rimIn } from '../kit/profile'
import type { Paints } from './body'
import type { CameraIsland, CameraTurret, TabletFinish, TabletSpec } from './specs'

/** Outlines the camera and connector cut out of the back sheet, in front-view coordinates. */
export function rearHoles(spec: TabletSpec): Outline[] {
  const { rear, connector } = spec
  const foot = rear.kind === 'island' ? grow(islandOutline(rear), rear.flare) : circle(rear.radius + rear.flare, 96)
  const holes = [
    translate(foot, -rear.x, rear.y),
    ...[-1, 0, 1].map((i) => translate(circle(connector.opening / 2, 32), i * connector.pitch, connector.y)),
  ]
  if (rear.kind === 'turret') holes.push(translate(circle(rear.mic.r, 16), -rear.mic.x, rear.mic.y))
  return holes
}

/** Shared by holes and the discs that fill them, so their edges meet exactly. */
const SPOT_SEGMENTS = 48

const grow = (o: Outline, by: number) => inset(o, -by)
const islandOutline = (r: CameraIsland) => softRect(r.size, r.size, r.radius, r.radius * 1.45, 24)

/** Camera and accessory connector. Modelled facing +Z in back-view coordinates, then turned around. */
export function buildRear(a: Assembly<TabletFinish>, kit: MaterialKit, paint: Paints, spec: TabletSpec, depth: number) {
  const back = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, -depth / 2)
  const add = (parts: THREE.BufferGeometry[], p: Parameters<typeof a.add>[1]) =>
    a.add(merge(parts).applyMatrix4(back), p)
  const { rear } = spec
  if (rear.kind === 'island') buildIsland(add, kit, paint, rear)
  else buildTurret(add, kit, paint, rear)

  const pins = [-1, 0, 1].map((i) => i * spec.connector.pitch)
  const r = spec.connector.opening / 2
  add(
    pins.map((x) =>
      place(turned([[1.7, -0.3], [r, -0.3], [r, 0]], 32), x, spec.connector.y),
    ),
    paint.plastic,
  )
  add(
    pins.map((x) =>
      place(turned([[0, -0.08], [1.45, -0.08], [1.6, -0.14], [1.7, -0.3]], 32), x, spec.connector.y),
    ),
    (f) => kit.metal({ color: f.lensRing, roughness: 0.26 }),
  )
}

type Add = (parts: THREE.BufferGeometry[], paint: Parameters<Assembly<TabletFinish>['add']>[1]) => THREE.Mesh

/** Ring, cover glass and the optics below it around (x, y), standing on `z`. */
function buildLens(
  add: Add,
  kit: MaterialKit,
  x: number,
  y: number,
  z: number,
  r: number,
  glass: number,
  height: number,
) {
  const at = (g: THREE.BufferGeometry) => place(g, x, y, z)
  const cover = height - 0.06
  const ring: ProfilePoint[] = [
    { inset: r - glass, z: height, nx: 0, nz: 1 },
    ...softEdge(0.16, 0.22, height, 1, 6),
    { inset: 0, z: 0, nx: 1, nz: 0 },
  ]
  const rim = rimIn(ring, 0.07)
  const outer = circle(r, 96)
  add([at(loft(outer, rim))], (f) => kit.metal({ color: f.lensRing, roughness: 0.22 }))
  add([at(loft(outer, gap(rim, 'in', 0.3)))], kit.void())
  const pane = lensGlass({ glass: glass * 2 - 0.06, edge: 0.12, optics: wide(glass * 1.4, glass) })
  add([at(pane.translate(0, 0, cover))], lensMaterial(kit))
}

function buildIsland(add: Add, kit: MaterialKit, paint: Paints, r: CameraIsland) {
  const outline = islandOutline(r)
  const edge = 0.24
  const spots = [r.lens, r.lidar, r.flash, r.light, r.mic]
  const at = (g: THREE.BufferGeometry, s: { x: number; y: number }, z = r.height) => place(g, r.x + s.x, r.y + s.y, z)
  const mic = socket(circle(r.mic.r, SPOT_SEGMENTS), 0.08, 1.4)
  add(
    [
      place(
        merge([
          fill(
            inset(outline, edge),
            r.height,
            1,
            spots.map((s, i) => translate(circle(i ? s.r : s.r - 0.2, SPOT_SEGMENTS), s.x, s.y)),
          ),
          loft(outline, [...softEdge(0.19, edge, r.height, 1, 6), ...flare(r.flare, r.height - edge - 0.1, 0)]),
        ]),
        r.x,
        r.y,
      ),
      at(mic.lip, r.mic),
    ],
    paint.body,
  )
  add([at(mic.bore, r.mic)], paint.bore)
  buildLens(add, kit, r.x + r.lens.x, r.y + r.lens.y, r.height, r.lens.r, 4.97, 0.5)

  add(
    [
      at(bands([[0.9, '#15151f'], [1.05, '#050507'], [r.lidar.r - 0.25, '#060607'], [r.lidar.r, '#1b1b1f']]), r.lidar),
      at(bands([[0.7, '#0d0f16'], [r.light.r - 0.12, '#060607'], [r.light.r, '#1b1b1f']]), r.light),
    ],
    bandGlass(kit, COATED),
  )
  buildFlash(add, kit, (g, z) => at(g, r.flash, r.height + z), r.flash.r)
}

/** Moulded diffuser around a warm diode, behind a clear window. */
function buildFlash(
  add: Add,
  kit: MaterialKit,
  at: (g: THREE.BufferGeometry, z: number) => THREE.BufferGeometry,
  r: number,
) {
  const floor = -0.75
  const eye = r * 0.26
  const bowl = r - 0.32
  add([at(turned([[0, floor + 0.05], [eye, floor]], 32), 0)], kit.plastic({ color: '#ecd9a6', roughness: 0.4 }))
  add(
    [
      at(
        turned(
          [
            [eye, floor],
            [r * 0.36, floor + 0.2],
            [r * 0.5, floor + 0.08],
            [r * 0.66, floor + 0.32],
            [r * 0.76, floor + 0.24],
            [bowl, -0.1],
          ],
          SPOT_SEGMENTS,
        ),
        0,
      ),
    ],
    kit.plastic({ color: '#dcdce2', roughness: 0.3 }),
  )
  add([at(turned([[bowl, -0.1], [r, 0]], SPOT_SEGMENTS), 0)], kit.metal({ color: '#8f8f92', roughness: 0.3 }))
  add([at(fill(circle(bowl, SPOT_SEGMENTS)), -0.04)], clearGlass(kit))
}

function buildTurret(add: Add, kit: MaterialKit, paint: Paints, r: CameraTurret) {
  const shoulder = r.height - 0.5
  const mic = socket(circle(r.mic.r, 16), 0.06, 1.2)
  add(
    [
      place(
        loft(circle(r.radius, 96), [...facet(0, r.height - 0.4, 0, shoulder), ...flare(r.flare, shoulder, 0)]),
        r.x,
        r.y,
      ),
      place(mic.lip, r.mic.x, r.mic.y),
    ],
    paint.body,
  )
  add([place(mic.bore, r.mic.x, r.mic.y)], paint.bore)
  buildLens(add, kit, r.x, r.y, r.height - 0.5, r.radius, r.glass, 0.5)
}
