import type { KeyRow } from './legends'

/**
 * Measurements in millimetres.
 *
 * Deck features (keyboard, trackpad, ports, feet) are seen from above with the
 * user at the front edge: x to the right, y towards the hinge, origin at the
 * centre of the footprint. Display features are seen from the front with the
 * lid upright: y up, origin at the centre of the lid. Heights called `z` are
 * measured from the underside of the case, without feet.
 */
export interface LaptopSpec {
  width: number
  depth: number
  corner: { radius: number; smoothing: number }
  base: {
    thickness: number
    /** Radius where the deck meets the sides. */
    deckEdge: number
    /** Curve into the underside: how far it reaches in and up. */
    bottomEdge: [across: number, up: number]
    /** Height of the parting line of the bottom cover. */
    seam?: number
    feetHeight: number
  }
  lid: {
    thickness: number
    /** Air between lid and deck when closed. */
    gap: number
    /** Radius of the outer edge. */
    backEdge: number
    /** Metal visible around the display. */
    rim: number
    gasket: number
  }
  hinge: {
    /** Cut-out in the rear of the base. */
    width: number
    depth: number
    /** Pivot below the deck. */
    drop: number
    /** Metal clutch covers at either end of the barrel. */
    cap: number
    maxAngle: number
  }
  display: {
    active: [w: number, h: number]
    y: number
    corner: { top: number; bottom: number }
    notch?: { w: number; h: number; radius: number; flare: number }
    camera: { y: number; lens: number; aperture: number }
    /** Cover strip below the display. `top` is its distance from the active area, `bottom` from the hinge edge. */
    chin: { top: number; bottom: number }
  }
  keyboard: {
    y: number
    well: { w: number; h: number; radius: number }
    rows: KeyRow[]
    legends: 'mac' | 'pc'
    /** Diameter of the ring around the fingerprint reader. */
    sensor?: number
  }
  trackpad: { w: number; h: number; radius: number; y: number }
  /** Perforated speaker panels in the deck, given for the right side and mirrored. */
  grille?: { x: [number, number]; y: [number, number]; pitch: number; hole: number }
  scoop?: { w: number; h: number; depth: number }
  ports: Port[]
  slots?: Slot[]
  feet:
    | { kind: 'disc'; x: number; y: number; radius: number; collar?: number }
    | { kind: 'bar'; y: number; w: number; h: number }
  screws: { radius: number; at: [x: number, y: number][] }
  /** Intake louvres in the underside. */
  vents?: { y: number; w: number; h: number; count: number; pitch: number }
}

export type PortKind = 'magsafe' | 'usb-c' | 'usb-a' | 'audio' | 'hdmi' | 'sd'

export interface Port {
  kind: PortKind
  side: 'left' | 'right'
  y: number
  z: number
  /** Opening, where it differs from the usual one. */
  size?: [w: number, h: number]
}

/** Long opening in a side, either an air intake or a speaker behind a mesh. */
export interface Slot {
  side: 'left' | 'right' | 'both'
  y: [number, number]
  z: [number, number]
  mesh?: boolean
}

/** US ANSI, with key widths in units of one pitch. Half-height arrows share the last row. */
const MAC_ROWS: KeyRow[] = [
  ['esc:1.5', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11', 'f12', 'touchid'],
  ['`', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=', 'delete:1.5'],
  ['tab:1.5', 'q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', '[', ']', '\\'],
  ['caps:1.75', 'a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ';', "'", 'return:1.75'],
  ['shift-left:2.25', 'z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '/', 'shift-right:2.25'],
  ['fn', 'control', 'option-left', 'command-left:1.25', 'space:5', 'command-right:1.25', 'option-right', 'arrows:3'],
]

const PC_ROWS: KeyRow[] = [
  ['esc', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11', 'f12', 'power:1.5'],
  MAC_ROWS[1],
  MAC_ROWS[2],
  MAC_ROWS[3],
  MAC_ROWS[4],
  ['control', 'fn', 'super', 'alt-left:1.25', 'space:5', 'alt-right:1.25', 'control', 'arrows:3'],
]

/** Every current MacBook uses the same keyboard module. Its position and the fingerprint reader differ. */
const macKeyboard = (y: number, sensor: number): LaptopSpec['keyboard'] => ({
  y,
  well: { w: 279.5, h: 115, radius: 4.8 },
  rows: MAC_ROWS,
  legends: 'mac',
  sensor,
})

/** Four corners from one. */
const corners = (x: number, y: number): [number, number][] => [
  [-x, y],
  [x, y],
  [-x, -y],
  [x, -y],
]

export const LAPTOP_SPECS: Record<string, LaptopSpec> = {
  'macbook-pro-14': {
    width: 312.6,
    depth: 221.2,
    corner: { radius: 9.35, smoothing: 0.31 },
    base: { thickness: 11.2, deckEdge: 0.45, bottomEdge: [4.65, 4.65], seam: 0.62, feetHeight: 1.65 },
    lid: { thickness: 3.9, gap: 0.4, backEdge: 1.6, rim: 0.95, gasket: 0.55 },
    hinge: { width: 237.2, depth: 4.2, drop: 4.1, cap: 15.8, maxAngle: 135 },
    display: {
      active: [302.4, 196.4],
      y: 7.05,
      corner: { top: 3.9, bottom: 0 },
      notch: { w: 36.8, h: 6.4, radius: 2.2, flare: 1 },
      camera: { y: 103.4, lens: 4, aperture: 2.2 },
      chin: { top: 2.9, bottom: 8.6 },
    },
    keyboard: macKeyboard(36.5, 9.8),
    trackpad: { w: 129.2, h: 80.5, radius: 4.5, y: -64.5 },
    grille: { x: [140.73, 154.83], y: [-17.87, 88.35], pitch: 0.94, hole: 0.4 },
    scoop: { w: 54.55, h: 3.9, depth: 2.5 },
    ports: [
      { kind: 'magsafe', side: 'left', y: 82.8, z: 7.45 },
      { kind: 'usb-c', side: 'left', y: 64.3, z: 7.45 },
      { kind: 'usb-c', side: 'left', y: 49.4, z: 7.45 },
      { kind: 'audio', side: 'left', y: 36.5, z: 7.45 },
      { kind: 'hdmi', side: 'right', y: 82.8, z: 7.45 },
      { kind: 'usb-c', side: 'right', y: 64.3, z: 7.45 },
      { kind: 'sd', side: 'right', y: 39.7, z: 7.45 },
    ],
    slots: [{ side: 'both', y: [-84.6, 20.4], z: [0.74, 2.14] }],
    feet: { kind: 'disc', x: 128.8, y: 83.1, radius: 9.55, collar: 10.4 },
    screws: {
      radius: 1.5,
      at: [...corners(145.05, 99.3), [-57.65, 99.3], [57.65, 99.3], [-48.35, -99.3], [48.35, -99.3]],
    },
  },
  'macbook-pro-16': {
    width: 355.7,
    depth: 248.1,
    corner: { radius: 9.4, smoothing: 0.31 },
    base: { thickness: 12.5, deckEdge: 0.45, bottomEdge: [4.65, 4.65], seam: 0.62, feetHeight: 1.65 },
    lid: { thickness: 3.9, gap: 0.4, backEdge: 1.6, rim: 0.95, gasket: 0.55 },
    hinge: { width: 279, depth: 5, drop: 4.9, cap: 15.8, maxAngle: 135 },
    display: {
      active: [345.6, 223.4],
      y: 6.95,
      corner: { top: 3.9, bottom: 0 },
      notch: { w: 36.8, h: 6.4, radius: 2.2, flare: 1 },
      camera: { y: 116.85, lens: 4, aperture: 2.2 },
      chin: { top: 2.9, bottom: 9.2 },
    },
    keyboard: macKeyboard(41.75, 9.8),
    trackpad: { w: 159.7, h: 99.7, radius: 4.5, y: -68.6 },
    grille: { x: [140.83, 176.55], y: [-11.57, 94.65], pitch: 0.94, hole: 0.4 },
    scoop: { w: 54, h: 3.9, depth: 2.5 },
    ports: [
      { kind: 'magsafe', side: 'left', y: 88, z: 8.2 },
      { kind: 'usb-c', side: 'left', y: 69.4, z: 8.2 },
      { kind: 'usb-c', side: 'left', y: 54.5, z: 8.2 },
      { kind: 'audio', side: 'left', y: 41.5, z: 8.2 },
      { kind: 'hdmi', side: 'right', y: 88.1, z: 8.2 },
      { kind: 'usb-c', side: 'right', y: 69.5, z: 8.2 },
      { kind: 'sd', side: 'right', y: 44.8, z: 8.2 },
    ],
    slots: [{ side: 'both', y: [-92.2, 25.8], z: [0.74, 2.14] }],
    feet: { kind: 'disc', x: 150.3, y: 96.4, radius: 9.55, collar: 10.4 },
    screws: { radius: 1.5, at: [...corners(166.5, 112.7), [-64, 112.7], [64, 112.7], [-54, -112.7], [54, -112.7]] },
  },
  'macbook-air-13': {
    width: 304.1,
    depth: 215,
    corner: { radius: 10.75, smoothing: 0.23 },
    base: { thickness: 7.5, deckEdge: 0.45, bottomEdge: [3.65, 3.05], seam: 0.45, feetHeight: 1.8 },
    lid: { thickness: 3.4, gap: 0.4, backEdge: 1.5, rim: 0.95, gasket: 0.55 },
    hinge: { width: 237, depth: 2.8, drop: 2.6, cap: 13, maxAngle: 130 },
    display: {
      active: [290.3, 188.7],
      y: 6.25,
      corner: { top: 3.9, bottom: 0 },
      notch: { w: 35.3, h: 6.4, radius: 2.2, flare: 1 },
      camera: { y: 99.9, lens: 4, aperture: 2.2 },
      chin: { top: 3.2, bottom: 6.6 },
    },
    keyboard: macKeyboard(37.7, 9.9),
    trackpad: { w: 128.3, h: 80.2, radius: 4.8, y: -62.4 },
    scoop: { w: 54.4, h: 3.5, depth: 2.5 },
    ports: [
      { kind: 'magsafe', side: 'left', y: 84, z: 4.8 },
      { kind: 'usb-c', side: 'left', y: 65.4, z: 4.8 },
      { kind: 'usb-c', side: 'left', y: 50.6, z: 4.8 },
      { kind: 'audio', side: 'right', y: 84, z: 4.8, size: [3.9, 3.9] },
    ],
    feet: { kind: 'disc', x: 127.05, y: 82.5, radius: 9.35, collar: 10.35 },
    screws: { radius: 1.5, at: corners(141.9, 97.4) },
  },
  'macbook-neo': {
    width: 297.5,
    depth: 206.4,
    corner: { radius: 13.1, smoothing: 0.24 },
    base: { thickness: 8.6, deckEdge: 0.6, bottomEdge: [2, 2], feetHeight: 1.7 },
    lid: { thickness: 3.7, gap: 0.4, backEdge: 3.1, rim: 1.6, gasket: 0.7 },
    hinge: { width: 218, depth: 3.2, drop: 3.3, cap: 0, maxAngle: 135 },
    display: {
      active: [279.3, 174.7],
      y: 6.6,
      corner: { top: 3.9, bottom: 0 },
      camera: { y: 98.2, lens: 2.8, aperture: 1.7 },
      chin: { top: 5.5, bottom: 7.4 },
    },
    keyboard: macKeyboard(33.9, 10.8),
    trackpad: { w: 115.3, h: 71.9, radius: 4.5, y: -62.2 },
    scoop: { w: 54.6, h: 3.9, depth: 2.5 },
    ports: [
      { kind: 'usb-c', side: 'left', y: 80.2, z: 5.7, size: [8.4, 2.6] },
      { kind: 'usb-c', side: 'left', y: 65.3, z: 5.7, size: [8.4, 2.6] },
      { kind: 'audio', side: 'left', y: -49.5, z: 5.7 },
    ],
    slots: [{ side: 'both', y: [-82.15, -54.65], z: [5.1, 6.3], mesh: true }],
    feet: { kind: 'disc', x: 127.8, y: 82.2, radius: 8.25 },
    screws: { radius: 1.62, at: [...corners(138.7, 93.2), ...corners(42.6, 93.2)] },
  },
  /** Our own design: tight corners, a wide brushed deck, and the ports people expect outside the Mac world. */
  'ultrabook-14': {
    width: 311,
    depth: 219,
    corner: { radius: 6.5, smoothing: 0.5 },
    base: { thickness: 10.6, deckEdge: 0.3, bottomEdge: [5.2, 2.7], seam: 0.5, feetHeight: 1.6 },
    lid: { thickness: 4.2, gap: 0.5, backEdge: 0.9, rim: 0.7, gasket: 0.6 },
    hinge: { width: 252, depth: 4.6, drop: 4.2, cap: 26, maxAngle: 135 },
    display: {
      active: [301.6, 188.5],
      y: 9.2,
      corner: { top: 2.4, bottom: 2.4 },
      camera: { y: 106, lens: 2.6, aperture: 1.5 },
      chin: { top: 3.4, bottom: 9.5 },
    },
    keyboard: { y: 38.5, well: { w: 279.5, h: 115, radius: 3 }, rows: PC_ROWS, legends: 'pc' },
    trackpad: { w: 140, h: 82, radius: 3, y: -62.5 },
    ports: [
      { kind: 'hdmi', side: 'left', y: 84, z: 6.75 },
      { kind: 'usb-c', side: 'left', y: 65, z: 6.75 },
      { kind: 'usb-c', side: 'left', y: 50, z: 6.75 },
      { kind: 'usb-a', side: 'right', y: 82, z: 6.7 },
      { kind: 'audio', side: 'right', y: 66, z: 6.75 },
      { kind: 'sd', side: 'right', y: 42, z: 6.75 },
    ],
    feet: { kind: 'bar', y: 88, w: 246, h: 7 },
    screws: { radius: 1.6, at: [...corners(147, 101), [0, 101], [0, -101]] },
    vents: { y: 52, w: 196, h: 1.7, count: 9, pitch: 4.4 },
  },
}
