import type { Lighting } from '../schema'
import type { Preset } from './types'

export interface RigPreset extends Preset {
  /** The key light the rig was designed with, set together with it. */
  key: Pick<Lighting['key'], 'azimuth' | 'elevation' | 'intensity' | 'softness'>
  /** Only works from where the camera is, so it turns with it. An animated camera still moves past the lights. */
  follows?: true
}

/** Studio setups. The panels and flags behind each id live in the engine, in `lighting/rigs.ts`. */
export const RIG_PRESETS: RigPreset[] = [
  {
    id: 'softbox',
    name: 'Softbox',
    description: 'A large soft source on the left and a narrow strip on the right. A safe default for any device.',
    key: { azimuth: -40, elevation: 50, intensity: 2, softness: 0.4 },
  },
  {
    id: 'studio',
    name: 'Table studio',
    description:
      'A big softbox behind on the right, a strip on the left and a box overhead, in a dark room. Made for the studio set, where these lamps can be seen.',
    key: { azimuth: 104, elevation: 30, intensity: 3.4, softness: 0.6 },
  },
  {
    id: 'overhead',
    name: 'Overhead softbox',
    description: 'One big box above and behind that fades towards the camera. Made for laptops and anything lying flat.',
    key: { azimuth: 170, elevation: 66, intensity: 2.2, softness: 0.6 },
  },
  {
    id: 'strips',
    name: 'Twin strips',
    description: 'Two tall strips in a dark room. Draws clean lines down black glass and polished edges.',
    key: { azimuth: -62, elevation: 36, intensity: 2, softness: 0.3 },
    follows: true,
  },
  {
    id: 'rim',
    name: 'Rim light',
    description: 'Lights from behind in a black studio, so only the outline glows. For teasers and dark backdrops.',
    key: { azimuth: 152, elevation: 38, intensity: 1.7, softness: 0.25 },
    follows: true,
  },
  {
    id: 'split',
    name: 'Split light',
    description: 'One side bright, the other lost in shadow. Dramatic, with strong shape.',
    key: { azimuth: -84, elevation: 24, intensity: 2.4, softness: 0.35 },
  },
  {
    id: 'clamshell',
    name: 'Clamshell',
    description: 'A box above the lens and a reflector below. Even and flattering for devices that face the camera.',
    key: { azimuth: 0, elevation: 46, intensity: 1.8, softness: 0.55 },
  },
  {
    id: 'ring',
    name: 'Ring light',
    description: 'A ring around the lens that shows up as a circle in glass. Crisp and frontal.',
    key: { azimuth: 0, elevation: 12, intensity: 1.5, softness: 0.5 },
    follows: true,
  },
  {
    id: 'sweep',
    name: 'Gradient sweep',
    description: 'A wall of light that fades from side to side. Gives metal long, smooth gradients.',
    key: { azimuth: -58, elevation: 42, intensity: 1.8, softness: 0.5 },
  },
  {
    id: 'horizon',
    name: 'Light tunnel',
    description: 'A glowing ceiling and a thin line at the horizon, as in car photography. Follows every curve.',
    key: { azimuth: 20, elevation: 82, intensity: 1.4, softness: 0.8 },
  },
  {
    id: 'tubes',
    name: 'Tube grid',
    description: 'Parallel tubes overhead that repeat in glossy surfaces. Technical and graphic.',
    key: { azimuth: 0, elevation: 80, intensity: 1.5, softness: 0.9 },
  },
  {
    id: 'cyclorama',
    name: 'White cyclorama',
    description: 'A bright white room with black flags that keep the edges defined. For clean product pages.',
    key: { azimuth: -30, elevation: 62, intensity: 0.9, softness: 0.8 },
  },
  {
    id: 'overcast',
    name: 'Overcast',
    description: 'A soft, even sky with hardly any shadow. Neutral and true to colour.',
    key: { azimuth: -20, elevation: 74, intensity: 0.9, softness: 1 },
  },
  {
    id: 'window',
    name: 'Window daylight',
    description: 'Cool light through tall panes on the left with a warm bounce from the room. Natural and calm.',
    key: { azimuth: -72, elevation: 34, intensity: 1.7, softness: 0.18 },
  },
  {
    id: 'sunlight',
    name: 'Clear sun',
    description: 'Hard sun and blue sky with crisp shadows. Pairs well with a light pattern.',
    key: { azimuth: -38, elevation: 48, intensity: 2.2, softness: 0.05 },
  },
  {
    id: 'golden',
    name: 'Golden hour',
    description: 'A low, warm sun and a cool sky on the other side. Long shadows and a cosy mood.',
    key: { azimuth: -104, elevation: 18, intensity: 3, softness: 0.12 },
  },
  {
    id: 'moonlight',
    name: 'Moonlight',
    description: 'A dim blue light from high behind. Quiet, good for dark interfaces.',
    key: { azimuth: 142, elevation: 44, intensity: 2.2, softness: 0.2 },
  },
  {
    id: 'gallery',
    name: 'Gallery spots',
    description: 'Warm spots from the ceiling and one pool of light on the wall of a dim room.',
    key: { azimuth: -26, elevation: 60, intensity: 2.6, softness: 0.15 },
  },
  {
    id: 'neon',
    name: 'Neon duo',
    description: 'Pink from the left, blue from the right. Loud colour for dark devices.',
    key: { azimuth: 128, elevation: 36, intensity: 1.2, softness: 0.4 },
    follows: true,
  },
]

/** Whether a rig is set up around the camera instead of the subject. */
export const rigFollows = (id: string) => RIG_PRESETS.some((r) => r.id === id && r.follows)
