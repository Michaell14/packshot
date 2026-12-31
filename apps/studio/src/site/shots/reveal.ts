import type { ProjectInput } from '@packshot/core'
import type { Paper } from './papers'

/**
 * The opening of the website: a finished picture, and one camera move back to
 * the studio it was taken in. Two projects, because a tall window needs its own
 * way there. `scripts/site.mjs` renders them and writes them out as project files.
 */

/** Where the camera is. The phone stands on the origin and does not move. */
interface View {
  pitch: number
  lens: number
  zoom: number
  panX: number
  panY: number
  panZ: number
}

type Curve = [number, number, number, number]

/**
 * How the camera gets from the first view to the last. Zoom eases by ratio and
 * a pan does not, so the two curves of the pan are fitted: the phone drifts from
 * its place in the first picture to its place in the last and never turns back.
 */
interface Path {
  from: View
  to: View
  across: Curve
  up: Curve
}

const PAPER = '#f3dc8c'
const LETTER = {
  id: 'letter',
  kind: 'image' as const,
  name: 'spending-letter.webp',
  src: 'samples/spending-letter.webp',
  width: 1206,
  height: 2622,
}
const DURATION = 7
/** The camera rests for a moment at both ends. */
const [START, END] = [0.4, 6.6]
const EVEN: Curve = [0.35, 0, 0.35, 1]

function reveal(canvas: { width: number; height: number }, { from, to, across, up }: Path): ProjectInput {
  const track = (a: number, b: number, ease: Curve) => [
    { t: START, v: a, ease },
    { t: END, v: b },
  ]
  return {
    name: 'Yellow paper',
    canvas,
    assets: [LETTER],
    shots: [
      {
        id: 'pull-back',
        name: 'Pull back',
        duration: DURATION,
        devices: [
          {
            id: 'phone',
            model: 'iphone-17-pro',
            finish: 'deep-blue',
            rotation: [0, -38, 0],
            screen: { assetId: LETTER.id },
          },
        ],
        camera: { yaw: -14, ...from },
        focus: { enabled: true, strength: 0.4 },
        background: { color: PAPER },
        // The softbox stands behind the phone and to the right, low enough for a shadow as long as the sheet is wide.
        lighting: {
          rig: 'studio',
          key: { azimuth: 105, elevation: 24, intensity: 4, softness: 0.4 },
          shadow: { color: '#3a1c00', opacity: 0.8, contact: 0.9 },
        },
        // A small table for one phone. The closer it all stands, the larger the phone still is from the far end.
        set: { id: 'studio', color: PAPER, scale: 0.5 },
        // Glow belongs to the lamps. In the first picture there are none in view, and black has to stay black.
        effects: { bloom: { enabled: true, strength: 0, threshold: 0.95, radius: 0.9 } },
        tracks: {
          'camera.zoom': track(from.zoom, to.zoom, EVEN),
          'camera.panX': track(from.panX, to.panX, across),
          'camera.panZ': track(from.panZ, to.panZ, across),
          'camera.panY': track(from.panY, to.panY, up),
          'camera.pitch': track(from.pitch, to.pitch, EVEN),
          'camera.lens': track(from.lens, to.lens, EVEN),
          'effects.bloom.strength': track(0, 0.18, EVEN),
        },
      },
    ],
  }
}

/** The same project with another sheet on the roll, named after it. */
export function hung(project: ProjectInput, { name, color }: Pick<Paper, 'name' | 'color'>): ProjectInput {
  const next = structuredClone(project)
  next.name = `${name} paper`
  for (const shot of next.shots!) {
    shot.background = { ...shot.background, color }
    shot.set = { ...shot.set, color }
  }
  return next
}

/** Its first picture alone, for whoever wants to begin with it: nothing moves, and no name on it is taken for theirs. */
export function still({ name: _, ...project }: ProjectInput): ProjectInput {
  return { ...project, shots: project.shots!.map(({ name: _, duration: __, tracks: ___, ...shot }) => shot) }
}

export const REVEAL = {
  wide: reveal(
    { width: 1920, height: 1200 },
    {
      from: { pitch: 9, lens: 70, zoom: 0.6809, panX: -0.9358, panY: 0.0821, panZ: -0.2333 },
      to: { pitch: 12, lens: 40, zoom: 0.147, panX: -3.35, panY: 1.95, panZ: -0.84 },
      across: [0.397, -0.024, 0.485, 0.957],
      up: [0.571, -0.036, 0.393, 0.859],
    },
  ),
  tall: reveal(
    { width: 780, height: 1690 },
    {
      from: { pitch: 9, lens: 70, zoom: 0.855, panX: -0.133, panY: 1.1929, panZ: -0.0332 },
      to: { pitch: 12, lens: 40, zoom: 0.2, panX: -0.4, panY: -0.6, panZ: -0.1 },
      across: [0.372, -0.025, 0.477, 0.958],
      up: [0.718, -0.24, 0.206, 0.617],
    },
  ),
}
