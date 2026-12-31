import type { DeviceInfo, FinishInfo } from './types'

const GLASS: FinishInfo[] = [
  { id: 'black', name: 'Black glass', swatch: '#0c0c0d' },
  { id: 'clear', name: 'Clear glass', swatch: '#cfe0df' },
  { id: 'white', name: 'White glass', swatch: '#f2f2f0' },
]

/**
 * Hardware-free presentation surfaces. A slab takes its proportions from `size`
 * alone, so another format is one more entry here.
 */
export const FLATS: DeviceInfo[] = [
  {
    id: 'slab',
    name: 'Slab',
    family: 'flat',
    screen: { width: 2880, height: 1800 },
    finishes: GLASS,
    size: [288, 180, 6],
    anchor: [0, 0, 0],
    radius: 1.72,
  },
  {
    id: 'slab-square',
    name: 'Slab square',
    family: 'flat',
    screen: { width: 2160, height: 2160 },
    finishes: GLASS,
    size: [216, 216, 6],
    anchor: [0, 0, 0],
    radius: 1.54,
  },
  {
    id: 'slab-portrait',
    name: 'Slab portrait',
    family: 'flat',
    screen: { width: 1206, height: 2622 },
    finishes: GLASS,
    size: [120.6, 262.2, 6],
    anchor: [0, 0, 0],
    radius: 1.46,
  },
  {
    id: 'browser',
    name: 'Browser window',
    family: 'flat',
    screen: { width: 2880, height: 1800 },
    finishes: [
      { id: 'light', name: 'Light', swatch: '#f1f1f3' },
      { id: 'dark', name: 'Dark', swatch: '#2a2a2d' },
    ],
    size: [288, 191.6, 4.4],
    anchor: [0, 0, 0],
    radius: 1.76,
  },
  {
    id: 'card',
    name: 'Card',
    family: 'flat',
    screen: { width: 2400, height: 3000 },
    finishes: [
      { id: 'white', name: 'White core', swatch: '#f4f3f0' },
      { id: 'black', name: 'Black core', swatch: '#1b1b1c' },
    ],
    size: [200, 250, 3],
    anchor: [0, 0, 0],
    radius: 1.62,
  },
  {
    id: 'tv',
    name: 'TV 65',
    family: 'flat',
    screen: { width: 3840, height: 2160 },
    finishes: [
      { id: 'graphite', name: 'Graphite', swatch: '#3a3b3e' },
      { id: 'silver', name: 'Silver', swatch: '#d9dadc' },
    ],
    size: [1450.6, 883, 296],
    anchor: [0, -0.31, 0],
    radius: 8.5,
  },
]
