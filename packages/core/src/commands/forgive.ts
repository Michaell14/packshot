import { z } from 'zod'

/**
 * What a model writes when it guesses at an input instead of reading the
 * schema. Where only one thing can be meant it is put right, not refused.
 */

/** What a table has for a word somebody wrote, which may be "constructor". */
export const entry = <T>(table: Record<string, T>, word: string): T | undefined =>
  Object.hasOwn(table, word) ? table[word] : undefined

const plain = (key: string) => key.toLowerCase().replace(/colour/g, 'color').replace(/[^a-z0-9]/g, '')

/** Other words for an input. The first one the tool has is meant. */
const OTHER_WORDS: Record<string, readonly string[]> = {
  set: ['id'],
  preset: ['id', 'rig', 'angle', 'move', 'template'],
  name: ['id', 'rig', 'model', 'move', 'template', 'search'],
  query: ['search'],
  id: ['rig', 'move', 'template'],
  light: ['rig'],
  lighting: ['rig'],
  view: ['angle'],
  file: ['source'],
  path: ['source'],
  url: ['source'],
  src: ['source'],
  media: ['source'],
  asset: ['source'],
  assetid: ['source'],
  picture: ['source'],
  image: ['source'],
  video: ['source'],
  music: ['source'],
  audio: ['source'],
  title: ['text', 'name'],
  headline: ['text'],
  content: ['text'],
  caption: ['text'],
  fill: ['color'],
  shotid: ['shot'],
  layerid: ['layer'],
  deviceid: ['device'],
  device: ['model'],
  colors: ['stops'],
  value: ['v'],
  easing: ['ease'],
  seconds: ['duration', 't'],
  length: ['duration'],
  time: ['at', 't'],
  start: ['at', 'trim'],
  aspect: ['format'],
  ratio: ['format'],
  fontfamily: ['font'],
  family: ['font'],
  fontsize: ['size'],
  fontweight: ['weight'],
  letterspacing: ['tracking'],
  lineheight: ['leading'],
  alignment: ['align'],
  textalign: ['align'],
  animation: ['reveal'],
  focallength: ['lens'],
  blur: ['softness', 'radius', 'strength'],
  warmth: ['temperature'],
  intensity: ['strength', 'amount', 'opacity'],
  strength: ['amount', 'intensity', 'opacity'],
  amount: ['strength', 'intensity', 'opacity'],
  opacity: ['strength', 'amount', 'intensity'],
}

/** The input that is meant by a key the tool does not have. */
export function meant(key: string, known: readonly string[]): string | undefined {
  const word = plain(key)
  return known.find((k) => plain(k) === word) ?? entry(OTHER_WORDS, word)?.find((k) => known.includes(k))
}

/** What a group of inputs is about, for somebody who gives one value instead of the group. */
const MAIN: Record<string, readonly string[]> = {
  number: ['strength', 'amount', 'intensity', 'opacity'],
  string: ['pattern', 'preset', 'kind'],
  boolean: ['enabled'],
}

function asGroup(value: unknown, group: z.ZodObject): unknown {
  const known = Object.keys(group.shape)
  if (Array.isArray(value)) {
    const list = ['stops', 'colors'].find((k) => known.includes(k))
    return list && { [list]: value }
  }
  if (value === false && !known.includes('enabled') && known.includes('pattern')) return { pattern: 'none' }
  const main = MAIN[typeof value]?.find((k) => known.includes(k))
  return main && { [main]: value }
}

const isVector = (v: unknown): v is Record<'x' | 'y' | 'z', number> =>
  typeof v === 'object' && v !== null && Object.keys(v).sort().join() === 'x,y,z'

/** The value that must have been meant, or undefined where that is a guess. `node` is the schema at that place. */
export function repair(value: unknown, issue: z.core.$ZodIssue, node: unknown): unknown {
  if (issue.code === 'invalid_type' && value !== undefined && value !== null) {
    // Some clients send every argument as text.
    if (typeof value === 'string' && issue.expected !== 'string') {
      try {
        return JSON.parse(value)
      } catch {
        // Then it is a word, which may still stand for a group or be the only item of a list.
      }
    }
    if (issue.expected === 'string') return typeof value === 'number' ? String(value) : undefined
    if (issue.expected === 'object' && node instanceof z.ZodObject) return asGroup(value, node)
    if (issue.expected === 'array') return isVector(value) ? [value.x, value.y, value.z] : [value]
  }
  if (typeof value !== 'string') return undefined
  if (issue.code === 'invalid_value') return issue.values.find((v) => plain(String(v)) === plain(value))
  if (issue.code === 'invalid_format' && /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) {
    const hex = value.replace('#', '')
    return `#${hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex}`.toLowerCase()
  }
  return undefined
}

/** Colours alone stand for stops at even distances. */
export function spread(stops: unknown): unknown {
  if (!Array.isArray(stops) || stops.length < 2 || !stops.every((s) => typeof s === 'string')) return stops
  return stops.map((color, i) => ({ color, pos: i / (stops.length - 1) }))
}
