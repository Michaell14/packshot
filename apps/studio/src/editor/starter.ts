import { type Project, createId, createProject } from '@packshot/core'
import { samples } from './subject/samples'

/** What people see the first time: a finished picture to change, never an empty stage. */
export function starterProject(): Project {
  const sample = samples.find((a) => a.id === 'tide-chart')
  return createProject({
    assets: sample ? [sample] : [],
    shots: [
      {
        id: createId('shot'),
        devices: [
          {
            id: createId('dev'),
            model: 'iphone-17-pro',
            finish: 'deep-blue',
            // Lying back, where the light through the leaves falls.
            rotation: [-72, 0, 0],
            screen: { assetId: sample?.id ?? null },
          },
        ],
        camera: { yaw: -34, pitch: 28, zoom: 1.22, panX: 0.03, panY: 0.02, lens: 85 },
        lighting: { rig: 'window', brightness: 125, gobo: { pattern: 'leaves', softness: 0.1, strength: 0.7, scale: 1.4 } },
        focus: { enabled: true, strength: 3 },
        background: {
          type: 'gradient',
          gradient: {
            kind: 'radial',
            centerX: 0.5,
            centerY: 0.42,
            radius: 0.95,
            stops: [
              { color: '#e4f1f5', pos: 0 },
              { color: '#a9cfdf', pos: 1 },
            ],
          },
        },
      },
    ],
  })
}
