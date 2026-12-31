import type { DeviceInfo } from './types'

/** Desktop displays. The stand stays on the desk while the panel tilts. */
export const DISPLAYS: DeviceInfo[] = [
  {
    id: 'studio-display',
    name: 'Studio Display',
    family: 'display',
    screen: { width: 5120, height: 2880 },
    finishes: [{ id: 'silver', name: 'Silver', swatch: '#d9dadc' }],
    size: [622.7, 478.5, 168],
    anchor: [0, -0.58, 0],
    radius: 3.95,
    pose: ['tilt'],
    year: 2026,
  },
  {
    id: 'studio-display-xdr',
    name: 'Studio Display XDR',
    family: 'display',
    screen: { width: 5120, height: 2880 },
    finishes: [{ id: 'silver', name: 'Silver', swatch: '#d9dadc' }],
    size: [622.7, 531, 213.8],
    anchor: [0, -0.84, 0],
    radius: 4.1,
    pose: ['tilt'],
    year: 2026,
  },
  {
    id: 'monitor-32',
    name: 'Monitor 32',
    family: 'display',
    screen: { width: 3840, height: 2160 },
    finishes: [
      { id: 'graphite', name: 'Graphite', swatch: '#4a4b4f' },
      { id: 'silver', name: 'Silver', swatch: '#dcdde0' },
      { id: 'white', name: 'White', swatch: '#f1f0ed' },
    ],
    size: [713.6, 539.2, 236],
    anchor: [0, -0.68, 0],
    radius: 4.5,
    pose: ['tilt'],
  },
]
