import { z } from 'zod'
import { evaluateShot, getPath, setPath } from './anim'
import { Project, Shot, type Tracks } from './schema'
import { clamp } from './vec'

const wrapped = (node: unknown) =>
  node instanceof z.ZodOptional || node instanceof z.ZodNullable || node instanceof z.ZodDefault || node instanceof z.ZodPrefault

/** The schema of what stands under a key. Of the kinds of layers and backdrops, the first that has it. */
function under(node: unknown, key: string): unknown {
  if (wrapped(node)) return under((node as z.ZodOptional).unwrap(), key)
  if (node instanceof z.ZodPipe) return under(node.out, key)
  if (node instanceof z.ZodObject) return node.shape[key]
  if (node instanceof z.ZodArray) return node.element
  if (node instanceof z.ZodRecord) return node.valueType
  if (node instanceof z.ZodTuple) return node.def.items[Number(key)]
  if (node instanceof z.ZodUnion) return node.options.map((o) => under(o, key)).find(Boolean)
  return undefined
}

/** The schema at the end of a path, without its default. */
function found(root: z.ZodType, path: readonly PropertyKey[]): unknown {
  let node: unknown = root
  for (const key of path) node = under(node, String(key))
  while (wrapped(node)) node = (node as z.ZodOptional).unwrap()
  return node
}

/** Whether a list in a project is one value, like the three numbers of a position, and says nothing without one of them. */
export function isOneValue(path: readonly PropertyKey[]): boolean {
  const node = found(Project, path)
  return (node instanceof z.ZodUnion ? node.options : [node]).some((o) => o instanceof z.ZodTuple)
}

/** The least and the most a number of a shot may be, by its path. Endless where the document sets no limit. */
export function limitsOf(path: string): [least: number, most: number] {
  const node = found(Shot, path.split('.'))
  const { minValue, maxValue } = node instanceof z.ZodNumber ? node : { minValue: null, maxValue: null }
  return [minValue ?? Number.NEGATIVE_INFINITY, maxValue ?? Number.POSITIVE_INFINITY]
}

/**
 * The shot as it is at a moment, for whoever keeps that. A curve can swing past its keys, and further than a field may
 * go when it stands there for good.
 */
export function heldAt(shot: Shot, t: number): Shot {
  let now = evaluateShot(shot, t)
  for (const path of Object.keys(shot.tracks)) {
    const v = getPath(now, path)
    if (typeof v !== 'number') continue
    const [least, most] = limitsOf(path)
    if (v < least || v > most) now = setPath(now, path, clamp(v, least, most))
  }
  return now
}

const isColour = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

/** Whether keyframes hold what belongs into their field. A number in the place of a list would take the editor down. */
export function fitsField(shot: Shot, path: string, keys: Tracks[string]): boolean {
  const value = getPath(shot, path)
  if (value === undefined || value === null) {
    // Nothing is there now, but it can come, like a second screen. What the document has no place for never does.
    const node = found(Shot, path.split('.'))
    if (value === undefined && !node) return true
    if (node instanceof z.ZodNumber) return keys.every((k) => typeof k.v === 'number')
    return node instanceof z.ZodString && keys.every((k) => node.safeParse(k.v).success)
  }
  return keys.every((k) => (typeof value === 'number' ? typeof k.v === 'number' : isColour(value) && isColour(k.v)))
}
