import type * as THREE from 'three'
import type { LightRig } from '../contracts'
import type { Sheen } from './sheen'
import { type RoomOptions, flag, panel, room, studio } from './studio'
import type { Pool } from './wall-light'

interface Setup {
  id: string
  name: string
  /** Neutral walls. The place in the picture replaces them in the eyes of the devices. */
  room: RoomOptions
  panels: () => THREE.Mesh[]
  /** What glass that faces the camera mirrors. Without it, that is the room. */
  sheen?: Sheen
  /** How the light falls on the wall behind the subject. */
  pool?: Pool
  /** Colour of the lamp the key light stands for. The user's own colour multiplies it. */
  lamp?: string
  /** The key light is the sun or the moon, too far away to fall off across a device. */
  parallel?: boolean
  /** Colours of the light on the left and right of the subject, and their strength. Reaches the ground as well. */
  wash?: [left: string, right: string, level: number]
  /** The colour of the lamps is the picture, so dyed metal takes it on. */
  vivid?: boolean
  /** How much of a lamp edges of dark metal keep, from a quiet grey line at 0 to all of it at 1. */
  outline?: number
}

/**
 * Studio setups. Each one is a set of softboxes, strips and flags around the
 * subject, rendered once into the environment map.
 *
 * All rigs are balanced to the same exposure: a white object reads close to
 * white under the bright ones and stays readable under the dark ones, so
 * switching rigs changes the mood and never the camera settings.
 */
const SETUPS: Setup[] = [
  {
    id: 'softbox',
    name: 'Softbox',
    sheen: { kind: 'fall', level: 3, floor: 0.1, angle: -38, lip: 0.3, period: 2.9 },
    room: { top: 0.5, horizon: 0.3, bottom: 0.34 },
    panels: () => [
      panel({ at: [180, 38], size: [110, 40], level: 2.5, feather: 0.6, fall: [0.5, -0.3] }),
      panel({ at: [0, 86], size: [70, 52], level: 2.4, feather: 0.35, fall: [0, -0.5] }),
      flag({ at: [-95, 20], size: [9, 80] }),
      panel({ at: [-62, 32], size: [50, 58], level: 4.2, feather: 0.12, fall: [0.55, -0.35], core: 0.35 }),
      panel({ at: [74, 16], size: [15, 74], level: 2.8, feather: 0.45, fall: [0, -0.4] }),
    ],
  },
  {
    id: 'studio',
    name: 'Table studio',
    // The lamps of the studio set as seen from its table. `sets/studio` hangs them in the same places.
    room: { top: 0.05, horizon: 0.06, bottom: 0.4 },
    panels: () => [
      panel({ at: [180, 14], size: [96, 56], level: 0.55, feather: 0.4, core: 0 }),
      panel({ at: [180, 79], size: [36, 27], level: 2.7, feather: 0.06, core: 0.2 }),
      panel({ at: [-122, 12], size: [9, 48], level: 4.6, feather: 0.12, core: 0.2 }),
      panel({ at: [104, 30], size: [33, 41], level: 1.2, feather: 0.04, fall: [0.1, -0.2], core: 0.35, round: 0.06 }),
    ],
  },
  {
    id: 'overhead',
    name: 'Overhead softbox',
    pool: { x: 0, y: -0.5, width: 3.4, height: 2.2 },
    sheen: { kind: 'fall', level: 2, floor: 0.14, angle: -80, lip: 0.5, period: 3 },
    room: { top: 0.3, horizon: 0.22, bottom: 0.2 },
    panels: () => [
      panel({ at: [180, 58], size: [116, 84], level: 2.1, feather: 0.3, fall: [0, 0.75], core: 0.3 }),
      panel({ at: [0, 0], size: [130, 60], level: 1.5, feather: 0.9 }),
      panel({ at: [-94, 6], size: [12, 60], level: 1.6, feather: 0.7 }),
      panel({ at: [94, 6], size: [12, 60], level: 1.6, feather: 0.7 }),
    ],
  },
  {
    id: 'strips',
    name: 'Twin strips',
    pool: { x: 0, y: 0.2, width: 1.7, height: 4 },
    sheen: { kind: 'strip', level: 3, floor: 0.08, angle: -12, lip: 0.03, period: 2.4 },
    room: { top: 0.08, horizon: 0.09, bottom: 0.07 },
    panels: () => [
      panel({ at: [180, 36], size: [130, 44], level: 1.3, feather: 1 }),
      panel({ at: [-66, 8], size: [15, 104], level: 6, feather: 0.22, fall: [-0.35, 0], core: 0.2 }),
      panel({ at: [66, 8], size: [15, 104], level: 6, feather: 0.22, fall: [0.35, 0], core: 0.2 }),
      // The sides of a device that is turned away look past the camera, at a second pair.
      panel({ at: [-132, 10], size: [26, 104], level: 4.5, feather: 0.2, core: 0.3 }),
      panel({ at: [132, 10], size: [26, 104], level: 4.5, feather: 0.2, core: 0.3 }),
      panel({ at: [0, 88], size: [9, 70], level: 1.4, feather: 0.8 }),
    ],
  },
  {
    id: 'rim',
    name: 'Rim light',
    outline: 0.7,
    pool: { x: 0, y: 0.1, width: 2.4, height: 1.9 },
    room: { top: 0.02, horizon: 0.035, bottom: 0.02, glow: { at: [180, 5], level: 0.12, size: 50 } },
    panels: () => [
      // Just behind the device on both sides. Wide enough for the long edges at any angle, and low enough to stay
      // out of decks and desks. Brightest at eye level, so a flat side shows a gradient instead of one tone.
      panel({ at: [-128, -6], size: [84, 76], level: 7.5, feather: 0.4, core: 0.5 }),
      panel({ at: [128, -6], size: [84, 76], level: 7.5, feather: 0.4, core: 0.5 }),
      panel({ at: [180, 10], size: [80, 16], level: 1.1, feather: 0.8 }),
      panel({ at: [180, 58], size: [84, 14], level: 4.4, feather: 0.7 }),
      panel({ at: [-24, 34], size: [30, 30], level: 0.28, feather: 0.9 }),
    ],
  },
  {
    id: 'window',
    name: 'Window daylight',
    pool: { x: -0.9, y: 0.4, width: 2.8, height: 2.6 },
    sheen: { kind: 'panes', level: 2.6, floor: 0.14, angle: -14, lip: 0.02, period: 3.4, color: '#eef3ff' },
    room: {
      top: 0.42,
      horizon: 0.34,
      bottom: 0.26,
      topColor: '#eef3ff',
      bottomColor: '#ffe9d2',
      glow: { at: [-72, 15], level: 0.5, size: 55, color: '#eaf1ff' },
    },
    panels: () => {
      const panes = []
      for (const x of [-1, 0, 1])
        for (const y of [-1, 0, 1])
          panes.push(
            panel({
              at: [-72 + x * 17.5, 22 + y * 19],
              size: [15.6, 17.2],
              level: 4 + y * 0.8,
              color: y > 0 ? '#dfeaff' : y < 0 ? '#fff6ea' : '#f4f7ff',
              feather: 0.1,
              core: 0,
              round: 0,
            }),
          )
      return [
        panel({ at: [96, 12], size: [70, 80], level: 0.62, feather: 0.9, color: '#ffeedd' }),
        ...panes,
      ]
    },
  },
  {
    id: 'golden',
    name: 'Golden hour',
    outline: 0.7,
    pool: { x: 0, y: -0.4, width: 3.4, height: 1.7, shade: '#d2d6e4' },
    parallel: true,
    sheen: {
      kind: 'fall',
      level: 1.9,
      floor: 0.2,
      angle: -25,
      lip: 0.5,
      period: 3,
      color: '#ffb27a',
      floorColor: '#6f86c4',
    },
    room: {
      top: 0.5,
      horizon: 0.72,
      bottom: 0.42,
      topColor: '#a9afd0',
      horizonColor: '#ffd0a0',
      bottomColor: '#cf9a68',
      blend: 0.55,
      glow: { at: [-112, 10], level: 5, size: 28, color: '#ffa758' },
    },
    panels: () => [
      panel({ at: [-112, 9], size: [13, 13], level: 26, feather: 0.6, round: 1, core: 0.5, color: '#ffd9a0' }),
      panel({ at: [70, 34], size: [80, 60], level: 0.6, feather: 0.9, color: '#8b9cf0' }),
    ],
    lamp: '#ffc891',
  },
  {
    id: 'sunlight',
    name: 'Clear sun',
    parallel: true,
    sheen: {
      kind: 'fall',
      level: 1.8,
      floor: 0.24,
      angle: -42,
      lip: 0.05,
      period: 3,
      color: '#f4f6ff',
      floorColor: '#b4c8ec',
    },
    room: {
      top: 0.4,
      horizon: 0.68,
      bottom: 0.44,
      topColor: '#b4c8ec',
      horizonColor: '#e4ecf7',
      bottomColor: '#f3e8d9',
      blend: 0.6,
      glow: { at: [-38, 48], level: 1.6, size: 16, color: '#fff3df' },
    },
    panels: () => [
      panel({ at: [-38, 48], size: [6, 6], level: 60, feather: 0.5, round: 1, core: 0.2, color: '#fff1d8' }),
      flag({ at: [0, 4], size: [170, 11], feather: 1 }),
    ],
    lamp: '#fff4e2',
  },
  {
    id: 'overcast',
    name: 'Overcast',
    pool: { x: 0, y: 0.5, width: 4, height: 3.4, depth: 0.5 },
    parallel: true,
    sheen: { kind: 'fall', level: 2.2, floor: 0.16, angle: -58, lip: 0.45, period: 2.7, color: '#f2f6ff' },
    room: { top: 1.02, horizon: 0.55, bottom: 0.3, topColor: '#f6f9ff', horizonColor: '#eef2f8', blend: 0.9 },
    panels: () => [
      panel({ at: [180, 60], size: [130, 80], level: 1.5, feather: 1, color: '#f4f8ff' }),
    ],
  },
  {
    id: 'cyclorama',
    name: 'White cyclorama',
    pool: { x: 0, y: 0.3, width: 4, height: 3.4, depth: 0.5 },
    sheen: { kind: 'fall', level: 2.3, floor: 0.2, angle: -25, lip: 0.45, period: 2.7 },
    room: { top: 0.92, horizon: 0.86, bottom: 0.8 },
    panels: () => [
      panel({ at: [0, 78], size: [120, 90], level: 1.35, feather: 0.6 }),
      flag({ at: [-98, 0], size: [15, 150], feather: 0.55 }),
      flag({ at: [98, 0], size: [15, 150], feather: 0.55 }),
      flag({ at: [180, 14], size: [150, 9], feather: 0.9 }),
    ],
  },
  {
    id: 'clamshell',
    name: 'Clamshell',
    sheen: { kind: 'fall', level: 2.2, floor: 0.16, angle: -90, lip: 0.16, period: 3 },
    room: { top: 0.24, horizon: 0.2, bottom: 0.2 },
    panels: () => [
      panel({ at: [180, 34], size: [120, 40], level: 1.1, feather: 1 }),
      panel({ at: [0, 44], size: [64, 40], level: 4.4, feather: 0.16, fall: [0, -0.5], core: 0.5 }),
      panel({ at: [0, -36], size: [70, 26], level: 1.5, feather: 0.3, fall: [0, 0.5] }),
      panel({ at: [-118, 18], size: [10, 74], level: 2.6, feather: 0.6 }),
      panel({ at: [118, 18], size: [10, 74], level: 2.6, feather: 0.6 }),
    ],
  },
  {
    id: 'split',
    name: 'Split light',
    pool: { x: -1.3, y: 0.2, width: 2.5, height: 3.2, depth: 1.3 },
    wash: ['#ffffff', '#5c5c5c', 1.3],
    sheen: { kind: 'fall', level: 2.4, floor: 0.04, angle: -6, lip: 0.03, period: 2.8 },
    room: { top: 0.07, horizon: 0.08, bottom: 0.05 },
    panels: () => [
      panel({ at: [-94, 14], size: [84, 100], level: 5, feather: 0.14, fall: [0.8, 0], core: 0.1 }),
      panel({ at: [-160, 30], size: [90, 50], level: 2, feather: 1, fall: [0.9, 0], core: 0 }),
      flag({ at: [80, 0], size: [90, 150], feather: 0.4 }),
      panel({ at: [140, 20], size: [12, 90], level: 3, feather: 0.7 }),
    ],
  },
  {
    id: 'ring',
    name: 'Ring light',
    pool: { x: 0, y: 0.1, width: 2.5, height: 2.5 },
    sheen: { kind: 'ring', level: 2.4, floor: 0.1, angle: 0, lip: 0.025, period: 1 },
    room: { top: 0.3, horizon: 0.24, bottom: 0.2 },
    panels: () => [
      panel({ at: [0, 8], size: [62, 62], level: 3.6, feather: 0.1, round: 1, hole: 0.76, core: 0 }),
      panel({ at: [180, 50], size: [110, 18], level: 1.7, feather: 0.8 }),
      panel({ at: [0, 88], size: [60, 60], level: 0.9, feather: 1 }),
    ],
  },
  {
    id: 'sweep',
    name: 'Gradient sweep',
    sheen: { kind: 'fall', level: 2.3, floor: 0.06, angle: 0, lip: 0.4, period: 2.7 },
    room: { top: 0.34, horizon: 0.1, bottom: 0.12, blend: 1 },
    panels: () => [
      panel({ at: [-66, 10], size: [118, 128], level: 1.9, feather: 0.12, fall: [1, 0], core: 0 }),
      panel({ at: [118, 14], size: [64, 100], level: 1.7, feather: 0.2, fall: [-1, 0], core: 0 }),
      panel({ at: [180, 74], size: [100, 30], level: 1.9, feather: 0.8 }),
    ],
  },
  {
    id: 'horizon',
    name: 'Light tunnel',
    pool: { x: 0, y: 0, width: 5, height: 1.5 },
    sheen: { kind: 'strip', level: 2.6, floor: 0.12, angle: -84, lip: 0.05, period: 1.8 },
    room: { top: 0.12, horizon: 0.05, bottom: 0.16 },
    panels: () => [
      panel({ at: [0, 90], size: [126, 150], level: 1.7, feather: 0.14, core: 0.35 }),
      panel({ at: [-90, 7], size: [150, 3.4], level: 3.4, feather: 0.6, core: 0 }),
      panel({ at: [90, 7], size: [150, 3.4], level: 3.4, feather: 0.6, core: 0 }),
      panel({ at: [180, 7], size: [120, 3.4], level: 3.4, feather: 0.6, core: 0 }),
    ],
  },
  {
    id: 'tubes',
    name: 'Tube grid',
    sheen: { kind: 'strip', level: 3, floor: 0.12, angle: -78, lip: 0.06, period: 0.8 },
    room: { top: 0.1, horizon: 0.24, bottom: 0.14 },
    panels: () =>
      [-52, -34.5, -17, 0.5, 18, 35.5, 53].map((x) =>
        panel({ at: [x < 0 ? -90 : 90, 90 - Math.abs(x)], size: [3.2, 96], level: 10, feather: 0.7, core: 0, spin: 90 }),
      ),
  },
  {
    id: 'gallery',
    name: 'Gallery spots',
    pool: { x: 0, y: 0.5, width: 1.9, height: 1.45, stops: 2, edge: 4 },
    sheen: { kind: 'fall', level: 1.8, floor: 0.12, angle: -60, lip: 0.5, period: 3, color: '#ffe2bd' },
    room: { top: 0.09, horizon: 0.2, bottom: 0.15, horizonColor: '#ffe9d3', bottomColor: '#ffdcb8', topColor: '#ffeede' },
    panels: () =>
      [
        [-64, 48, 1],
        [-26, 60, 0.8],
        [18, 62, 1],
        [58, 46, 0.75],
        [128, 52, 1.1],
        [-138, 50, 1.1],
        [178, 66, 0.9],
      ].map(([azimuth, elevation, k]) =>
        panel({
          at: [azimuth, elevation],
          size: [9, 9],
          level: 34 * k,
          feather: 0.7,
          round: 1,
          core: 0.8,
          color: '#ffe2bd',
        }),
      ),
    lamp: '#ffe6c6',
  },
  {
    id: 'neon',
    name: 'Neon duo',
    wash: ['#ff6fae', '#58b8ff', 1.7],
    vivid: true,
    outline: 1,
    // One wide pink light next to blue: the glass changes from one to the other once.
    sheen: {
      kind: 'strip',
      level: 1.6,
      floor: 0.5,
      angle: -8,
      lip: 0.3,
      period: 8,
      lead: 0.17,
      color: '#ff2f8e',
      floorColor: '#1f8cff',
    },
    room: {
      top: 0.05,
      horizon: 0.06,
      bottom: 0.05,
      topColor: '#7a6cff',
      horizonColor: '#5a55c8',
      bottomColor: '#3a2f7a',
    },
    panels: () => [
      panel({ at: [180, 40], size: [130, 44], level: 1.1, feather: 1, color: '#8f5bff', core: 0.5 }),
      panel({ at: [-96, 10], size: [84, 110], level: 5, feather: 0.4, color: '#ff2f8e', core: 0.4 }),
      panel({ at: [98, 14], size: [84, 110], level: 5, feather: 0.4, color: '#1fa2ff', core: 0.4 }),
      panel({ at: [-76, 10], size: [2.2, 88], level: 9, feather: 1, color: '#ffc4df', core: 0 }),
      panel({ at: [80, 14], size: [2.2, 88], level: 9, feather: 1, color: '#c9f0ff', core: 0 }),
    ],
    lamp: '#a9c9ff',
  },
  {
    id: 'moonlight',
    name: 'Moonlight',
    parallel: true,
    sheen: {
      kind: 'fall',
      level: 0.9,
      floor: 0.05,
      angle: -40,
      lip: 0.4,
      period: 2.9,
      color: '#a9c0ff',
      floorColor: '#7f9fe6',
    },
    room: {
      top: 0.1,
      horizon: 0.06,
      bottom: 0.035,
      topColor: '#7f9fe6',
      horizonColor: '#7288c4',
      bottomColor: '#5b6fae',
      glow: { at: [142, 46], level: 0.8, size: 30, color: '#8fb0ff' },
    },
    panels: () => [
      panel({ at: [142, 46], size: [26, 26], level: 9, feather: 0.5, round: 1, core: 0.4, color: '#c8d9ff' }),
      // The night sky low behind the subject. It draws the outline of a black phone.
      panel({ at: [126, 4], size: [60, 90], level: 2.7, feather: 0.8, core: 0.4, color: '#a9c0ff' }),
      panel({ at: [-126, 4], size: [60, 90], level: 2.8, feather: 0.8, core: 0.4, color: '#8aa6ee' }),
      panel({ at: [180, 14], size: [70, 22], level: 0.8, feather: 0.9, color: '#8aa6ee' }),
    ],
    lamp: '#c0d2ff',
  },
]

export const RIGS: (Setup & LightRig)[] = SETUPS.map((s) => ({ ...s, build: () => studio(room(s.room), ...s.panels()) }))

export const rig = (id: string) => RIGS.find((r) => r.id === id) ?? RIGS[0]
