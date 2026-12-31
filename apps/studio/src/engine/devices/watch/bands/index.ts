import type * as THREE from 'three'
import type { MaterialKit } from '../../../materials'
import { caseMetal, cloth, elastomer, inlay, spun } from '../materials'
import type { Parts } from '../parts'
import type { FinishSpec, StrapSpec } from '../specs'
import { type Course, Loop, Strap, openCourse } from '../strap'
import { oceanBand } from './ocean'
import { sportBand } from './sport'
import { trailBand } from './trail'

export type BandId = 'ocean' | 'trail' | 'sport' | 'active'

export interface ClothColors {
  edge: string
  /** Reflective yarn next to the edge. Same as the cloth unless set. */
  ladder?: string
  tab: string
}

export type BandSlot = 'strap' | 'trim' | 'tab' | 'hardware' | 'pin'

export interface HalfDesign {
  parts: Parts<BandSlot>
  length: number
  /** Distance from the shared loop when worn, so crossing layers dodge each other. */
  rise(s: number): number
}

export interface BandDesign {
  top: HalfDesign
  bottom: HalfDesign
}

export type BandBuilder = (strap: StrapSpec, loop: Loop) => BandDesign

const BUILDERS: Record<BandId, BandBuilder> = {
  ocean: oceanBand,
  trail: trailBand,
  sport: (strap, loop) => sportBand(strap, loop, { halfW: 11.8, tail: 9.9, thickness: 2.15, flare: 21 }),
  active: (strap, loop) => sportBand(strap, loop, { halfW: 11.3, tail: 9.7, thickness: 2.2, flare: 21 }),
}

function paint(kit: MaterialKit, finish: FinishSpec, slot: BandSlot): THREE.Material {
  const { cloth: yarn, color } = finish
  switch (slot) {
    case 'hardware':
      return caseMetal(kit, finish.hardware)
    case 'pin':
      return spun(kit, finish.hardware.color)
    case 'tab':
      return yarn ? cloth(kit, 'body', [yarn.tab]) : inlay(kit, color)
    case 'trim':
      return yarn ? cloth(kit, 'trim', [color, yarn.edge, yarn.ladder ?? color]) : elastomer(kit, color)
    case 'strap':
      return yarn ? cloth(kit, 'body', [color]) : elastomer(kit, color)
  }
}

/** Both halves of a strap, ready to bend. */
export class Band {
  readonly halves: Strap[]
  private meshes: [BandSlot, THREE.Mesh][] = []

  constructor(
    private kit: MaterialKit,
    finish: FinishSpec,
    strap: StrapSpec,
    origin: { y: number; z: number },
  ) {
    const loop = new Loop(origin, strap)
    const design = BUILDERS[finish.band](strap, loop)
    this.halves = (['top', 'bottom'] as const).map((side) => {
      const { parts, length, rise } = design[side]
      const worn: Course = loop.course(side, length, rise)
      const half = new Strap(side, origin, openCourse(length, strap.angle), worn)
      for (const [slot, mesh] of parts.build((s) => paint(kit, finish, s))) {
        half.add(mesh)
        this.meshes.push([slot, mesh])
      }
      return half
    })
  }

  paint(finish: FinishSpec) {
    for (const [slot, mesh] of this.meshes) mesh.material = paint(this.kit, finish, slot)
  }

  bend(k: number) {
    for (const half of this.halves) half.bend(k)
  }

  dispose() {
    for (const [, mesh] of this.meshes) mesh.geometry.dispose()
  }
}
