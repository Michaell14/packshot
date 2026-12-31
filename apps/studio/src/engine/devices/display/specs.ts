import type { Grille } from '../kit/holes'
import { milky } from '../kit/oxide'
import type { PanelSpec } from './panel'

/**
 * Measurements in millimetres. The origin is the centre of the front glass:
 * +x right, +y up, and depth is counted towards the back.
 */
export interface DisplaySpec {
  panel: PanelSpec
  /** Horizontal axis the panel tilts about, and its limits in degrees. */
  hinge: { y: number; depth: number; range: [number, number] }
  stand: TiltStand | ArmStand | PostStand
  finishes: DisplayFinish[]
}

/** One bent plate: foot, leaning leg, and a curl around the hinge barrel. */
export interface TiltStand {
  kind: 'tilt'
  width: number
  leg: { thickness: number; lean: number; curl: number; fillet: number }
  foot: Foot
  /** Clear opening, without its rolled lips. */
  cableHole: { w: number; h: number; y: number }
  mount: { w: number; h: number }
}

/** Upright plate with a counterbalanced swing arm. */
export interface ArmStand {
  kind: 'arm'
  width: number
  upright: { depth: number; thickness: number; top: number; corner: number; fillet: number }
  arm: { w: number; h: number; length: number; y: number; depth: number }
  foot: Foot
  cableHole: { w: number; h: number; y: number }
  mount: { w: number; h: number }
}

/** Round foot and a slim column. */
export interface PostStand {
  kind: 'post'
  foot: { radius: number; thickness: number; depth: number; bottom: number }
  post: { radius: number; depth: number; top: number }
  knuckle: { radius: number; w: number }
}

/** `front` and `back` are depths, `bottom` is the desk. */
export interface Foot {
  front: number
  back: number
  thickness: number
  corner: number
  bottom: number
}

export interface DisplayFinish {
  id: string
  color: string
  /** Painted plastic instead of bare metal. */
  painted?: boolean
  metalness?: number
}

const SILVER: DisplayFinish = { id: 'silver', ...milky('#d9dadc') }

const edgeGrille = (rows: number, rowPitch: number): Grille => ({
  columns: 322,
  rows,
  pitch: [1.9, rowPitch],
  diameter: 1.5,
})

const STUDIO_PORTS: PanelSpec['ports'] = [-217.4, -202.4, -187.4, -172.4].map((x) => ({ x, y: -153.7 }))

const STUDIO_PANEL = {
  w: 622.7,
  h: 362.3,
  corner: { radius: 5, extent: 5.4 },
  active: { w: 596.5, h: 335.6, radius: 0.6 },
  front: { kind: 'glass', thickness: 1, gap: 0.24 },
  backEdge: 0.4,
  camera: { y: 175.4, radius: 2.47 },
  ports: STUDIO_PORTS,
  power: { y: -153.7, radius: 15 },
} as const

export const DISPLAY_SPECS: Record<string, DisplaySpec> = {
  'studio-display': {
    panel: {
      ...STUDIO_PANEL,
      thickness: 19.5,
      grille: { ...edgeGrille(5, 1.65), depth: 13, edges: ['top', 'bottom'] },
    },
    hinge: { y: -90.6, depth: 31, range: [-5, 25] },
    stand: {
      kind: 'tilt',
      width: 152,
      leg: { thickness: 7, lean: 13, curl: 10.45, fillet: 6.5 },
      foot: { front: -56.5, back: 111.5, thickness: 5.3, corner: 10.5, bottom: -297.3 },
      cableHole: { w: 40.8, h: 61.7, y: -161.45 },
      mount: { w: 51.9, h: 7 },
    },
    finishes: [SILVER],
  },
  'studio-display-xdr': {
    panel: {
      ...STUDIO_PANEL,
      thickness: 22.2,
      grille: { ...edgeGrille(9, 1.8), depth: 11.7, edges: ['top', 'bottom'] },
    },
    hinge: { y: -90.45, depth: 39.4, range: [-5, 25] },
    stand: {
      kind: 'arm',
      width: 152,
      upright: { depth: 141.3, thickness: 9, top: -50.8, corner: 16, fillet: 10 },
      arm: { w: 87, h: 32.4, length: 117, y: -90.45, depth: 23.2 },
      foot: { front: -34.6, back: 179.2, thickness: 6, corner: 10.5, bottom: -349.8 },
      cableHole: { w: 41.2, h: 84, y: -167.5 },
      mount: { w: 51.9, h: 7 },
    },
    finishes: [SILVER],
  },
  'monitor-32': {
    panel: {
      w: 713.6,
      h: 408.4,
      thickness: 9.5,
      corner: { radius: 5, extent: 7 },
      active: { w: 697.3, h: 392.2, radius: 0.4 },
      front: { kind: 'frame', lip: 1.1 },
      backEdge: 2.6,
      housing: {
        w: 372,
        h: 216,
        radius: 34,
        height: 17,
        flare: 9,
        y: -14,
        grille: { columns: 96, rows: 4, pitch: [2.6, 2.25], diameter: 1.5 },
      },
      ports: [-86, -70, -54].map((x) => ({ x, y: -80 })),
    },
    hinge: { y: -14, depth: 48, range: [-5, 22] },
    stand: {
      kind: 'post',
      foot: { radius: 118, thickness: 7, depth: 52, bottom: -335 },
      post: { radius: 15, depth: 66, top: 26 },
      knuckle: { radius: 12, w: 64 },
    },
    finishes: [{ id: 'graphite', color: '#67686d' }, SILVER, { id: 'white', color: '#eceae6', painted: true }],
  },
}
