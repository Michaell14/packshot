import type { ProjectInput } from '@packshot/core'

/**
 * The picture that takes every shape. It was composed by hand for a wide frame, for 4:3 and for a portrait. Where the
 * camera, the phone and the words go in all the others is left to Packshot, which starts from the closest of the three.
 */
export const PARCEL: ProjectInput = {
  id: 'parcel',
  name: 'A door for every parcel',
  canvas: { width: 1920, height: 1080 },
  assets: [{ id: 'parcel-wall', kind: 'image', src: 'samples/parcel-wall.webp', width: 1206, height: 2622 }],
  shots: [
    {
      id: 'main',
      devices: [{ id: 'phone', model: 'iphone-17', finish: 'black', screen: { assetId: 'parcel-wall' } }],
      camera: { yaw: -10, pitch: 4, zoom: 1, lens: 60, panX: -0.86, panY: -0.03 },
      background: { color: '#98dfbe' },
      // From the left and low, so that the phone throws its shadow on the wall behind it, away from the words.
      lighting: { rig: 'sunlight', key: { azimuth: -44, elevation: 27, intensity: 2.6, softness: 0.05 } },
      set: { id: 'shelf', surface: 'matte', color: '#0c4a39', scale: 1.6 },
      layers: [
        {
          id: 'headline',
          type: 'text',
          text: 'A door for every parcel',
          font: 'Bricolage Grotesque',
          weight: 800,
          size: 0.22,
          width: 0.5,
          leading: 0.9,
          x: 0.055,
          y: 0.45,
          align: 'left',
          depth: 'behind',
          color: '#06352a',
        },
      ],
      compositions: [
        {
          aspect: 4 / 3,
          camera: { zoom: 1.02, panX: -0.79, panY: -0.03, panZ: 0 },
          layers: { headline: { x: 0.06, y: 0.42, size: 0.185, width: 0.56 } },
        },
        {
          aspect: 0.8,
          camera: { zoom: 0.9, panX: -0.2, panY: 0.36, panZ: 0 },
          layers: { headline: { x: 0.065, y: 0.15, size: 0.115, width: 0.88 } },
        },
      ],
    },
  ],
}
