import * as THREE from 'three'
import type { ScreenSlot } from '../../contracts'
import type { MaterialKit } from '../../materials'
import { COATED, borderGlass } from '../kit/coated-glass'
import {
  type Outline,
  type ProfilePoint,
  fill,
  inset,
  loft,
  mm,
  place,
  screenSurface,
} from '../kit/geometry'
import { lensGlass, lensMaterial } from '../kit/lens'
import { at, between, gap, rimOut } from '../kit/profile'
import type { Parts } from './parts'
import { pill } from './ports'

export interface FrontSpec {
  /** Body edge to active area, in mm. */
  bezel: number
  /** Where the metal ends and where the cover glass begins, in mm from the body edge. */
  seam: [metal: number, glass: number]
  /** Earpiece slot along the top edge. */
  receiver: { width: number; from: number; to: number }
  cutout: Cutout
}

export interface Cutout {
  /** Centre, in mm from the top edge of the body. */
  fromTop: number
  width: number
  height: number
  /** Camera inside the cutout. `x` is measured from the centre line in front view. */
  camera: { x: number; rim: number; lens: number }
}

/** Dark strip over the seam at the top edge, tapered like the notch cut into the glass. */
function earpiece(edge: ProfilePoint[], half: number, r: FrontSpec['receiver']): THREE.BufferGeometry {
  const from = mm(r.from)
  const to = mm(r.to)
  const rows = 4
  const taper = to - from
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= rows; i++) {
    const p = at(edge, from + ((to - from) * i) / rows)
    const x = mm(r.width / 2) - (taper * i) / rows
    for (const s of [-1, 1]) {
      pos.push(x * s, half - p.inset, p.z + mm(0.015))
      nor.push(0, p.nx, p.nz)
      uv.push(x * s, p.inset)
    }
    if (i < rows) {
      const k = i * 2
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

/** Black cutout with its camera, floating a hair above the screen. */
function cutouts(c: Cutout, top: number, z: number, kit: MaterialKit): THREE.Mesh[] {
  const y = top - mm(c.fromTop)
  const x = mm(c.camera.x)
  const hole = place(fill(pill(mm(c.width), mm(c.height), 20)), 0, y, z + mm(0.02))
  const optics = { mouth: c.camera.rim, element: c.camera.lens, depth: 0.7, bulge: 0.5, stop: 0.4, tone: 0.6 }
  const glass = lensGlass({ glass: c.camera.rim + 0.4, optics, segments: 48 })
  return [
    new THREE.Mesh(hole, borderGlass(kit)),
    new THREE.Mesh(place(glass.scale(mm(1), mm(1), mm(1)), x, y, z + mm(0.03)), lensMaterial(kit)),
  ]
}

/** Cover glass, black border, earpiece, screen and cutout. */
export function front(
  parts: Parts,
  spec: FrontSpec,
  outline: Outline,
  edge: ProfilePoint[],
  size: { w: number; h: number },
  kit: MaterialKit,
): ScreenSlot {
  const bezel = mm(spec.bezel)
  const [metal, glass] = spec.seam.map(mm)
  const pane = rimOut(between(edge, bezel, glass), mm(0.09))
  parts.add('bezel', loft(outline, pane))
  parts.add('gasket', loft(outline, gap(pane, 'out', mm(0.4))))
  const floor = inset(outline, metal - mm(0.08))
  parts.add('gasket', fill(floor, at(edge, metal).z - mm(0.1), 1, [inset(outline, glass + mm(0.1))]))
  parts.add('fabric', earpiece(edge, size.h / 2, spec.receiver))

  const width = size.w - bezel * 2
  const height = size.h - bezel * 2
  const z = at(edge, bezel).z
  const display = kit.screen()
  display.ior = COATED
  const mesh = new THREE.Mesh(screenSurface(inset(outline, bezel), width, height, z), display)
  mesh.castShadow = mesh.receiveShadow = true
  return { mesh, width, height, cutouts: cutouts(spec.cutout, size.h / 2, z, kit) }
}
