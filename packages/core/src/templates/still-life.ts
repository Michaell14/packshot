import type { Template } from './types'

export const STILL_LIFE: Template[] = [
  {
    id: 'madder-steps',
    name: 'Madder steps',
    description:
      'A tablet standing square on red plaster steps against pale green, for a flat and graphic square post.',
    collection: 'still-life',
    category: 'tablet',
    kind: 'image',
    tags: ['colour', 'graphic', 'square'],
    project: {
      canvas: { width: 1600, height: 1600 },
      assets: [{ id: 'weaving-draft', kind: 'image', src: 'samples/weaving-draft.webp', width: 2064, height: 2752 }],
      shots: [
        {
          id: 'main',
          devices: [
            { id: 'tablet', model: 'ipad-pro-13', finish: 'space-black', screen: { assetId: 'weaving-draft' } },
          ],
          camera: { pitch: 9, zoom: 0.9, lens: 135, panY: -0.09 },
          background: { color: '#c4dccd' },
          lighting: { rig: 'sunlight', key: { azimuth: -58, elevation: 36, intensity: 2.6, softness: 0.05 } },
          // Wide enough to run out of the frame on both sides.
          set: { id: 'steps', surface: 'plaster', color: '#b8321f', scale: 1.12 },
        },
      ],
    },
  },
  {
    id: 'first-snow',
    name: 'First snow',
    description: 'An orange phone on its side in fresh snow under a cold blue sky, for maps, games and wide screens.',
    collection: 'still-life',
    category: 'phone',
    kind: 'image',
    tags: ['landscape phone', 'light', 'snow'],
    project: {
      canvas: { width: 2100, height: 1400 },
      assets: [{ id: 'last-lift', kind: 'image', src: 'samples/last-lift.webp', width: 2622, height: 1206 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'phone',
              model: 'iphone-17-pro',
              finish: 'cosmic-orange',
              orientation: 'landscape',
              rotation: [-8, 0, 0],
              screen: { assetId: 'last-lift' },
            },
          ],
          // The slope is in the camera, so the phone lies in the snow with its whole side.
          camera: { yaw: -16, pitch: 7, roll: 3.5, zoom: 1.24, lens: 85, panY: 0.1 },
          background: {
            type: 'gradient',
            gradient: {
              stops: [
                { color: '#4f84c9', pos: 0 },
                { color: '#bcd3ee', pos: 0.36 },
                { color: '#f0dfe4', pos: 0.6 },
              ],
            },
          },
          lighting: { rig: 'sunlight', key: { azimuth: -75, elevation: 12, intensity: 3, softness: 0.05 } },
          // Dunes in white plaster are drifts of snow.
          set: { id: 'dunes', surface: 'plaster', color: '#f2f6fc' },
        },
      ],
    },
  },
  {
    id: 'field-kit',
    name: 'Field kit',
    description: 'A laptop on a grey boulder against ochre with room for a title on the right, for link previews.',
    collection: 'still-life',
    category: 'laptop',
    kind: 'image',
    tags: ['stone', 'link preview', 'copy space'],
    project: {
      canvas: { width: 2400, height: 1260 },
      assets: [{ id: 'field-mixer', kind: 'image', src: 'samples/field-mixer.webp', width: 3024, height: 1964 }],
      shots: [
        {
          id: 'main',
          devices: [
            { id: 'laptop', model: 'macbook-air-13', finish: 'midnight', screen: { assetId: 'field-mixer' } },
          ],
          camera: { yaw: -26, pitch: 8, zoom: 1.02, lens: 85, panX: 0.44, panY: -0.1 },
          background: { color: '#d8a83c' },
          lighting: { rig: 'softbox', key: { azimuth: -66, elevation: 30, intensity: 3, softness: 0.08 } },
          set: { id: 'rock' },
        },
      ],
    },
  },
  {
    id: 'green-arch',
    name: 'Green arch',
    description: 'A phone under two plaster arches in one deep green, for calm products and evening moods.',
    collection: 'still-life',
    category: 'phone',
    kind: 'image',
    tags: ['colour', 'dark', 'portrait'],
    project: {
      canvas: { width: 1600, height: 2000 },
      assets: [{ id: 'night-train', kind: 'image', src: 'samples/night-train.webp', width: 1206, height: 2622 }],
      shots: [
        {
          id: 'main',
          devices: [
            { id: 'phone', model: 'iphone-18-pro', finish: 'burgundy', screen: { assetId: 'night-train' } },
          ],
          camera: { yaw: -14, pitch: 7, zoom: 1.02, lens: 85, panY: 0.09 },
          background: { color: '#2f5a49' },
          lighting: { rig: 'split', key: { azimuth: -76, elevation: 30, intensity: 3, softness: 0.12 } },
          set: { id: 'arch', surface: 'plaster', color: '#2f5a49' },
        },
      ],
    },
  },
  {
    id: 'before-sunrise',
    name: 'Before sunrise',
    description:
      'The camera backs away from a phone at the waterline while day breaks behind it, for a quiet opening shot.',
    collection: 'still-life',
    category: 'phone',
    kind: 'video',
    poster: 6.6,
    tags: ['dark', 'water', 'copy space'],
    project: {
      canvas: { width: 1920, height: 1080 },
      assets: [{ id: 'word-journey', kind: 'image', src: 'samples/word-journey.webp', width: 1206, height: 2622 }],
      shots: [
        {
          id: 'main',
          duration: 7,
          devices: [
            { id: 'phone', model: 'iphone-18-pro', finish: 'silver', screen: { assetId: 'word-journey' } },
          ],
          // Pitch and lens stay as they are: they put the horizon of the water on the one in the backdrop.
          camera: { yaw: -18, pitch: -5, zoom: 0.93, lens: 70, panX: 0.56 },
          background: {
            type: 'gradient',
            gradient: {
              stops: [
                { color: '#070c1f', pos: 0 },
                { color: '#132350', pos: 0.42 },
                { color: '#3b5f9c', pos: 0.645 },
                { color: '#f2a98a', pos: 0.728 },
                { color: '#ffd9ae', pos: 0.75 },
                { color: '#7a6474', pos: 0.765 },
                { color: '#0b1424', pos: 1 },
              ],
            },
          },
          lighting: {
            rig: 'moonlight',
            key: { azimuth: -104, elevation: 14, intensity: 3, softness: 0.3, color: '#ffc3a0' },
          },
          set: { id: 'water', color: '#0d1626' },
          tracks: {
            'camera.yaw': [
              { t: 0.3, v: 22, ease: [0.45, 0, 0.2, 1] },
              { t: 6.3, v: -18 },
            ],
            'camera.zoom': [
              { t: 0.3, v: 1.75, ease: [0.45, 0, 0.2, 1] },
              { t: 6.3, v: 0.93 },
            ],
            'camera.panX': [
              { t: 0.3, v: 0.04, ease: [0.45, 0, 0.2, 1] },
              { t: 6.3, v: 0.56 },
            ],
            'camera.panY': [
              { t: 0.3, v: -0.34, ease: [0.45, 0, 0.2, 1] },
              { t: 6.3, v: 0 },
            ],
            'background.gradient.stops.0.color': [
              { t: 0.3, v: '#04060f', ease: [0.4, 0, 0.6, 1] },
              { t: 6, v: '#070c1f' },
            ],
            'background.gradient.stops.1.color': [
              { t: 0.3, v: '#080f26', ease: [0.4, 0, 0.6, 1] },
              { t: 6, v: '#132350' },
            ],
            'background.gradient.stops.2.color': [
              { t: 0.3, v: '#101d3f', ease: [0.4, 0, 0.6, 1] },
              { t: 6, v: '#3b5f9c' },
            ],
            'background.gradient.stops.3.color': [
              { t: 0.3, v: '#2b3057', ease: [0.4, 0, 0.6, 1] },
              { t: 6, v: '#f2a98a' },
            ],
            'background.gradient.stops.4.color': [
              { t: 0.3, v: '#5a4a63', ease: [0.4, 0, 0.6, 1] },
              { t: 6, v: '#ffd9ae' },
            ],
            'background.gradient.stops.5.color': [
              { t: 0.3, v: '#1f2238', ease: [0.4, 0, 0.6, 1] },
              { t: 6, v: '#7a6474' },
            ],
            'background.gradient.stops.6.color': [
              { t: 0.3, v: '#050912', ease: [0.4, 0, 0.6, 1] },
              { t: 6, v: '#0b1424' },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'sand-and-sky',
    name: 'Sand and sky',
    description:
      'A phone in rippled sand throws one long shadow at the camera, for a story with the sky left for words.',
    collection: 'still-life',
    category: 'phone',
    kind: 'image',
    tags: ['warm', 'story', 'copy space'],
    project: {
      canvas: { width: 1080, height: 1920 },
      assets: [{ id: 'tide-chart', kind: 'image', src: 'samples/tide-chart.webp', width: 1206, height: 2622 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'phone',
              model: 'iphone-17-pro',
              finish: 'deep-blue',
              rotation: [-7, 0, 0],
              screen: { assetId: 'tide-chart' },
            },
          ],
          camera: { yaw: -24, pitch: 11, roll: -2.5, zoom: 1.2, lens: 50, panY: 0.3 },
          background: {
            type: 'gradient',
            gradient: {
              stops: [
                { color: '#6f95d8', pos: 0 },
                { color: '#f7dfb4', pos: 0.7 },
              ],
            },
          },
          lighting: {
            rig: 'sunlight',
            key: { azimuth: -152, elevation: 12, intensity: 5, softness: 0.04, color: '#ffe2b8' },
          },
          set: { id: 'dunes' },
        },
      ],
    },
  },
  {
    id: 'slate-stack',
    name: 'Slate stack',
    description:
      'A phone and a watch on stacked slate, black and white with one yellow, for an app that lives on both.',
    collection: 'still-life',
    category: 'multi',
    kind: 'image',
    tags: ['stone', 'group', 'graphic'],
    project: {
      canvas: { width: 2000, height: 1600 },
      assets: [
        { id: 'money-owed', kind: 'image', src: 'samples/money-owed.webp', width: 1206, height: 2622 },
        { id: 'owed-watch', kind: 'image', src: 'samples/owed-watch.webp', width: 422, height: 514 },
      ],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'phone',
              model: 'iphone-17-pro',
              finish: 'silver',
              rotation: [0, 14, 0],
              screen: { assetId: 'money-owed' },
            },
            {
              id: 'watch',
              model: 'apple-watch-ultra-3',
              finish: 'black-ocean',
              position: [0.86, 0, 0.14],
              grounded: true,
              screen: { assetId: 'owed-watch' },
            },
          ],
          camera: { yaw: 14, pitch: 13, zoom: 0.8, lens: 85, panX: 0.38, panY: -0.2 },
          background: { color: '#c9ccce' },
          // From behind and low. It splits the edges of the stone, and the shadow of the phone reaches the watch.
          lighting: {
            rig: 'sunlight',
            key: { azimuth: -114, elevation: 21, intensity: 13, softness: 0.03 },
            shadow: { opacity: 0.8 },
          },
          set: { id: 'slabs', surface: 'slate' },
        },
      ],
    },
  },
]
