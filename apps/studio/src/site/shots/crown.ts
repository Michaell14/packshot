import { type ProjectInput, templateById } from '@packshot/core'

/** The template "Crown", framed for a whole window with a heading at its foot. */
function crown(width: number, height: number, camera: { zoom: number; panX: number; panY: number }): ProjectInput {
  const { project } = templateById('crown')!
  const [shot] = project.shots!
  // A little deeper than in the template, so that the header can be read on it.
  const background = { color: '#d8431a' }
  const lighting = { key: { azimuth: 64, elevation: 34, softness: 0.25, intensity: 3.2 } }
  return {
    ...project,
    canvas: { width, height },
    shots: [{ ...shot, camera: { ...shot.camera, pitch: 18, ...camera }, background, lighting }],
  }
}

export const CROWN = {
  // The left half stays plain, for the heading in two lines.
  wide: crown(2880, 1800, { zoom: 1.65, panX: -0.62, panY: -0.1 }),
  tall: crown(1290, 2796, { zoom: 1.62, panX: 0.03, panY: -0.16 }),
}
