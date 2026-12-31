import type { Template } from './types'

export const WORKPLACE: Template[] = [
  {
    id: 'turn-the-dial',
    name: 'Turn the dial',
    description:
      'Starts close on one corner of the screen and pulls back to a laptop on a desk, for screen recordings.',
    collection: 'workplace',
    category: 'laptop',
    kind: 'video',
    poster: 6,
    tags: ['macro', 'recording'],
    project: {
      canvas: { width: 1920, height: 1080 },
      assets: [
        { id: 'type-morph', kind: 'video', src: 'samples/type-morph.mp4', width: 1920, height: 1248, duration: 6 },
      ],
      shots: [
        {
          id: 'main',
          duration: 7,
          devices: [
            {
              id: 'laptop',
              model: 'macbook-pro-16',
              finish: 'silver',
              screen: { assetId: 'type-morph', reflection: 0.2 },
            },
          ],
          camera: { yaw: -14, pitch: 8, zoom: 1.32, lens: 85, panX: 0.06, panY: -0.05, panZ: -0.4 },
          focus: { enabled: true, strength: 2 },
          lighting: {
            rig: 'window',
            brightness: 120,
            key: { azimuth: -72, elevation: 34, intensity: 2.4, softness: 0.18 },
          },
          set: { id: 'desk', surface: 'oak' },
          tracks: {
            'camera.yaw': [
              { t: 0, v: -36, ease: [0.4, 0.12, 0.6, 0.88] },
              { t: 2.5, v: -28, ease: [0.5, 0, 0.12, 1] },
              { t: 5.6, v: -14 },
            ],
            'camera.pitch': [
              { t: 0, v: 24 },
              { t: 2.5, v: 24, ease: [0.5, 0, 0.12, 1] },
              { t: 5.6, v: 8 },
            ],
            'camera.zoom': [
              { t: 0, v: 7, ease: [0.4, 0.12, 0.6, 0.88] },
              { t: 2.5, v: 7.6, ease: [0.457, -0.024, 0.131, 0.86] },
              { t: 5.6, v: 1.32 },
            ],
            'camera.panX': [
              { t: 0, v: -0.42, ease: [0.4, 0.12, 0.6, 0.88] },
              { t: 2.5, v: -0.22, ease: [0.56, 0, 0.25, 0.91] },
              { t: 5.6, v: 0.06 },
            ],
            'camera.panY': [
              { t: 0, v: -0.25 },
              { t: 2.5, v: -0.25, ease: [0.56, 0, 0.25, 0.91] },
              { t: 5.6, v: -0.05 },
            ],
            'focus.strength': [
              { t: 0, v: 9 },
              { t: 2.5, v: 9, ease: [0.5, 0, 0.12, 1] },
              { t: 5.6, v: 2 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'sorting-office',
    name: 'Sorting office',
    description:
      'One click up close, and the camera pulls back from a display on a wall in the colour of its screen, for tools at work.',
    collection: 'workplace',
    category: 'display',
    kind: 'video',
    poster: 3.2,
    tags: ['colour', 'graphic', 'recording'],
    project: {
      canvas: { width: 1920, height: 1200 },
      assets: [
        { id: 'letter-sort', kind: 'video', src: 'samples/letter-sort.mp4', width: 1920, height: 1248, duration: 6 },
      ],
      shots: [
        {
          id: 'main',
          duration: 5.6,
          devices: [
            {
              id: 'display',
              model: 'studio-display',
              // The recording is less wide than the display. The bars beside it have its colour, so nobody sees where it ends.
              screen: {
                assetId: 'letter-sort',
                zoom: 0.8654,
                background: '#45cd82',
                videoStart: 1.6,
                videoLoop: false,
                reflection: 0.4,
              },
            },
          ],
          camera: { yaw: -14, pitch: 6, zoom: 1.4, lens: 100, panY: -0.03 },
          background: { color: '#45cd82' },
          lighting: { key: { azimuth: -58, elevation: 30, intensity: 2.6, softness: 0.1 } },
          set: { id: 'cyclorama', color: '#45cd82' },
          tracks: {
            'camera.zoom': [
              { t: 0, v: 5.4, ease: 'linear' },
              { t: 1, v: 5.8, ease: [0.42, 0.05, 0.15, 1] },
              { t: 3.8, v: 1.4 },
            ],
            'camera.yaw': [
              { t: 0, v: 34, ease: 'linear' },
              { t: 1, v: 31, ease: [0.4, 0.05, 0.25, 1] },
              { t: 4, v: -14 },
            ],
            'camera.pitch': [
              { t: 1, v: 12, ease: [0.4, 0, 0.25, 1] },
              { t: 4, v: 6 },
            ],
            'camera.panX': [
              { t: 1, v: 0.52, ease: [0.42, 0, 0.25, 1] },
              { t: 3.8, v: 0 },
            ],
            'camera.panY': [
              { t: 1, v: 0.42, ease: [0.42, 0, 0.25, 1] },
              { t: 3.8, v: -0.03 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'picture-shelf',
    name: 'Picture shelf',
    description: 'A browser window leans on an oak shelf like a framed picture, for landing pages and portfolios.',
    collection: 'workplace',
    category: 'flat',
    kind: 'image',
    tags: ['daylight', 'website', 'square'],
    project: {
      canvas: { width: 1600, height: 1600 },
      assets: [{ id: 'calm-site', kind: 'image', src: 'samples/calm-site.webp', width: 3024, height: 1964 }],
      shots: [
        {
          id: 'main',
          devices: [{ id: 'window', model: 'browser', rotation: [-8, 0, 0], screen: { assetId: 'calm-site', scroll: 0.5 } }],
          camera: { yaw: -20, pitch: 5, zoom: 1.04, lens: 70, panY: -0.06 },
          background: { color: '#f3c23c' },
          lighting: {
            rig: 'sunlight',
            key: { azimuth: -62, elevation: 30, intensity: 3, softness: 0.04 },
            // Shade on a yellow wall is orange. Grey would turn it to olive.
            shadow: { color: '#b0660c' },
          },
          set: { id: 'shelf', surface: 'oak' },
        },
      ],
    },
  },
  {
    id: 'four-sizes',
    name: 'Four sizes',
    description: 'One horizon runs through a display, a laptop, a tablet and a phone, for responsive websites.',
    collection: 'workplace',
    category: 'multi',
    kind: 'image',
    tags: ['colour', 'group', 'website'],
    project: {
      canvas: { width: 2400, height: 1350 },
      assets: [
        { id: 'sail-freight', kind: 'image', src: 'samples/sail-freight.webp', width: 2880, height: 10000 },
        { id: 'sail-freight-display', kind: 'image', src: 'samples/sail-freight.webp', width: 2880, height: 10000 },
        { id: 'sail-freight-tablet', kind: 'image', src: 'samples/sail-freight.webp', width: 2880, height: 10000 },
        { id: 'sail-freight-phone', kind: 'image', src: 'samples/sail-freight.webp', width: 2880, height: 10000 },
      ],
      shots: [
        {
          id: 'main',
          // On one table the waterline is as high above the ground on every screen, and the camera is at that height. So
          // near and far ones line up, and the table ends where the sea does.
          devices: [
            {
              id: 'laptop',
              model: 'macbook-air-13',
              finish: 'silver',
              rotation: [0, 8, 0],
              screen: { assetId: 'sail-freight', scroll: 0.1798 },
            },
            {
              id: 'display',
              // A television made as small as a monitor, because its feet are low.
              model: 'tv',
              position: [2, 0, -1.41],
              scale: 0.42,
              grounded: true,
              screen: { assetId: 'sail-freight-display', scroll: 0.1426, zoom: 1.18, offsetX: 0.09 },
            },
            {
              id: 'tablet',
              model: 'ipad-air-11',
              finish: 'starlight',
              position: [4.1, 0, 0.12],
              rotation: [0, -10, 0],
              grounded: true,
              screen: { assetId: 'sail-freight-tablet', scroll: 0.0342 },
            },
            {
              id: 'phone',
              model: 'iphone-17-pro',
              finish: 'silver',
              position: [4.7, 0, 1.71],
              rotation: [0, -14, 0],
              grounded: true,
              screen: { assetId: 'sail-freight-phone', scroll: 0.4271 },
            },
          ],
          camera: { zoom: 0.9, lens: 35, panX: 0.86, panY: 0.206 },
          background: {
            type: 'gradient',
            gradient: {
              kind: 'linear',
              stops: [
                { color: '#ffeed6', pos: 0.5 },
                { color: '#36b3a4', pos: 0.5 },
              ],
            },
          },
          lighting: { key: { azimuth: -50, elevation: 40, softness: 0.25 }, shadow: { opacity: 0.45 } },
          set: { id: 'cyclorama', color: '#36b3a4' },
        },
      ],
    },
  },
  {
    id: 'bakery-counter',
    name: 'Bakery counter',
    description: 'A tablet flat on floury linen in the first sun through a shop window, for boards, menus and drawings.',
    collection: 'workplace',
    category: 'tablet',
    kind: 'image',
    tags: ['daylight', 'overhead', 'portrait'],
    project: {
      canvas: { width: 1600, height: 2000 },
      assets: [{ id: 'bakery-board', kind: 'image', src: 'samples/bakery-board.webp', width: 2064, height: 2752 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'tablet',
              model: 'ipad-air-13',
              finish: 'starlight',
              rotation: [-90, 0, 0],
              screen: { assetId: 'bakery-board' },
            },
          ],
          camera: { yaw: 14, pitch: 74, zoom: 1.12, lens: 70, panX: 0, panZ: 0.08 },
          background: { color: '#ecdeca' },
          lighting: {
            rig: 'sunlight',
            ambient: 0.8,
            key: { azimuth: -64, elevation: 30, intensity: 3.4, softness: 0.05, color: '#ffeedd' },
            gobo: { pattern: 'window', scale: 1.8, softness: 0.1 },
          },
          set: { id: 'floor', surface: 'linen', color: '#ecdccb' },
        },
      ],
    },
  },
]
