import { AFTER_DARK } from './after-dark'
import { ANNOUNCE } from './announce'
import { CLOSE } from './close'
import { DAYLIGHT } from './daylight'
import { IN_MOTION } from './in-motion'
import { PAPER } from './paper'
import { STILL_LIFE } from './still-life'
import { WORKPLACE } from './workplace'
import type { Template, TemplateCollection } from './types'

export { type Known, applyTemplate, applyTemplateLook, ownPictures, posterOf } from './apply'
export type { Template, TemplateCategory, TemplateCollection } from './types'
export { type Wish, type Wishes, leftOut, pictureName, wishesOf } from './wishes'
export { type OwnWork, type Written, ownWords, ownWork, sampleTexts } from './words'

/** Shown ahead of the collections, with one or two pictures out of each. */
const FRONT = 'front'

export const COLLECTIONS: TemplateCollection[] = [
  { id: FRONT, name: 'Start here', description: 'Twelve to begin with, one or two from every collection below.' },
  { id: 'close', name: 'Close-ups', description: 'Macro shots with a shallow focus. One detail, everything else falls away.' },
  { id: 'still-life', name: 'Still life', description: 'Stone, sand, plaster and water. The product as an object in a composed scene.' },
  { id: 'announce', name: 'Announce', description: 'Pictures with words and glass, sized for stores, posts and link previews.' },
  { id: 'in-motion', name: 'In motion', description: 'Short films with camera moves, focus pulls and cuts. Press play, swap the recording, export.' },
  { id: 'daylight', name: 'Daylight', description: 'Sun through blinds, windows and leaves. Warm, calm pictures with long shadows.' },
  { id: 'after-dark', name: 'After dark', description: 'Moonlight, neon and screens that light their surroundings. Made for dark interfaces.' },
  { id: 'workplace', name: 'Workplace', description: 'Laptops, displays and tablets where the work happens. For dashboards, editors and websites.' },
  { id: 'paper', name: 'Paper', description: 'Seamless colour, one soft light and room to breathe. For launches, stores and slides.' },
]

/** Whether somebody stays is decided by these. */
const FIRST = [
  ...['crown', 'house-of-cards', 'field-kit', 'two-lenses', 'sky-to-seabed', 'half-in-shadow'],
  ...['printed-word', 'one-afternoon', 'first-snow', 'sundial', 'blue-link-card', 'turn-the-dial'],
]

/** The collections from left to right, so that no two neighbours have one colour. What is not named here comes last. */
const REST = [
  ...['key-row', 'bird-macro', 'both-sides', 'thin-edge'],
  ...['madder-steps', 'before-sunrise', 'sand-and-sky', 'green-arch', 'slate-stack'],
  ...['leaf-shade', 'desk-and-pocket', 'bread-on-time', 'store-set', 'night-story'],
  ...['plain-words', 'three-cuts', 'timer-unfolds', 'tide-glide', 'five-in-a-row', 'lid-at-eight'],
  ...['breakfast-table', 'door-ajar', 'under-the-tree'],
  ...['neon-canal', 'lights-out'],
  ...['picture-shelf', 'four-sizes', 'bakery-counter', 'sorting-office'],
  ...['red-booklet', 'grey-cloth', 'class-photo', 'yellow-sheet', 'bottle-green', 'plaster-cast'],
]

const ALL = [...PAPER, ...DAYLIGHT, ...STILL_LIFE, ...CLOSE, ...AFTER_DARK, ...WORKPLACE, ...ANNOUNCE, ...IN_MOTION]
const named = (ids: string[]) => ids.flatMap((id) => ALL.find((t) => t.id === id) ?? [])
/** In front it can still be found by the name of the collection it came from. */
const toFront = (t: Template): Template => ({ ...t, collection: FRONT, tags: [...t.tags, t.collection ?? ''] })
const rest = [...new Set([...named(REST), ...ALL.filter((t) => !FIRST.includes(t.id))])]

/** In gallery order. */
export const TEMPLATES: Template[] = [
  ...named(FIRST).map(toFront),
  ...COLLECTIONS.flatMap((c) => rest.filter((t) => t.collection === c.id)),
]

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id)
