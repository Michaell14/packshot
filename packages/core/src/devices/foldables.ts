import type { DeviceInfo } from './types'

/** Foldables. Sizes, anchors and radii describe the open phone. */
export const FOLDABLES: DeviceInfo[] = [
  {
    id: 'iphone-duo',
    name: 'iPhone Duo',
    family: 'foldable',
    screen: { width: 2670, height: 1878 },
    screen2: { width: 1398, height: 2034, notch: 174 },
    finishes: [
      { id: 'night-sky', name: 'Night Sky', swatch: '#394452' },
      { id: 'star-white', name: 'Star White', swatch: '#f7f6f5' },
    ],
    size: [164.6, 117.8, 5.2],
    anchor: [0, 0, 0],
    radius: 1.02,
    pose: ['unfold'],
    year: 2026,
  },
  {
    id: 'flip-phone',
    name: 'Flip phone',
    family: 'foldable',
    screen: { width: 1080, height: 2520 },
    screen2: { width: 1176, height: 966 },
    finishes: [
      { id: 'graphite', name: 'Graphite', swatch: '#4b4c51' },
      { id: 'sand', name: 'Sand', swatch: '#d9c7ae' },
      { id: 'sage', name: 'Sage', swatch: '#a4b29d' },
    ],
    size: [75, 167, 6.6],
    anchor: [0, 0, 0],
    radius: 0.92,
    pose: ['unfold'],
  },
]
