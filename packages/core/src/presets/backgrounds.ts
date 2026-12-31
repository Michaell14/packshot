import type { Preset } from './types'

export interface BackdropPreset extends Preset {
  /** Palette that suits the look, set together with the preset. The first colour is the base. */
  colors: string[]
  /**
   * Percent of the picture each colour fills, for whoever has to find a colour that can be read on it. Measured: the
   * light in a picture where that colour is white and the others are black.
   */
  shares: number[]
}

/** Every animated backdrop repeats after this many seconds at speed 1, so `speed = k * loop / duration` closes the loop. */
export const BACKDROP_LOOP_SECONDS = 10

export const ANIMATED_PRESETS: BackdropPreset[] = [
  {
    id: 'aurora',
    name: 'Aurora',
    description: 'Curtains of light over a dark sky. Calm and atmospheric behind dark interfaces.',
    colors: ['#04101a', '#12d6a3', '#2f7bff', '#8b5cf6'],
    shares: [81, 15, 4, 0],
  },
  {
    id: 'silk',
    name: 'Silk',
    description: 'Satin in long diagonal folds. Soft and expensive looking, good behind a single device.',
    colors: ['#2a0f14', '#a8324a', '#f0788c', '#ffe1d6'],
    shares: [3, 51, 44, 2],
  },
  {
    id: 'chrome',
    name: 'Liquid chrome',
    description: 'Liquid metal in slow, soft folds behind a black polished floor. Quiet enough for any device.',
    colors: ['#0b0c10', '#4b5468', '#a9b4c9', '#ffd9c2'],
    shares: [20, 59, 9, 12],
  },
  {
    id: 'caustics',
    name: 'Caustics',
    description: 'Sunlight on the floor of a pool. Fresh and bright, suits summer launches.',
    colors: ['#04384d', '#0aa3b8', '#6fe3dc', '#f4fff2'],
    shares: [48, 39, 7, 6],
  },
  {
    id: 'dunes',
    name: 'Dunes',
    description: 'Layered sand hills at dusk with crisp crests and long shadows.',
    colors: ['#3a1f2b', '#a4504a', '#e8935f', '#ffe0b5'],
    shares: [24, 12, 22, 42],
  },
  {
    id: 'horizon',
    name: 'Grid horizon',
    description: 'A fine grid running to a glowing horizon. Technical, good for developer tools.',
    colors: ['#07080f', '#2c4bff', '#7a5cff', '#ffb38a'],
    shares: [84, 2, 10, 4],
  },
  {
    id: 'beams',
    name: 'Beams',
    description: 'Shafts of light through haze from above. Dramatic, suits a reveal.',
    colors: ['#0a0c12', '#5b7cff', '#a9c2ff', '#ffe3c4'],
    shares: [84, 4, 6, 6],
  },
  {
    id: 'halftone',
    name: 'Halftone',
    description: 'A printed dot screen that swells and shrinks. Graphic and flat, good for bold brands.',
    colors: ['#f3ecdf', '#f7d9c4', '#ff7a4d', '#e4312b'],
    shares: [40, 10, 36, 14],
  },
  {
    id: 'ink',
    name: 'Ink in water',
    description: 'Dye sinking in slow billows. Rich and organic, keep the device simple.',
    colors: ['#0a0f1f', '#2447ff', '#8a5bff', '#ff8f6b'],
    shares: [67, 8, 23, 2],
  },
  {
    id: 'blobs',
    name: 'Soft spheres',
    description: 'Large matte spheres drifting out of focus. Friendly and dimensional.',
    colors: ['#dfe3f4', '#8fa2ff', '#ffb3a1', '#ffd98a'],
    shares: [25, 12, 32, 31],
  },
  {
    id: 'fluted',
    name: 'Fluted glass',
    description: 'Reeded glass in front of soft coloured light. Modern and architectural.',
    colors: ['#0c1512', '#1f7a5c', '#8fd6a8', '#fff1c9'],
    shares: [38, 41, 10, 11],
  },
  {
    id: 'paper',
    name: 'Window light',
    description: 'Late sun on a plaster wall with the shadow of a branch. Warm and natural.',
    colors: ['#6f6258', '#a89583', '#f3dcc0', '#fff3e0'],
    shares: [26, 12, 23, 39],
  },
  {
    id: 'stars',
    name: 'Starfield',
    description: 'Slow flight through stars and faint dust. Quiet, leaves room for the device.',
    colors: ['#05060d', '#3d5bd9', '#a06bd6', '#ffc9a3'],
    shares: [94, 2, 4, 0],
  },
  {
    id: 'contours',
    name: 'Contours',
    description: 'A topographic map that slowly shifts. Precise and light, good behind text.',
    colors: ['#f1efe9', '#c9c2b2', '#a08f74', '#d8623a'],
    shares: [83, 1, 13, 3],
  },
  {
    id: 'ripples',
    name: 'Ripples',
    description: 'Drops landing on dark water. Meditative, with movement at the edges.',
    colors: ['#04090c', '#0f3a45', '#5f9ea3', '#e9f3ea'],
    shares: [57, 39, 4, 0],
  },
  {
    id: 'dawn',
    name: 'Orbit dawn',
    description: 'The rim of a planet just before sunrise. A strong stage for a launch.',
    colors: ['#04050a', '#1f4dff', '#7fb0ff', '#ffe6c9'],
    shares: [81, 15, 3, 1],
  },
  {
    id: 'prism',
    name: 'Prism',
    description: 'Slivers of split sunlight on a wall. Bright accents on a calm surface.',
    colors: ['#17181c', '#3b6dff', '#4fe0a0', '#ff6a3d'],
    shares: [83, 9, 4, 4],
  },
  {
    id: 'cutout',
    name: 'Paper cutout',
    description: 'Stacked sheets of coloured paper cut in waves. Playful and tactile.',
    colors: ['#0f2a43', '#1f6f8b', '#f2a65a', '#fbe8c8'],
    shares: [17, 34, 25, 24],
  },
]
