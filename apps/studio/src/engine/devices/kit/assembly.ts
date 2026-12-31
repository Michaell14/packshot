import * as THREE from 'three'
import type { ScreenSlot } from '../../contracts'
import type { MaterialKit } from '../../materials'
import { disposeTree, merge, mesh, mm } from './geometry'

/** Millimetres of surface covered by one repeat of the metal grain. */
export const GRAIN_TILE = 9

export interface Gloss {
  ior?: number
  roughness?: number
}

export type Paint<F> = THREE.Material | ((finish: F) => THREE.Material)

/**
 * Collects the parts of one device. Builders work in millimetres; the assembly
 * bakes world scale into the geometry and remembers how each part is painted,
 * so a finish change only swaps materials.
 */
export class Assembly<F> {
  readonly root = new THREE.Group()
  private painted: { part: THREE.Mesh; paint: (finish: F) => THREE.Material }[] = []
  private screens: THREE.Material[] = []

  constructor(
    private kit: MaterialKit,
    private finish: F,
  ) {}

  /** Merges geometry that shares a paint into one mesh. */
  add(parts: THREE.BufferGeometry | THREE.BufferGeometry[], paint: Paint<F>, parent = this.root): THREE.Mesh {
    const g = merge([parts].flat())
    const uv = g.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / GRAIN_TILE, uv.getY(i) / GRAIN_TILE)
    const make = typeof paint === 'function' ? paint : () => paint
    const part = mesh(g.scale(mm(1), mm(1), mm(1)), make(this.finish))
    this.painted.push({ part, paint: make })
    parent.add(part)
    return part
  }

  /** Adds the display surface, sized by its active area. `gloss` replaces that of plain cover glass. */
  screen(g: THREE.BufferGeometry, w: number, h: number, parent = this.root, gloss: Gloss = {}): ScreenSlot {
    const material = Object.assign(this.kit.screen(), gloss)
    const surface = mesh(g.scale(mm(1), mm(1), mm(1)), material)
    this.screens.push(material)
    parent.add(surface)
    return { mesh: surface as ScreenSlot['mesh'], width: mm(w), height: mm(h) }
  }

  repaint(finish: F) {
    this.finish = finish
    for (const { part, paint } of this.painted) part.material = paint(finish)
  }

  dispose() {
    disposeTree(this.root)
    for (const m of this.screens) m.dispose()
  }
}

/** Picks the named entry, or the first when a project names a finish that does not exist. */
export function finishOf<T extends { id: string }>(finishes: T[], id: string): T {
  return finishes.find((f) => f.id === id) ?? finishes[0]
}
