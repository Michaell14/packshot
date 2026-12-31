import type { ProjectInput } from '../schema'
import type { Template } from './types'

type ShotTracks = NonNullable<NonNullable<ProjectInput['shots']>[number]['tracks']>
type Keys = ShotTracks[string]

/* ---------------------------------------------------------- sky to seabed */

/** Where a depth of the freight page is in the frame, 0 at the top and 1 at the bottom, once the camera faces the window. */
const level = (depth: number, scroll: number) => Number((0.16 + (depth - scroll * 8198) / 2491).toFixed(4))

const DIVE = { sink: [0.45, 0, 0.25, 1], land: [0.5, 0, 0.2, 1] } satisfies Record<string, [number, number, number, number]>

/** A line across the wall that keeps up with the page: first with the one at `sea`, then with the one at `sand`. */
const shore = (sea: number, sand: number): Keys => [
  { t: 0.9, v: level(sea, 0), ease: DIVE.sink },
  { t: 3.3, v: level(sea, 0.36), ease: 'out' },
  { t: 4.1, v: -0.05, ease: 'hold' },
  { t: 6.4, v: level(sand, 0.793), ease: DIVE.land },
  { t: 8.3, v: level(sand, 1) },
]

/** A colour under water, and what is in its place at the bottom. */
const turns = (sea: string, ground: string): Keys => [
  { t: 0, v: sea, ease: 'hold' },
  { t: 6.4, v: ground },
]

/* ---------------------------------------------------------- five in a row */

/**
 * How far each phone has fallen on its back, in degrees, by the second. Every
 * one stands still until the one before it touches it, and in the end leans on
 * the foot of the next.
 */
const FALLS: [number, number][][] = [
  [[1, 0], [1.41, 9.9], [1.67, 18.9], [1.82, 27.1], [1.99, 39.9], [2.19, 50.8], [2.44, 68.2], [2.74, 78.9], [2.95, 81.8], [3.09, 82.8], [4.19, 85.4]],
  [[1.99, 0], [2.11, 7], [2.22, 14.8], [2.33, 26.1], [2.44, 40.1], [2.73, 66.6], [2.85, 73.4], [3, 79], [3.2, 82], [3.4, 83.8], [3.91, 85.4]],
  [[2.43, 0], [2.49, 5], [2.57, 13.6], [2.66, 25.5], [2.75, 40.3], [3, 68.3], [3.19, 77.5], [3.4, 84.2], [3.65, 85.4]],
  [[2.74, 0], [2.8, 6.6], [2.87, 16.9], [2.93, 27.1], [3, 40.3], [3.25, 70.3], [3.4, 85.2], [3.42, 85.4]],
  [[2.99, 0], [3.04, 5.6], [3.1, 14.7], [3.15, 24.3], [3.2, 33.9], [3.25, 44.7], [3.29, 56.8], [3.34, 70.2], [3.4, 88.8]],
]

/** Tips a phone over the lower edge of its back, which stays where it is. */
function topple(id: string, z: number, fall: [number, number][]): ShotTracks {
  const [half, thick] = [0.748, 0.04]
  const keys = (of: (sin: number, cos: number) => number): Keys =>
    fall.map(([t, angle]) => {
      const a = (angle * Math.PI) / 180
      return { t, v: Number(of(Math.sin(a), Math.cos(a)).toFixed(4)), ease: 'linear' }
    })
  return {
    [`devices.${id}.rotation.0`]: fall.map(([t, angle]) => ({ t, v: -angle, ease: 'linear' })),
    [`devices.${id}.position.1`]: keys((sin, cos) => half * (cos - 1) + thick * sin),
    [`devices.${id}.position.2`]: keys((sin, cos) => z - half * sin + thick * (cos - 1)),
  }
}

export const IN_MOTION: Template[] = [
  {
    id: 'sky-to-seabed',
    name: 'Sky to seabed',
    description:
      'A long page scrolls in a browser window, and its waterline runs on across the whole wall, for tall websites.',
    collection: 'in-motion',
    category: 'flat',
    kind: 'video',
    poster: 1.9,
    tags: ['colour', 'website', 'scroll'],
    project: {
      canvas: { width: 1920, height: 1280 },
      assets: [{ id: 'sail-freight', kind: 'image', src: 'samples/sail-freight.webp', width: 2880, height: 10000 }],
      shots: [
        {
          id: 'main',
          duration: 9.2,
          devices: [
            {
              id: 'window',
              model: 'browser',
              finish: 'light',
              screen: { assetId: 'sail-freight', scroll: 0.17, reflection: 0.3 },
            },
          ],
          camera: { zoom: 1.4, lens: 85 },
          // Pairs of stops in one place make hard edges, like the ones in the page.
          background: {
            type: 'gradient',
            gradient: {
              kind: 'linear',
              stops: [
                { color: '#ffc48c', pos: 0.48 },
                { color: '#36b3a4', pos: 0.48 },
                { color: '#36b3a4', pos: 0.53 },
                { color: '#1a8e8d', pos: 0.53 },
                { color: '#1a8e8d', pos: 0.72 },
                { color: '#11757c', pos: 0.72 },
              ],
            },
          },
          lighting: { rig: 'softbox' },
          tracks: {
            'devices.window.screen.scroll': [
              { t: 0.9, v: 0, ease: DIVE.sink },
              { t: 3.3, v: 0.36, ease: 'hold' },
              { t: 4.1, v: 0.36, ease: [0.45, 0, 0.2, 1] },
              { t: 5.8, v: 0.793, ease: 'hold' },
              { t: 6.4, v: 0.793, ease: DIVE.land },
              { t: 8.3, v: 1 },
            ],
            'background.gradient.stops.0.pos': shore(2202, 9463),
            'background.gradient.stops.1.pos': shore(2202, 9463),
            'background.gradient.stops.2.pos': shore(2312, 9546),
            'background.gradient.stops.3.pos': shore(2312, 9546),
            'background.gradient.stops.4.pos': shore(2785, 9698),
            'background.gradient.stops.5.pos': shore(2785, 9698),
            'background.gradient.stops.0.color': turns('#ffc48c', '#06313f'),
            'background.gradient.stops.1.color': turns('#36b3a4', '#b67a42'),
            'background.gradient.stops.2.color': turns('#36b3a4', '#b67a42'),
            'background.gradient.stops.3.color': turns('#1a8e8d', '#e8b273'),
            'background.gradient.stops.4.color': turns('#1a8e8d', '#e8b273'),
            'background.gradient.stops.5.color': [
              { t: 4.1, v: '#11757c', ease: 'smooth' },
              { t: 5.8, v: '#06313f', ease: 'hold' },
              { t: 6.4, v: '#f3c88f' },
            ],
            // The camera faces the window while a line crosses it. In between it looks around.
            'camera.yaw': [
              { t: 0, v: -28, ease: [0.45, 0, 0.35, 1] },
              { t: 1.8, v: 0, ease: 'hold' },
              { t: 2.8, v: 0, ease: [0.45, 0, 0.4, 1] },
              { t: 5, v: 24, ease: [0.5, 0, 0.35, 1] },
              { t: 7.2, v: 0 },
            ],
            'camera.pitch': [
              { t: 0, v: 7, ease: [0.45, 0, 0.35, 1] },
              { t: 1.8, v: 0, ease: 'hold' },
              { t: 2.8, v: 0, ease: [0.45, 0, 0.4, 1] },
              { t: 5, v: 5, ease: [0.5, 0, 0.35, 1] },
              { t: 7.2, v: 0 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'plain-words',
    name: 'Plain words',
    description: 'A headline writes itself, and the phone comes up and lifts it out of the way, for a portrait launch clip.',
    collection: 'in-motion',
    category: 'phone',
    kind: 'video',
    poster: 4.4,
    tags: ['colour', 'text', 'portrait'],
    project: {
      canvas: { width: 1080, height: 1350 },
      assets: [
        { id: 'spending-letter', kind: 'image', src: 'samples/spending-letter.webp', width: 1206, height: 2622 },
      ],
      shots: [
        {
          id: 'main',
          duration: 5.5,
          devices: [{ id: 'phone', model: 'iphone-17-pro', finish: 'silver', screen: { assetId: 'spending-letter' } }],
          camera: { yaw: -16, pitch: 4, zoom: 1.7, lens: 70, panY: 0.57 },
          background: {
            type: 'gradient',
            gradient: {
              kind: 'radial',
              centerY: 0.62,
              stops: [
                { color: '#3a55f0', pos: 0 },
                { color: '#1c31c4', pos: 1 },
              ],
            },
          },
          lighting: { rig: 'softbox', shadow: { enabled: false } },
          layers: [
            {
              id: 'headline',
              type: 'text',
              text: 'Your money,\nin plain words',
              font: 'Newsreader',
              weight: 400,
              size: 0.09,
              width: 0.9,
              leading: 1,
              x: 0.5,
              y: 0.155,
              color: '#f9e59b',
            },
          ],
          tracks: {
            'layers.headline.reveal': [
              { t: 0.2, v: 0, ease: 'linear' },
              { t: 1.4, v: 1 },
            ],
            // The phone meets the words on its way up, and from there both move as one.
            'layers.headline.y': [
              { t: 2.1, v: 0.5, ease: [0.18, 0.62, 0.3, 1] },
              { t: 3.5, v: 0.155 },
            ],
            'devices.phone.position.1': [
              { t: 1.5, v: -1.2, ease: [0.5, 0, 0.8, 0.7] },
              { t: 2.1, v: -0.44, ease: [0.18, 0.62, 0.3, 1] },
              { t: 3.5, v: 0 },
            ],
            'camera.yaw': [
              { t: 1.5, v: 14, ease: [0.3, 0.1, 0.2, 1] },
              { t: 4.6, v: -16 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'three-cuts',
    name: 'Three cuts',
    description: 'A screen recording told in a macro, a low angle and one lamp on a wall, for a feature with a story.',
    collection: 'in-motion',
    category: 'phone',
    kind: 'video',
    poster: 7.2,
    tags: ['recording', 'cuts', 'story'],
    project: {
      canvas: { width: 1920, height: 1080 },
      assets: [
        { id: 'hearing-focus', kind: 'video', src: 'samples/hearing-focus.mp4', width: 1206, height: 2622, duration: 6 },
      ],
      shots: [
        {
          id: 'crowd',
          name: 'Everyone',
          duration: 2.4,
          devices: [
            {
              id: 'phone',
              model: 'iphone-18-pro',
              finish: 'silver',
              screen: { assetId: 'hearing-focus', videoStart: 5.2, videoLoopStart: 0 },
            },
          ],
          camera: { yaw: 34, pitch: 12, zoom: 5.4, lens: 85, panY: 0.32 },
          focus: { enabled: true, strength: 5 },
          background: { color: '#cdc8c0' },
          tracks: {
            'camera.panX': [
              { t: 0, v: -0.08, ease: 'linear' },
              { t: 2.4, v: 0.08 },
            ],
            'camera.yaw': [
              { t: 0, v: 32, ease: 'linear' },
              { t: 2.4, v: 20 },
            ],
          },
        },
        {
          id: 'hand',
          name: 'One voice',
          duration: 2.2,
          devices: [
            { id: 'phone', model: 'iphone-18-pro', finish: 'silver', screen: { assetId: 'hearing-focus', videoStart: 1.2 } },
          ],
          camera: { yaw: -38, pitch: -14, zoom: 3.2, lens: 40, panY: 0.26 },
          focus: { enabled: true, strength: 4 },
          background: { color: '#12110f' },
          lighting: { rig: 'split', brightness: 75 },
          tracks: {
            'camera.yaw': [
              { t: 0, v: -44, ease: 'linear' },
              { t: 2.2, v: -30 },
            ],
          },
        },
        {
          id: 'quiet',
          name: 'Quiet',
          duration: 3.4,
          devices: [
            {
              id: 'phone',
              model: 'iphone-18-pro',
              finish: 'silver',
              screen: { assetId: 'hearing-focus', videoStart: 2.9, videoSpeed: 0.55 },
            },
          ],
          camera: { yaw: 14, pitch: 5, zoom: 0.98, lens: 85, panX: -0.6, panY: 0.03 },
          background: { color: '#cdc8c0' },
          lighting: {
            rig: 'split',
            ambient: 0.75,
            key: { azimuth: 44, elevation: 26, intensity: 3.6, softness: 0.05, color: '#ffe8ca' },
            gobo: { pattern: 'spot', scale: 2, offsetX: -0.15, softness: 0.1 },
          },
          set: { id: 'shelf', surface: 'plaster', color: '#cdc8c0' },
          tracks: {
            'camera.zoom': [
              { t: 0, v: 0.9, ease: [0.2, 0.2, 0.3, 1] },
              { t: 2.8, v: 0.98 },
            ],
            // The room goes dark around the one who is heard.
            'lighting.gobo.scale': [
              { t: 0.3, v: 4.5, ease: 'smooth' },
              { t: 2.2, v: 2 },
            ],
            'lighting.brightness': [
              { t: 0.3, v: 100, ease: 'smooth' },
              { t: 2.2, v: 60 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'sundial',
    name: 'Sundial',
    description: 'The sun goes once around a watch and its shadow with it, from morning into the night, as a square loop.',
    collection: 'in-motion',
    category: 'watch',
    kind: 'video',
    poster: 0,
    tags: ['daylight', 'loop', 'square'],
    project: {
      canvas: { width: 1080, height: 1080 },
      assets: [{ id: 'tide-watch', kind: 'image', src: 'samples/tide-watch.webp', width: 422, height: 514 }],
      shots: [
        {
          id: 'main',
          duration: 8,
          devices: [
            {
              id: 'watch',
              model: 'apple-watch-ultra-3',
              finish: 'natural-ocean',
              rotation: [0, -18, 0],
              screen: { assetId: 'tide-watch' },
            },
          ],
          camera: { pitch: 28, zoom: 0.88, lens: 100, panX: 0.1 },
          background: { color: '#efdcb0' },
          lighting: {
            rig: 'sunlight',
            key: { azimuth: -75, elevation: 22, intensity: 3, softness: 0.05, color: '#fff0d8' },
            shadow: { opacity: 0.7 },
          },
          set: { id: 'cyclorama', color: '#efdcb0' },
          tracks: {
            // Once around: by day in front of the watch, by night behind it.
            'lighting.key.azimuth': [
              { t: 0, v: -75, ease: 'linear' },
              { t: 4, v: 95, ease: 'linear' },
              { t: 7.2, v: 255, ease: 'linear' },
              { t: 8, v: 285 },
            ],
            'lighting.key.elevation': [
              { t: 0, v: 22, ease: [0.3, 0.5, 0.63, 1] },
              { t: 1.8, v: 52, ease: [0.37, 0, 0.7, 0.5] },
              { t: 4, v: 6, ease: [0.37, 0, 0.63, 1] },
              { t: 5.6, v: 42, ease: [0.37, 0, 0.63, 1] },
              { t: 7.2, v: 6, ease: [0.4, 0.3, 0.7, 0.6] },
              { t: 8, v: 22 },
            ],
            'lighting.key.intensity': [
              { t: 0, v: 3, ease: 'linear' },
              { t: 3.4, v: 3, ease: 'smooth' },
              { t: 4.2, v: 0.2, ease: 'smooth' },
              { t: 5.2, v: 4.5, ease: 'linear' },
              { t: 6.2, v: 4.5, ease: 'smooth' },
              { t: 7, v: 0.2, ease: 'smooth' },
              { t: 8, v: 3 },
            ],
            'lighting.key.color': [
              { t: 0, v: '#fff0d8', ease: 'smooth' },
              { t: 1.4, v: '#ffffff', ease: 'smooth' },
              { t: 3.6, v: '#ffb070', ease: 'smooth' },
              { t: 4.4, v: '#a8c0ff', ease: 'linear' },
              { t: 6.6, v: '#a8c0ff', ease: 'smooth' },
              { t: 7.4, v: '#ffc0a0', ease: 'smooth' },
              { t: 8, v: '#fff0d8' },
            ],
            'lighting.brightness': [
              { t: 0, v: 100, ease: 'linear' },
              { t: 3, v: 100, ease: 'smooth' },
              { t: 4.6, v: 34, ease: 'linear' },
              { t: 6.4, v: 34, ease: 'smooth' },
              { t: 8, v: 100 },
            ],
            'background.color': [
              { t: 0, v: '#efdcb0', ease: 'smooth' },
              { t: 1.8, v: '#f1e4c4', ease: 'smooth' },
              { t: 3.3, v: '#e8a878', ease: 'linear' },
              { t: 4.2, v: '#8a6a9c', ease: 'smooth' },
              { t: 5, v: '#2c3d74', ease: 'linear' },
              { t: 6.4, v: '#2c3d74', ease: 'smooth' },
              { t: 7.2, v: '#d39cae', ease: 'smooth' },
              { t: 8, v: '#efdcb0' },
            ],
            'set.color': [
              { t: 0, v: '#efdcb0', ease: 'smooth' },
              { t: 1.8, v: '#f1e4c4', ease: 'smooth' },
              { t: 3.3, v: '#e8a878', ease: 'linear' },
              { t: 4.2, v: '#8a6a9c', ease: 'smooth' },
              { t: 5, v: '#2c3d74', ease: 'linear' },
              { t: 6.4, v: '#2c3d74', ease: 'smooth' },
              { t: 7.2, v: '#d39cae', ease: 'smooth' },
              { t: 8, v: '#efdcb0' },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'tide-glide',
    name: 'Along the tide',
    description: 'The camera rides on the finger in a phone recording and then shows what it changed, for vertical demos.',
    collection: 'in-motion',
    category: 'phone',
    kind: 'video',
    poster: 0.95,
    tags: ['light', 'recording', 'story'],
    project: {
      canvas: { width: 1080, height: 1920 },
      assets: [
        { id: 'tide-scrub', kind: 'video', src: 'samples/tide-scrub.mp4', width: 1206, height: 2622, duration: 6 },
      ],
      shots: [
        {
          id: 'main',
          duration: 8,
          devices: [{ id: 'phone', model: 'iphone-17-pro', finish: 'silver', screen: { assetId: 'tide-scrub' } }],
          camera: { yaw: 22, pitch: 8, zoom: 1.6, lens: 60 },
          focus: { enabled: true, strength: 7, target: 'auto', range: 0.12 },
          background: { color: '#a9d8e6' },
          lighting: { rig: 'softbox', key: { azimuth: 56, elevation: 38, softness: 0.25 } },
          set: { id: 'cyclorama', color: '#a9d8e6' },
          tracks: {
            // In to the finger, down the wave with it, up to the bay that fills with water, and out again.
            'camera.panX': [
              { t: 0.4, v: 0, ease: [0.5, 0, 0.25, 1] },
              { t: 1.9, v: 0.063, ease: 'hold' },
              { t: 2.5, v: 0.063, ease: [0.55, 0, 0.35, 1] },
              { t: 3.5, v: 0.27, ease: [0.5, 0, 0.25, 1] },
              { t: 4.6, v: 0.09, ease: 'hold' },
              { t: 5.8, v: 0.09, ease: [0.5, 0, 0.25, 1] },
              { t: 7.4, v: 0 },
            ],
            'camera.panY': [
              { t: 0.4, v: 0, ease: [0.5, 0, 0.25, 1] },
              { t: 1.9, v: -0.4, ease: 'hold' },
              { t: 2.5, v: -0.4, ease: [0.55, 0, 0.35, 1] },
              { t: 3.5, v: -0.54, ease: [0.5, 0, 0.25, 1] },
              { t: 4.6, v: 0.24, ease: 'hold' },
              { t: 5.8, v: 0.24, ease: [0.5, 0, 0.25, 1] },
              { t: 7.4, v: 0 },
            ],
            'camera.zoom': [
              { t: 0.4, v: 1.6, ease: [0.5, 0, 0.25, 1] },
              { t: 1.9, v: 4, ease: 'linear' },
              { t: 3.5, v: 4.2, ease: [0.5, 0, 0.25, 1] },
              { t: 4.6, v: 3.6, ease: 'linear' },
              { t: 5.8, v: 3.7, ease: [0.5, 0, 0.25, 1] },
              { t: 7.4, v: 1.6 },
            ],
            'camera.yaw': [
              { t: 0.4, v: 22, ease: [0.5, 0, 0.3, 1] },
              { t: 2, v: 46, ease: [0.4, 0, 0.5, 1] },
              { t: 3.6, v: 30, ease: [0.5, 0, 0.3, 1] },
              { t: 4.8, v: -18, ease: 'linear' },
              { t: 5.8, v: -22, ease: [0.5, 0, 0.3, 1] },
              { t: 7.4, v: 22 },
            ],
            'camera.pitch': [
              { t: 0.4, v: 8, ease: [0.5, 0, 0.3, 1] },
              { t: 2, v: 22, ease: [0.4, 0, 0.5, 1] },
              { t: 3.6, v: 18, ease: [0.5, 0, 0.3, 1] },
              { t: 4.8, v: -4, ease: 'linear' },
              { t: 5.8, v: -3, ease: [0.5, 0, 0.3, 1] },
              { t: 7.4, v: 8 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'timer-unfolds',
    name: 'Timer unfolds',
    description: 'A folded phone shows one screen, then opens to show the next, for apps with a small and a big view.',
    collection: 'in-motion',
    category: 'phone',
    kind: 'video',
    poster: 0,
    tags: ['colour', 'foldable', 'portrait'],
    project: {
      canvas: { width: 1080, height: 1350 },
      assets: [
        { id: 'climb-log', kind: 'image', src: 'samples/climb-log.webp', width: 1206, height: 2622 },
        { id: 'hang-timer', kind: 'image', src: 'samples/hang-timer.webp', width: 422, height: 514 },
      ],
      shots: [
        {
          id: 'main',
          duration: 5,
          devices: [
            {
              id: 'phone',
              model: 'flip-phone',
              finish: 'graphite',
              screen: { assetId: 'climb-log', glow: 0 },
              screen2: { assetId: 'hang-timer', glow: 0 },
            },
          ],
          camera: { yaw: 16, pitch: 8, zoom: 1.2, lens: 70 },
          background: { color: '#b9b4f0' },
          lighting: { rig: 'softbox', key: { azimuth: -48, elevation: 40 } },
          set: { id: 'cyclorama', color: '#b9b4f0' },
          tracks: {
            'devices.phone.pose.unfold': [
              { t: 0.9, v: 0, ease: [0.5, 0, 0.15, 1] },
              { t: 3, v: 1 },
            ],
            'camera.panY': [
              { t: 1.5, v: -0.4, ease: [0.45, 0, 0.2, 1] },
              { t: 2.8, v: 0 },
            ],
            'camera.yaw': [
              { t: 0.6, v: -14, ease: [0.45, 0, 0.15, 1] },
              { t: 4.2, v: 16 },
            ],
            // From above while the lower half lies flat, so what is on it can be read.
            'camera.pitch': [
              { t: 0.6, v: 8, ease: 'smooth' },
              { t: 1.6, v: 22, ease: 'smooth' },
              { t: 3.2, v: 8 },
            ],
            'camera.zoom': [
              { t: 0.5, v: 1.7, ease: [0.511, -0.017, 0.375, 0.983] },
              { t: 2.4, v: 1.2 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'lid-at-eight',
    name: 'Lid at eight',
    description: 'A laptop opens on white marble in the morning sun, for the first shot of a website or a desktop app.',
    collection: 'in-motion',
    category: 'laptop',
    kind: 'video',
    poster: 4.8,
    tags: ['daylight', 'website', 'stone'],
    project: {
      canvas: { width: 1920, height: 1200 },
      assets: [{ id: 'lamp-site', kind: 'image', src: 'samples/lamp-site.webp', width: 3024, height: 1964 }],
      shots: [
        {
          id: 'main',
          duration: 6,
          devices: [
            {
              id: 'laptop',
              model: 'macbook-pro-14',
              finish: 'silver',
              pose: { lid: 112 },
              screen: { assetId: 'lamp-site' },
            },
          ],
          camera: { yaw: -14, pitch: 18, zoom: 1.24, lens: 70, panY: -0.03 },
          background: { color: '#e9e6e2' },
          lighting: {
            rig: 'window',
            brightness: 98,
            temperature: 6500,
            key: { azimuth: -60, elevation: 30, intensity: 3.8, softness: 0.1, color: '#fff6e6' },
            gobo: { pattern: 'window', scale: 2, offsetX: 0.12 },
          },
          set: { id: 'floor', surface: 'marble-white' },
          tracks: {
            'devices.laptop.pose.lid': [
              { t: 0.5, v: 0, ease: [0.6, 0, 0.35, 1] },
              { t: 3.2, v: 112 },
            ],
            'devices.laptop.screen.brightness': [
              { t: 1.4, v: 0, ease: 'out' },
              { t: 2.4, v: 1 },
            ],
            // The sun moves on while the lid opens.
            'lighting.gobo.offsetX': [
              { t: 0, v: 0, ease: 'linear' },
              { t: 6, v: 0.12 },
            ],
            'camera.yaw': [
              { t: 0, v: -36, ease: [0.45, 0, 0.2, 1] },
              { t: 5, v: -14 },
            ],
            'camera.pitch': [
              { t: 0, v: 36, ease: [0.45, 0, 0.2, 1] },
              { t: 4.6, v: 18 },
            ],
            'camera.zoom': [
              { t: 0, v: 1.24, ease: [0.45, 0, 0.3, 1] },
              { t: 2.2, v: 1.04, ease: [0.45, 0, 0.3, 1] },
              { t: 5, v: 1.24 },
            ],
            'camera.panY': [
              { t: 0.4, v: -0.42, ease: [0.5, 0, 0.3, 1] },
              { t: 3.6, v: -0.03 },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'five-in-a-row',
    name: 'Five in a row',
    description: 'Five phones stand one behind the other and fall like dominoes until every screen faces up, for a tour of an app.',
    collection: 'in-motion',
    category: 'multi',
    kind: 'video',
    poster: 2.6,
    tags: ['colour', 'group'],
    project: {
      canvas: { width: 1080, height: 1350 },
      assets: [
        { id: 'seating-plan', kind: 'image', src: 'samples/seating-plan.webp', width: 1206, height: 2622 },
        { id: 'night-roster', kind: 'image', src: 'samples/night-roster.webp', width: 1206, height: 2622 },
        { id: 'parcel-wall', kind: 'image', src: 'samples/parcel-wall.webp', width: 1206, height: 2622 },
        { id: 'word-journey', kind: 'image', src: 'samples/word-journey.webp', width: 1206, height: 2622 },
        { id: 'money-owed', kind: 'image', src: 'samples/money-owed.webp', width: 1206, height: 2622 },
      ],
      shots: [
        {
          id: 'main',
          duration: 6,
          devices: [
            { id: 'seats', model: 'iphone-17', finish: 'white', screen: { assetId: 'seating-plan' } },
            { id: 'roster', model: 'iphone-17', finish: 'mist-blue', position: [0, 0, -1], screen: { assetId: 'night-roster' } },
            { id: 'parcels', model: 'iphone-17', finish: 'sage', position: [0, 0, -2], screen: { assetId: 'parcel-wall' } },
            { id: 'words', model: 'iphone-17', finish: 'lavender', position: [0, 0, -3], screen: { assetId: 'word-journey' } },
            { id: 'money', model: 'iphone-17', finish: 'black', position: [0, 0, -4], screen: { assetId: 'money-owed' } },
          ],
          camera: { yaw: 17, pitch: 40, zoom: 0.68, lens: 35, panY: -0.8, panZ: -2 },
          background: { color: '#f2cf63' },
          lighting: { key: { azimuth: -60, elevation: 44, softness: 0.2 } },
          set: { id: 'cyclorama', color: '#f2cf63' },
          tracks: {
            ...topple('seats', 0, FALLS[0]),
            ...topple('roster', -1, FALLS[1]),
            ...topple('parcels', -2, FALLS[2]),
            ...topple('words', -3, FALLS[3]),
            ...topple('money', -4, FALLS[4]),
            // Low behind the first phone while they stand, over the row once they lie.
            'camera.yaw': [
              { t: 0, v: 30, ease: 'linear' },
              { t: 1.4, v: 32, ease: [0.5, 0.1, 0.25, 1] },
              { t: 4.8, v: 17 },
            ],
            'camera.pitch': [
              { t: 1.2, v: 8, ease: [0.5, 0, 0.25, 1] },
              { t: 4.6, v: 40 },
            ],
            'camera.zoom': [
              { t: 1, v: 0.76, ease: 'smooth' },
              { t: 2.8, v: 0.59, ease: 'smooth' },
              { t: 4.8, v: 0.68 },
            ],
            'camera.panX': [
              { t: 1, v: 0.72, ease: [0.5, 0, 0.25, 1] },
              { t: 4.6, v: 0 },
            ],
            'camera.panY': [
              { t: 1, v: 0, ease: 'smooth' },
              { t: 3, v: -0.1, ease: 'smooth' },
              { t: 4.8, v: -0.8 },
            ],
            'camera.panZ': [
              { t: 1, v: 0, ease: [0.5, 0, 0.25, 1] },
              { t: 4.6, v: -2 },
            ],
          },
        },
      ],
    },
  },
]
