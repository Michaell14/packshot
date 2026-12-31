import type { Template } from './types'

export const PAPER: Template[] = [
  {
    id: 'house-of-cards',
    name: 'House of cards',
    description: 'Seven phones stacked into a house of cards on teal paper, for the one picture people stop at.',
    collection: 'paper',
    category: 'multi',
    kind: 'image',
    tags: ['colour', 'group', 'square'],
    project: {
      canvas: { width: 2000, height: 2000 },
      assets: [
        { id: 'money-owed', kind: 'image', src: 'samples/money-owed.webp', width: 1206, height: 2622 },
        { id: 'seating-plan', kind: 'image', src: 'samples/seating-plan.webp', width: 1206, height: 2622 },
        { id: 'word-journey', kind: 'image', src: 'samples/word-journey.webp', width: 1206, height: 2622 },
      ],
      shots: [
        {
          id: 'main',
          // The three screens that show come first, so they are the first to get somebody's pictures.
          devices: [
            {
              id: 'right',
              model: 'iphone-17',
              finish: 'white',
              position: [0.808, 0.723, 0],
              rotation: [-17, 90, 0],
              screen: { assetId: 'money-owed' },
            },
            {
              id: 'top',
              model: 'iphone-17',
              finish: 'white',
              position: [0.297, 2.257, 0],
              rotation: [-15.1, 90, 0],
              screen: { assetId: 'seating-plan' },
            },
            {
              id: 'left',
              model: 'iphone-17',
              finish: 'white',
              position: [-0.261, 0.723, 0],
              rotation: [-17, 90, 0],
              screen: { assetId: 'word-journey' },
            },
            {
              id: 'deck',
              model: 'iphone-17',
              finish: 'white',
              position: [0, 1.503, 0],
              // It rests on its camera at one end, so it lies a little askew.
              rotation: [-88.1, 90, 0],
              screen: { assetId: 'money-owed' },
            },
            {
              id: 'right-back',
              model: 'iphone-17',
              finish: 'white',
              position: [0.261, 0.723, 0],
              rotation: [-17, -90, 0],
              screen: { assetId: 'seating-plan' },
            },
            {
              id: 'left-back',
              model: 'iphone-17',
              finish: 'white',
              position: [-0.808, 0.723, 0],
              rotation: [-17, -90, 0],
              screen: { assetId: 'word-journey' },
            },
            {
              id: 'top-back',
              model: 'iphone-17',
              finish: 'white',
              position: [-0.25, 2.275, 0],
              rotation: [-18.9, -90, 0],
              screen: { assetId: 'money-owed' },
            },
          ],
          camera: { yaw: 50, pitch: 15, zoom: 0.475, lens: 60, panX: -0.93, panY: 0.72 },
          background: { color: '#1fb6a6' },
          lighting: { rig: 'sunlight', key: { azimuth: 200, elevation: 28, softness: 0.08 } },
          set: { id: 'cyclorama', color: '#1fb6a6' },
        },
      ],
    },
  },
  {
    id: 'plaster-cast',
    name: 'Plaster cast',
    description: 'A laptop cast in white plaster under a low lamp, so the only colour is on the screen, for websites.',
    collection: 'paper',
    category: 'laptop',
    kind: 'image',
    tags: ['clay', 'graphic', 'website'],
    project: {
      canvas: { width: 1920, height: 1200 },
      assets: [{ id: 'power-year', kind: 'image', src: 'samples/power-year.webp', width: 3024, height: 1964 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'laptop',
              model: 'macbook-pro-14',
              look: 'clay',
              clayColor: '#f3efe8',
              screen: { assetId: 'power-year', reflection: 0.3, glow: 1 },
            },
          ],
          camera: { yaw: 34, pitch: 23, zoom: 1.1, lens: 100, panX: 0.05 },
          background: { color: '#a9a59e' },
          // Low enough for every key to throw a shadow of its own.
          lighting: { ambient: 0.8, key: { azimuth: -78, elevation: 16, intensity: 4, softness: 0.05 } },
          set: { id: 'cyclorama', color: '#a9a59e' },
        },
      ],
    },
  },
  {
    id: 'yellow-sheet',
    name: 'Yellow sheet',
    description:
      'A phone on paper as yellow as its screen, through a long lens, so the words look printed on the sheet.',
    collection: 'paper',
    category: 'phone',
    kind: 'image',
    tags: ['colour', 'light', 'soft focus'],
    project: {
      canvas: { width: 1920, height: 1440 },
      assets: [
        { id: 'spending-letter', kind: 'image', src: 'samples/spending-letter.webp', width: 1206, height: 2622 },
      ],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'phone',
              model: 'iphone-17-pro',
              finish: 'deep-blue',
              rotation: [-90, 12, 0],
              screen: { assetId: 'spending-letter' },
            },
          ],
          camera: { pitch: 30, zoom: 1.5, lens: 150, panZ: 0.06 },
          focus: { enabled: true, strength: 2.8, target: 'point', deviceId: 'phone', point: [0, 0.34, 0.05] },
          background: { color: '#fae7a2' },
          lighting: {
            rig: 'sunlight',
            ambient: 1.6,
            key: { azimuth: -110, elevation: 27, intensity: 2.6, softness: 0.05 },
            // Shade on yellow paper is a deeper yellow. Grey would turn it to khaki.
            shadow: { color: '#a8842a' },
          },
          set: { id: 'cyclorama', color: '#fae7a2' },
        },
      ],
    },
  },
  {
    id: 'bottle-green',
    name: 'Bottle green',
    description: 'A phone seen from straight above, hovering over dark green paper, for a portrait post.',
    collection: 'paper',
    category: 'phone',
    kind: 'image',
    tags: ['colour', 'overhead', 'portrait'],
    project: {
      canvas: { width: 1600, height: 2000 },
      assets: [{ id: 'climb-log', kind: 'image', src: 'samples/climb-log.webp', width: 1206, height: 2622 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'phone',
              model: 'pixel-10-pro',
              finish: 'porcelain',
              rotation: [-90, 16, 0],
              screen: { assetId: 'climb-log' },
            },
          ],
          camera: { pitch: 89.9, zoom: 1.12, lens: 70 },
          background: { color: '#1f4a37' },
          lighting: { rig: 'sunlight', key: { azimuth: -135, elevation: 46, softness: 0.1 } },
          set: { id: 'cyclorama', color: '#1f4a37', gap: 0.5 },
        },
      ],
    },
  },
  {
    id: 'red-booklet',
    name: 'Red booklet',
    description: 'A foldable lying open on red linen like the pattern book of a weaver, for drawings and wide screens.',
    collection: 'paper',
    category: 'phone',
    kind: 'image',
    tags: ['colour', 'foldable'],
    project: {
      canvas: { width: 2100, height: 1400 },
      assets: [{ id: 'weaving-draft', kind: 'image', src: 'samples/weaving-draft.webp', width: 2064, height: 2752 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'foldable',
              model: 'iphone-duo',
              finish: 'star-white',
              rotation: [-90, 0, 0],
              pose: { unfold: 0.78 },
              // Just past the status bar of the tablet it was drawn for.
              screen: { assetId: 'weaving-draft', scroll: 0.055, reflection: 0.4 },
            },
          ],
          camera: { yaw: 25, pitch: 50, zoom: 1.16, lens: 85 },
          background: { color: '#c22b1a' },
          lighting: { key: { azimuth: -78, elevation: 24, intensity: 3, softness: 0.06 } },
          set: { id: 'floor', surface: 'linen', color: '#c22b1a', scale: 2 },
        },
      ],
    },
  },
  {
    id: 'class-photo',
    name: 'Class photo',
    description:
      'Seven phones on blue steps like a school photograph, one leaning on its neighbour, for many screens at once.',
    collection: 'paper',
    category: 'multi',
    kind: 'image',
    tags: ['colour', 'group'],
    project: {
      canvas: { width: 2400, height: 1600 },
      assets: [
        { id: 'parcel-wall', kind: 'image', src: 'samples/parcel-wall.webp', width: 1206, height: 2622 },
        { id: 'climb-log', kind: 'image', src: 'samples/climb-log.webp', width: 1206, height: 2622 },
        { id: 'spending-letter', kind: 'image', src: 'samples/spending-letter.webp', width: 1206, height: 2622 },
        { id: 'night-roster', kind: 'image', src: 'samples/night-roster.webp', width: 1206, height: 2622 },
        { id: 'tide-chart', kind: 'image', src: 'samples/tide-chart.webp', width: 1206, height: 2622 },
        { id: 'night-train', kind: 'image', src: 'samples/night-train.webp', width: 1206, height: 2622 },
        { id: 'word-journey', kind: 'image', src: 'samples/word-journey.webp', width: 1206, height: 2622 },
      ],
      shots: [
        {
          id: 'main',
          // Nobody in a class stands quite straight.
          devices: [
            {
              id: 'front',
              model: 'iphone-17',
              finish: 'black',
              position: [0.18, 0, 0],
              // It leans on its neighbour, as somebody always does.
              rotation: [0, 4, -6],
              screen: { assetId: 'parcel-wall' },
            },
            {
              id: 'front-left',
              model: 'iphone-17',
              finish: 'black',
              position: [-1.05, 0, 0],
              rotation: [0, -8, 0],
              screen: { assetId: 'climb-log' },
            },
            {
              id: 'front-right',
              model: 'iphone-17',
              finish: 'black',
              position: [1, 0, 0],
              rotation: [0, -10, 2],
              screen: { assetId: 'spending-letter' },
            },
            {
              id: 'back-left',
              model: 'iphone-17',
              finish: 'black',
              position: [-0.58, 0.51, -1.95],
              rotation: [0, -5, 0],
              screen: { assetId: 'night-roster' },
            },
            {
              id: 'back-right',
              model: 'iphone-17',
              finish: 'black',
              position: [0.5, 0.51, -1.95],
              rotation: [0, 9, 0],
              screen: { assetId: 'tide-chart' },
            },
            {
              id: 'far-left',
              model: 'iphone-17',
              finish: 'black',
              position: [-1.62, 0.51, -1.95],
              rotation: [0, 10, 0],
              screen: { assetId: 'word-journey' },
            },
            {
              id: 'far-right',
              model: 'iphone-17',
              finish: 'black',
              position: [1.6, 0.51, -1.95],
              rotation: [0, -6, 0],
              screen: { assetId: 'night-train' },
            },
          ],
          camera: { yaw: -6, pitch: 17, zoom: 0.58, lens: 120, panX: -0.03, panY: 0.4, panZ: -0.9 },
          background: { color: '#a9c6ea' },
          lighting: { key: { azimuth: -58, elevation: 28, intensity: 2.6, softness: 0.08 } },
          // The height of a step is what lifts the back row.
          set: { id: 'steps', surface: 'plaster', color: '#7ea6d6', scale: 0.85 },
        },
      ],
    },
  },
  {
    id: 'grey-cloth',
    name: 'Grey cloth',
    description:
      'A phone at rest on heavy cloth in the warm grey of its screen, for brands that would rather be quiet.',
    collection: 'paper',
    category: 'phone',
    kind: 'image',
    tags: ['neutral', 'light', 'portrait'],
    project: {
      canvas: { width: 1600, height: 2000 },
      assets: [
        {
          id: 'hearing-focus',
          kind: 'video',
          src: 'samples/hearing-focus.mp4',
          width: 1206,
          height: 2622,
          duration: 6,
        },
      ],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'phone',
              model: 'iphone-17-pro',
              finish: 'silver',
              rotation: [-90, -12, 0],
              screen: { assetId: 'hearing-focus' },
            },
          ],
          camera: { yaw: 8, pitch: 62, zoom: 1.12, lens: 85 },
          background: { color: '#d8cfc3' },
          // Low across the folds, so each one has a lit and a dark side.
          lighting: { key: { azimuth: -98, elevation: 15, intensity: 3.6, softness: 0.12 } },
          set: { id: 'fabric', color: '#d8cfc3', scale: 0.5, rotation: 70 },
        },
      ],
    },
  },
]
