import type { StageSet } from '../schema'
import type { Preset } from './types'

/** Options that show a set at its best. Good to apply along with the pick. */
export type SetDefaults = Partial<Omit<StageSet, 'id'>>

export interface SetPreset extends Preset {
  defaults?: SetDefaults
}

export const SET_PRESETS: SetPreset[] = [
  { id: 'none', name: 'None', description: 'Devices float over the backdrop. A shadow still falls beneath them.' },
  {
    id: 'cyclorama',
    name: 'Cyclorama',
    description: 'Seamless studio cove that melts into the backdrop with no horizon. The safe choice for clean product shots.',
  },
  {
    id: 'studio',
    name: 'Studio',
    description:
      'A sheet of paper on a table in a dark photo studio. Endless up close. Pull back to show the lamps, stands and the roll. Hides the backdrop and ignores the surface.',
  },
  {
    id: 'floor',
    name: 'Floor',
    description: 'Endless ground that fades into the backdrop far away. Shows off wood, stone and reflections.',
    defaults: { surface: 'concrete' },
  },
  {
    id: 'plinth',
    name: 'Round plinth',
    description: 'Low round pedestal with a soft edge. Lifts one product off the ground and gives it presence.',
  },
  {
    id: 'plinth-square',
    name: 'Square plinth',
    description: 'Solid block with crisp edges, like a gallery stand. Strong in marble, terrazzo or concrete.',
    defaults: { surface: 'marble-white' },
  },
  {
    id: 'steps',
    name: 'Steps',
    description: 'Four broad steps climbing away from the camera. Adds depth and hard shadows behind the devices.',
    defaults: { surface: 'plaster' },
  },
  {
    id: 'slabs',
    name: 'Slab stack',
    description: 'Loose stack of slabs, each slightly turned. Slate ones are split and ragged, all others cut clean.',
    defaults: { surface: 'slate' },
  },
  {
    id: 'rock',
    name: 'Rock',
    description: 'Block of pale stone, broken all around, with a level top for a phone or laptop to rest on. Rugged and natural.',
  },
  {
    id: 'desk',
    name: 'Desk',
    description: 'Table top with a bright room softly out of focus behind it. For everyday, in use scenes. Hides the backdrop.',
    defaults: { surface: 'oak' },
  },
  {
    id: 'arch',
    name: 'Arch',
    description: 'Two rounded arches behind a low round base. Architectural and calm, lovely in plaster with side light.',
    defaults: { surface: 'plaster' },
  },
  {
    id: 'water',
    name: 'Water',
    description: 'Dark water up to a horizon, with a broken mirror image and the path of a lamp. It takes on the backdrop. Ignores the surface.',
  },
  {
    id: 'fabric',
    name: 'Fabric',
    description: 'Satin cloth in soft folds that give way under the devices. Warm and tactile, best seen from above.',
  },
  {
    id: 'dunes',
    name: 'Sand dunes',
    description: 'Rippled sand that the devices sink into, rising to hazy dunes in the distance. Match the backdrop to the sky you want.',
  },
  {
    id: 'shelf',
    name: 'Shelf',
    description: 'Floating board on a wall in the backdrop colour. Shadows fall on the wall behind.',
    defaults: { surface: 'oak' },
  },
]

export const SURFACE_PRESETS: Preset[] = [
  {
    id: 'matte',
    name: 'Matte',
    description: 'Plain painted surface in the set colour. Rock, fabric and dunes wear their own natural material instead.',
  },
  { id: 'plaster', name: 'Plaster', description: 'Hand-trowelled plaster in the set colour. Soft relief that likes side light.' },
  { id: 'concrete', name: 'Concrete', description: 'Smooth cast concrete with fine pores and cloudy tones, tinted by the set colour.' },
  { id: 'marble-white', name: 'White marble', description: 'Polished white stone with grey veins. Bright and premium.' },
  { id: 'marble-dark', name: 'Dark marble', description: 'Polished near-black stone with pale veins. Rich under dark light.' },
  { id: 'oak', name: 'Oak', description: 'Light, warm wood with an open grain and a satin finish.' },
  { id: 'walnut', name: 'Walnut', description: 'Deep brown wood with a calm, flowing grain.' },
  { id: 'slate', name: 'Slate', description: 'Dark blue-grey stone with a fine, split texture.' },
  { id: 'aluminium', name: 'Brushed aluminium', description: 'Fine brushed metal that stretches highlights across the grain.' },
  { id: 'terrazzo', name: 'Terrazzo', description: 'Polished stone chips in pale cement. Playful without being loud.' },
  { id: 'linen', name: 'Linen', description: 'Woven cloth in the set colour with visible threads.' },
  {
    id: 'acrylic',
    name: 'Acrylic',
    description: 'Glossy sheet that mirrors the devices. Black in the dark, clear in front of a light backdrop.',
  },
  { id: 'glass', name: 'Frosted glass', description: 'Pale translucent glass with soft shadows and greenish edges.' },
]
