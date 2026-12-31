import type { Template } from './types'

export const AFTER_DARK: Template[] = [
  {
    id: 'lights-out',
    name: 'Lights out',
    description: 'A laptop is the only light left in the room and colours its own keys, for dark dashboards and editors.',
    collection: 'after-dark',
    category: 'laptop',
    kind: 'image',
    tags: ['dark', 'dashboard', 'wood'],
    project: {
      canvas: { width: 1920, height: 1200 },
      assets: [{ id: 'tram-board', kind: 'image', src: 'samples/tram-board.webp', width: 3024, height: 1964 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'laptop',
              model: 'macbook-pro-16',
              finish: 'silver',
              pose: { lid: 104 },
              screen: { assetId: 'tram-board', glow: 4, reflection: 0.1 },
            },
          ],
          camera: { yaw: -38, pitch: 12, zoom: 1.36, lens: 32, panY: -0.07 },
          background: { color: '#04050a' },
          lighting: { rig: 'moonlight', brightness: 10, key: { enabled: false } },
          set: { id: 'floor', surface: 'walnut', roughness: 0.3, reflection: 0.25 },
        },
      ],
    },
  },
  {
    id: 'half-in-shadow',
    name: 'Half in shadow',
    description: 'A foldable open like a book on a terracotta block, lit hard from one side, for wide dark apps.',
    collection: 'after-dark',
    category: 'phone',
    kind: 'image',
    tags: ['dark', 'foldable', 'square'],
    project: {
      canvas: { width: 1500, height: 1500 },
      assets: [{ id: 'night-queue', kind: 'image', src: 'samples/night-queue.webp', width: 3024, height: 1964 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'foldable',
              model: 'iphone-duo',
              finish: 'star-white',
              pose: { unfold: 0.62 },
              screen: { assetId: 'night-queue', fit: 'width', background: '#0b0201', reflection: 0.1, glow: 2 },
            },
          ],
          camera: { yaw: -9, pitch: 7, zoom: 1.16, lens: 100, panY: -0.1 },
          // A dim glow behind the dark side, so that its outline still shows.
          background: {
            type: 'gradient',
            gradient: {
              kind: 'radial',
              centerX: 0.72,
              centerY: 0.4,
              radius: 0.7,
              stops: [
                { color: '#4a160b', pos: 0 },
                { color: '#0a0403', pos: 1 },
              ],
            },
          },
          lighting: { rig: 'split', key: { azimuth: -96, elevation: 18, intensity: 4, softness: 0.3 } },
          set: { id: 'plinth-square', surface: 'plaster', color: '#96301e', roughness: 0.8, rotation: 32 },
        },
      ],
    },
  },
  {
    id: 'neon-canal',
    name: 'Neon canal',
    description: 'A green neon tube stands in still water between two phones, front and back, for a dark app.',
    collection: 'after-dark',
    category: 'phone',
    kind: 'image',
    tags: ['dark', 'water', 'portrait'],
    project: {
      canvas: { width: 1600, height: 2000 },
      assets: [{ id: 'bird-listener', kind: 'image', src: 'samples/bird-listener.webp', width: 1206, height: 2622 }],
      shots: [
        {
          id: 'main',
          devices: [
            {
              id: 'front',
              model: 'iphone-18-pro',
              finish: 'silver',
              rotation: [0, 10, 0],
              screen: { assetId: 'bird-listener' },
            },
            {
              id: 'back',
              model: 'iphone-18-pro',
              // Pale, so its back takes on the colour of the tube.
              finish: 'silver',
              position: [1.13, 0, -1],
              rotation: [0, -160, 0],
              screen: { assetId: 'bird-listener' },
            },
          ],
          camera: { yaw: -8, pitch: 3.5, zoom: 0.96, lens: 60, panX: 0.42, panY: -0.18 },
          // The tube is part of the backdrop, and the water mirrors it.
          background: {
            type: 'gradient',
            gradient: {
              angle: 90,
              stops: [
                { color: '#020403', pos: 0 },
                { color: '#030a07', pos: 0.3 },
                { color: '#0f7a4c', pos: 0.58 },
                { color: '#c8ffe4', pos: 0.588 },
                { color: '#c8ffe4', pos: 0.612 },
                { color: '#0f7a4c', pos: 0.62 },
                { color: '#04120c', pos: 0.9 },
              ],
            },
          },
          lighting: {
            rig: 'rim',
            brightness: 22,
            bounce: 1,
            key: { azimuth: 104, elevation: 12, intensity: 5.4, softness: 0.3, color: '#39ff9c' },
          },
          set: { id: 'water', reflection: 1, roughness: 0.35 },
          effects: { bloom: { enabled: true, strength: 0.12, threshold: 0.9 } },
        },
      ],
    },
  },
]
