import type { Template } from './types'

export const CLOSE: Template[] = [
  {
    id: 'thin-edge',
    name: 'Thin edge',
    description: 'The last warm light runs down the side of a very thin phone in the blue hour, for dark interfaces.',
    collection: 'close',
    category: 'phone',
    kind: 'image',
    tags: ['macro', 'dark', 'story'],
    project: {
      canvas: { width: 1080, height: 1920 },
      assets: [{ id: 'night-roster', kind: 'image', src: 'samples/night-roster.webp', width: 1206, height: 2622 }],
      shots: [
        {
          id: 'main',
          devices: [{ id: 'phone', model: 'iphone-air', finish: 'sky-blue', screen: { assetId: 'night-roster' } }],
          camera: { yaw: -63, pitch: 15, roll: -19, zoom: 2.45, lens: 135, panX: -0.05, panY: 0.38 },
          focus: { enabled: true, strength: 5 },
          background: {
            type: 'gradient',
            gradient: {
              kind: 'radial',
              centerX: 0.1,
              centerY: 0.65,
              stops: [
                { color: '#2b4ab8', pos: 0 },
                { color: '#070d2b', pos: 1 },
              ],
            },
          },
          lighting: {
            rig: 'golden',
            rotation: -45,
            key: { azimuth: -100, elevation: 10, intensity: 1.6 },
          },
        },
      ],
    },
  },
  {
    id: 'crown',
    name: 'Crown',
    description: 'A watch from the side, close enough to count the teeth of its crown, for one big number.',
    collection: 'close',
    category: 'watch',
    kind: 'image',
    tags: ['macro', 'colour'],
    project: {
      canvas: { width: 2100, height: 1400 },
      assets: [{ id: 'hang-timer', kind: 'image', src: 'samples/hang-timer.webp', width: 422, height: 514 }],
      shots: [
        {
          id: 'main',
          devices: [
            { id: 'watch', model: 'apple-watch-ultra-3', finish: 'natural-ocean', screen: { assetId: 'hang-timer' } },
          ],
          camera: { yaw: 46, pitch: 14, zoom: 2.1, lens: 100, panX: 0.32, panY: 0.03, panZ: 0.1 },
          focus: { enabled: true, strength: 5, target: 'point', deviceId: 'watch', point: [0.22, 0.06, -0.08] },
          background: { color: '#e8501e' },
          lighting: { key: { azimuth: 78, elevation: 34, intensity: 2.6, softness: 0.12 } },
        },
      ],
    },
  },
  {
    id: 'bird-macro',
    name: 'Down to the pixels',
    description: 'The camera circles a dark phone and drops onto the screen as focus slides across, for fine detail.',
    collection: 'close',
    category: 'phone',
    kind: 'video',
    poster: 6,
    tags: ['macro', 'dark', 'focus pull'],
    project: {
      canvas: { width: 1920, height: 1080 },
      assets: [{ id: 'bird-listener', kind: 'image', src: 'samples/bird-listener.webp', width: 1206, height: 2622 }],
      shots: [
        {
          id: 'main',
          duration: 6.4,
          devices: [
            {
              id: 'phone',
              model: 'iphone-18-pro',
              finish: 'burgundy',
              screen: { assetId: 'bird-listener', reflection: 0.25 },
            },
          ],
          camera: { yaw: -42, pitch: 14, zoom: 4.6, lens: 85, panX: -0.06, panY: 0.36 },
          focus: { enabled: true, strength: 6, target: 'point', deviceId: 'phone', point: [-0.2, 0.31, 0.044] },
          background: {
            type: 'gradient',
            gradient: {
              kind: 'radial',
              centerY: 0.6,
              stops: [
                { color: '#232a3d', pos: 0 },
                { color: '#0a0b10', pos: 1 },
              ],
            },
          },
          lighting: { rig: 'strips' },
          tracks: {
            'camera.yaw': [
              { t: 0.3, v: 54, ease: [0.45, 0, 0.2, 1] },
              { t: 5.7, v: -42 },
            ],
            'camera.pitch': [
              { t: 0.3, v: 4, ease: [0.45, 0, 0.2, 1] },
              { t: 5.7, v: 14 },
            ],
            'camera.zoom': [
              { t: 0.3, v: 1.8, ease: [0.5, 0.02, 0.3, 1] },
              { t: 5.7, v: 4.6 },
            ],
            'camera.panX': [
              { t: 0.3, v: 0, ease: [0.45, 0, 0.2, 1] },
              { t: 5.7, v: -0.06 },
            ],
            'camera.panY': [
              { t: 0.3, v: 0.24, ease: [0.45, 0, 0.2, 1] },
              { t: 5.7, v: 0.36 },
            ],
            // From the goldcrest on the right to the blackbird on the left.
            'focus.point.0': [
              { t: 3, v: 0.16, ease: [0.5, 0, 0.3, 1] },
              { t: 5.5, v: -0.2 },
            ],
            'focus.point.1': [
              { t: 3, v: 0.22, ease: [0.5, 0, 0.3, 1] },
              { t: 5.5, v: 0.31 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'both-sides',
    name: 'Both sides',
    description: 'The back of a burgundy phone in front of its screen, lenses and all, for a launch or a store page.',
    collection: 'close',
    category: 'phone',
    kind: 'image',
    tags: ['macro', 'colour', 'portrait'],
    project: {
      canvas: { width: 1600, height: 2000 },
      assets: [{ id: 'seating-plan', kind: 'image', src: 'samples/seating-plan.webp', width: 1206, height: 2622 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'front',
              model: 'iphone-18-pro',
              finish: 'burgundy',
              rotation: [0, -22, 0],
              screen: { assetId: 'seating-plan' },
            },
            {
              id: 'back',
              model: 'iphone-18-pro',
              finish: 'burgundy',
              position: [-0.64, 0, 0.5],
              rotation: [0, 160, 0],
              screen: { assetId: 'seating-plan' },
            },
          ],
          camera: { pitch: 4, zoom: 1.1, lens: 135, panX: -0.38, panY: 0.12 },
          focus: { enabled: true, strength: 2, target: 'point', deviceId: 'back', point: [0, 0.45, -0.05] },
          background: { color: '#dc9aa2' },
          lighting: {
            rig: 'sunlight',
            // Less of the pink wall in the metal, or burgundy turns to cherry.
            bounce: 0.3,
            key: { azimuth: -70, elevation: 30, intensity: 3.4, softness: 0.05 },
          },
          set: { id: 'cyclorama', color: '#dc9aa2' },
        },
      ],
    },
  },
  {
    id: 'key-row',
    name: 'Key row',
    description:
      'From lemon keys the camera runs along one line of the screen, then shows all of it, for the start of a demo.',
    collection: 'close',
    category: 'laptop',
    kind: 'video',
    poster: 0.3,
    tags: ['macro', 'colour', 'focus pull'],
    project: {
      canvas: { width: 1920, height: 1080 },
      assets: [{ id: 'month-end', kind: 'image', src: 'samples/month-end.webp', width: 3024, height: 1964 }],
      shots: [
        {
          id: 'main',
          duration: 8,
          devices: [{ id: 'laptop', model: 'macbook-neo', finish: 'citrus', screen: { assetId: 'month-end' } }],
          camera: { yaw: -14, pitch: 18, zoom: 1.2, lens: 60, panY: -0.12, panZ: -0.2 },
          focus: {
            enabled: true,
            strength: 2,
            target: 'point',
            deviceId: 'laptop',
            point: [-0.36, 1.05, -0.34],
          },
          background: { color: '#bfe3c8' },
          // Half the panes in the glass, so that a dark screen stays dark.
          lighting: { rig: 'window', sheen: 0.4 },
          // Keys, the closed end of the zip, its slider, the whole month.
          tracks: {
            'focus.point.0': [
              { t: 0.7, v: -0.5 },
              { t: 2.9, v: -0.9, ease: [0.4, 0, 0.5, 1] },
              { t: 4.8, v: -0.36 },
            ],
            'focus.point.1': [
              { t: 0.9, v: 0.04 },
              { t: 2.7, v: 1.05 },
            ],
            'focus.point.2': [
              { t: 0.9, v: 0.6 },
              { t: 2.7, v: -0.34 },
            ],
            'focus.strength': [
              { t: 0.7, v: 2 },
              { t: 2.4, v: 6 },
              { t: 4.8, v: 6 },
              { t: 7.2, v: 2 },
            ],
            'camera.yaw': [
              { t: 0.7, v: 32, ease: [0.4, 0, 0.3, 1] },
              { t: 7.2, v: -14 },
            ],
            'camera.pitch': [
              { t: 0.7, v: 26 },
              { t: 2.9, v: 12, ease: [0.4, 0, 0.5, 1] },
              { t: 4.8, v: 9, ease: [0.45, 0, 0.2, 1] },
              { t: 7.2, v: 18 },
            ],
            'camera.zoom': [
              { t: 0.7, v: 3.6 },
              { t: 2.9, v: 4.4, ease: [0.4, 0, 0.5, 1] },
              { t: 4.8, v: 4, ease: [0.45, 0, 0.2, 1] },
              { t: 7.2, v: 1.2 },
            ],
            'camera.panX': [
              { t: 0.7, v: -0.3 },
              { t: 2.9, v: -0.42, ease: [0.4, 0, 0.5, 1] },
              { t: 4.8, v: -0.16, ease: [0.45, 0, 0.2, 1] },
              { t: 7.2, v: 0 },
            ],
            'camera.panY': [
              { t: 0.7, v: -0.31 },
              { t: 2.9, v: 0.1, ease: [0.4, 0, 0.5, 1] },
              { t: 4.8, v: 0.1, ease: [0.45, 0, 0.2, 1] },
              { t: 7.2, v: -0.12 },
            ],
            'camera.panZ': [
              { t: 0.7, v: -0.05 },
              { t: 2.9, v: -0.45, ease: [0.4, 0, 0.5, 1] },
              { t: 4.8, v: -0.45, ease: [0.45, 0, 0.2, 1] },
              { t: 7.2, v: -0.2 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'two-lenses',
    name: 'Two lenses',
    description: 'A closed flip phone seen from below, cameras first, for widgets, alerts and small screens.',
    collection: 'close',
    category: 'phone',
    kind: 'image',
    tags: ['macro', 'foldable', 'square'],
    project: {
      canvas: { width: 1600, height: 1600 },
      assets: [{ id: 'plant-log', kind: 'image', src: 'samples/plant-log.webp', width: 1206, height: 2622 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'phone',
              model: 'flip-phone',
              finish: 'sage',
              pose: { unfold: 0 },
              screen: { assetId: 'plant-log', crop: { y: 0.62, h: 0.377 } },
            },
          ],
          camera: { yaw: -40, pitch: -6, zoom: 2.6, lens: 100, panX: -0.1, panY: -0.1, panZ: 0.08 },
          focus: { enabled: true, strength: 6 },
          background: { color: '#f3bdb3' },
        },
      ],
    },
  },
]
