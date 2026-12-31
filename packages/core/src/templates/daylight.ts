import type { Template } from './types'

export const DAYLIGHT: Template[] = [
  {
    id: 'door-ajar',
    name: 'Door ajar',
    description: 'A phone on green plaster in the strip of light from a door left ajar, for a tall post in a feed.',
    collection: 'daylight',
    category: 'phone',
    kind: 'image',
    tags: ['daylight', 'overhead', 'portrait'],
    project: {
      canvas: { width: 1600, height: 2000 },
      assets: [{ id: 'parcel-wall', kind: 'image', src: 'samples/parcel-wall.webp', width: 1206, height: 2622 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'phone',
              model: 'iphone-17',
              finish: 'sage',
              rotation: [-90, -24, 0],
              screen: { assetId: 'parcel-wall' },
            },
          ],
          camera: { pitch: 78, zoom: 0.92, lens: 85, panX: 0.02 },
          background: { color: '#9dbd98' },
          lighting: {
            rig: 'sunlight',
            ambient: 0.75,
            key: { azimuth: -48, elevation: 44, intensity: 3.2, softness: 0.05 },
            gobo: { pattern: 'slash', rotation: -60, softness: 0.12 },
            // The room behind the door is cooler than the light that comes in.
            shadow: { color: '#1c4a5c' },
          },
          set: { id: 'floor', surface: 'plaster', color: '#9dbd98' },
        },
      ],
    },
  },
  {
    id: 'breakfast-table',
    name: 'Breakfast table',
    description:
      'A laptop on a deep blue cloth in the light of a tall window, for editors, documents and white interfaces.',
    collection: 'daylight',
    category: 'laptop',
    kind: 'image',
    tags: ['daylight', 'colour', 'copy space'],
    project: {
      canvas: { width: 2400, height: 1600 },
      assets: [{ id: 'lease-changes', kind: 'image', src: 'samples/lease-changes.webp', width: 3024, height: 1964 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'laptop',
              model: 'macbook-air-13',
              finish: 'starlight',
              pose: { lid: 122 },
              screen: { assetId: 'lease-changes', reflection: 0.3 },
            },
          ],
          camera: { yaw: -18, pitch: 40, zoom: 0.94, lens: 50, panX: -0.3 },
          background: { color: '#23407e' },
          lighting: {
            rig: 'window',
            brightness: 100,
            ambient: 0.7,
            temperature: 6200,
            key: { azimuth: -64, elevation: 38, intensity: 3.8, softness: 0.1, color: '#ffe6c8' },
            gobo: { pattern: 'window', scale: 1.5, offsetX: -0.25 },
          },
          set: { id: 'floor', surface: 'linen', color: '#23407e', scale: 2 },
        },
      ],
    },
  },
  {
    id: 'one-afternoon',
    name: 'One afternoon',
    description:
      'Stripes of sun climb the wall behind a phone as the day goes down, for a calm opener with a headline.',
    collection: 'daylight',
    category: 'phone',
    kind: 'video',
    poster: 3.2,
    tags: ['daylight', 'warm', 'copy space'],
    project: {
      canvas: { width: 1920, height: 1080 },
      assets: [
        { id: 'seating-plan', kind: 'image', src: 'samples/seating-plan.webp', width: 1206, height: 2622 },
      ],
      shots: [
        {
          id: 'main',
          duration: 8,
          devices: [
            {
              id: 'phone',
              model: 'iphone-17-pro',
              finish: 'silver',
              rotation: [0, -14, 0],
              screen: { assetId: 'seating-plan' },
            },
          ],
          camera: { pitch: 4, zoom: 0.92, lens: 70, panX: -0.72, panY: 0.02 },
          background: { color: '#d98c5f' },
          lighting: {
            rig: 'sunlight',
            key: { azimuth: -12, elevation: 46, intensity: 5 },
            gobo: { pattern: 'blinds', scale: 1.2, offsetX: 0.1, softness: 0.14 },
            shadow: { opacity: 1, color: '#1c0600' },
          },
          set: { id: 'shelf', surface: 'plaster', color: '#e2a57f' },
          tracks: {
            'lighting.key.azimuth': [
              { t: 0.4, v: -12, ease: [0.4, 0, 0.4, 1] },
              { t: 7.4, v: -66 },
            ],
            'lighting.key.elevation': [
              { t: 0.4, v: 46, ease: [0.4, 0, 0.4, 1] },
              { t: 7.4, v: 17 },
            ],
            'lighting.key.color': [
              { t: 1.5, v: '#ffffff', ease: 'linear' },
              { t: 7.4, v: '#ffa765' },
            ],
            'lighting.key.intensity': [
              { t: 1.5, v: 5, ease: 'linear' },
              { t: 7.4, v: 8 },
            ],
            // Keeps the edge of the window in the frame while the sun moves on.
            'lighting.gobo.offsetX': [
              { t: 0.4, v: 0.1, ease: [0.4, 0, 0.4, 1] },
              { t: 7.4, v: 0.5 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'under-the-tree',
    name: 'Under the tree',
    description: 'A watch laid out on a blue picnic cloth, in the round patches of sun that come through leaves.',
    collection: 'daylight',
    category: 'watch',
    kind: 'image',
    tags: ['daylight', 'overhead', 'story'],
    project: {
      canvas: { width: 1080, height: 1920 },
      assets: [{ id: 'shade-watch', kind: 'image', src: 'samples/shade-watch.webp', width: 480, height: 480 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'watch',
              model: 'pixel-watch-4',
              finish: 'polished-silver-active',
              pose: { strap: 0 },
              rotation: [-90, 24, 0],
              screen: { assetId: 'shade-watch' },
            },
          ],
          camera: { pitch: 78, zoom: 2.8, lens: 85, panX: -0.04, panZ: -0.14 },
          background: { color: '#58a4d4' },
          lighting: {
            rig: 'sunlight',
            brightness: 100,
            ambient: 1,
            key: { azimuth: -40, elevation: 46, intensity: 2.7, softness: 0.05 },
            gobo: { pattern: 'dapple', scale: 1.1, offsetX: 0.1, softness: 0.15 },
          },
          set: { id: 'floor', surface: 'linen', color: '#58a4d4' },
        },
      ],
    },
  },
]
