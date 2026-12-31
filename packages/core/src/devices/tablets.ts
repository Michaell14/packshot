import type { DeviceInfo, FinishInfo } from './types'

const PRO: FinishInfo[] = [
  { id: 'space-black', name: 'Space black', swatch: '#3d3b3d' },
  { id: 'silver', name: 'Silver', swatch: '#e5e6e7' },
]

const AIR: FinishInfo[] = [
  { id: 'blue', name: 'Blue', swatch: '#dae7e8' },
  { id: 'purple', name: 'Purple', swatch: '#e3dee9' },
  { id: 'starlight', name: 'Starlight', swatch: '#e7e2db' },
  { id: 'space-gray', name: 'Space gray', swatch: '#767478' },
]

/** Tablets, portrait. Rotate the device a quarter turn for landscape. */
export const TABLETS: DeviceInfo[] = [
  {
    id: 'ipad-pro-13',
    name: 'iPad Pro 13',
    family: 'tablet',
    screen: { width: 2064, height: 2752 },
    finishes: PRO,
    size: [215.53, 281.58, 5.13],
    anchor: [0, 0, 0],
    radius: 1.8,
    year: 2025,
  },
  {
    id: 'ipad-pro-11',
    name: 'iPad Pro 11',
    family: 'tablet',
    screen: { width: 1668, height: 2420 },
    finishes: PRO,
    size: [177.51, 249.7, 5.27],
    anchor: [0, 0, 0],
    radius: 1.56,
    year: 2025,
  },
  {
    id: 'ipad-air-13',
    name: 'iPad Air 13',
    family: 'tablet',
    screen: { width: 2048, height: 2732 },
    finishes: AIR,
    size: [215, 280.66, 6.12],
    anchor: [0, 0, 0],
    radius: 1.8,
    year: 2026,
  },
  {
    id: 'ipad-air-11',
    name: 'iPad Air 11',
    family: 'tablet',
    screen: { width: 1640, height: 2360 },
    finishes: AIR,
    size: [178.52, 247.64, 6.12],
    anchor: [0, 0, 0],
    radius: 1.56,
    year: 2026,
  },
]
