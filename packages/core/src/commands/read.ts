import { z } from 'zod'
import { DEVICES } from '../catalog'
import { LAYER_MOVES, MOVES } from '../moves'
import { ANIMATED_PRESETS } from '../presets/backgrounds'
import { FONT_PRESETS, fontWeights } from '../presets/fonts'
import { RIG_PRESETS } from '../presets/lighting'
import { MOTION_STYLES } from '../presets/motion'
import { SET_PRESETS, SURFACE_PRESETS } from '../presets/sets'
import { SONG_PRESETS, secondsIn } from '../presets/songs'
import type { Asset } from '../schema'
import { TEMPLATES } from '../templates'
import { describeProject, describeShot } from './describe'
import { findShot } from './find'
import { words } from './help'
import { CAMERA_ANGLES } from './look'
import { show } from './patch'
import { shotRef } from './project'
import { type CommandContext, defineCommand } from './types'

const CATALOGUE: Record<string, (context: CommandContext) => { id: string; description: string }[]> = {
  templates: ({ templates = [] }) =>
    [...templates, ...TEMPLATES].map((t) => ({ id: t.id, description: `${t.name}, ${t.kind}. ${t.description}` })),
  rigs: () => RIG_PRESETS,
  sets: () => SET_PRESETS,
  surfaces: () => SURFACE_PRESETS,
  backdrops: () => ANIMATED_PRESETS,
  fonts: ({ fonts = [] }) => {
    const weights = (family: string, files?: readonly Asset[]) => `weights ${fontWeights(family, files).join(' to ')}.`
    return [
      ...[...new Set(fonts.flatMap((a) => a.font?.family ?? []))].map((family) => ({
        id: family,
        description: `added by the person, ${weights(family, fonts)}`,
      })),
      ...FONT_PRESETS.map((f) => ({ id: f.family, description: `${f.category}, ${weights(f.family)}` })),
    ]
  },
  motion: () => MOTION_STYLES,
  moves: () => [...MOVES, ...LAYER_MOVES],
  songs: () =>
    SONG_PRESETS.map((s) => ({
      id: s.id,
      description: `"${s.name}". ${s.mood}. ${s.tempo} beats per minute, a bar of ${s.bar} lasts ${show((60 / s.tempo) * s.bar)} s. ${show(Number(secondsIn(s).toFixed(1)))} s long, repeats without a gap.`,
    })),
  angles: () => Object.entries(CAMERA_ANGLES).map(([id, a]) => ({ id, description: a.description })),
}

const familyList = () => [...new Set(DEVICES.map((d) => d.family))].join(', ')

const KINDS = Object.keys(CATALOGUE) as [string, ...string[]]

/** Commands that only look. */
export const readCommands = [
  defineCommand({
    name: 'get_project',
    title: 'Read the project',
    description:
      'Start here, and come back when the person may have edited by hand. Returns every shot with its devices, camera, light, layers and animation, and the ids other tools take.',
    reads: true,
    input: z.strictObject({
      shot: shotRef.describe('Limit the answer to one shot, by id, name or number.'),
      full: z.boolean().optional().describe('Return the complete JSON instead of a summary. Long, rarely needed.'),
    }),
    apply(project, { shot: ref, full }, { shotId }) {
      const shot = ref === undefined ? undefined : findShot(project, ref, shotId)
      const summary = full
        ? JSON.stringify(shot ?? project)
        : shot
          ? describeShot(project, shot, shotId)
          : describeProject(project, shotId)
      return { project, summary, ids: shot ? { shot: shot.id } : {} }
    },
  }),

  defineCommand({
    name: 'list_devices',
    title: 'List devices',
    description: 'List the models and finishes that set_device and add_device take, with the size of their screens. Narrow it with search or family.',
    reads: true,
    offline: true,
    input: z.strictObject({
      search: z.string().optional().describe('Words to match, for example "pro" or "ipad".'),
      family: z.enum([...new Set(DEVICES.map((d) => d.family))]).optional(),
    }),
    apply(project, { search, family }) {
      const wanted = words(search ?? '')
      const hits = DEVICES.filter((d) => {
        const own = words(`${d.id} ${d.name} ${d.family}`)
        return (!family || d.family === family) && wanted.every((w) => own.some((o) => o.startsWith(w)))
      })
      const lines = hits.map(
        (d) =>
          `${d.id}: ${d.name}, ${d.family}, ${d.screen.width} x ${d.screen.height}${d.pose ? `, pose ${d.pose.join(' ')}` : ''}, finishes ${d.finishes.map((f) => f.id).join(' ')}`,
      )
      return { project, summary: lines.join('\n') || `No device matches. Families: ${familyList()}.`, ids: {} }
    },
  }),

  defineCommand({
    name: 'list_presets',
    title: 'List presets',
    description:
      'List what there is to choose from, with a description of each: templates, built in and saved by the person, light rigs, sets, surfaces, animated backdrops, fonts, songs, camera angles, ready-made moves and motion styles.',
    reads: true,
    offline: true,
    own: true,
    input: z.strictObject({
      kind: z.enum(KINDS).optional().describe('Leave out for everything except templates and fonts.'),
    }),
    apply(project, { kind }, context) {
      const kinds = kind ? [kind] : KINDS.filter((k) => k !== 'templates' && k !== 'fonts')
      const block = (k: string) => {
        const items = CATALOGUE[k](context)
        return `${k}\n${items.map((i) => `  ${i.id}: ${i.description}`).join('\n') || '  none yet'}`
      }
      return { project, summary: kinds.map(block).join('\n'), ids: {} }
    },
  }),
]
