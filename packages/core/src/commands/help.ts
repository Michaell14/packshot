import { z } from 'zod'
import { meant, repair, spread } from './forgive'
import { CommandError } from './types'

/* -------------------------------------------------------------- matching */

export const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** 0 is unrelated, 1 is identical. */
function similarity(a: string, b: string): number {
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  const spelling = 1 - editDistance(x, y) / Math.max(x.length, y.length, 1)
  const wx = words(a)
  const wy = words(b)
  const shared = wx.filter((w) => wy.includes(w)).length
  return Math.max(spelling, (2 * shared) / Math.max(1, wx.length + wy.length))
}

export function closest(value: string, options: readonly string[], limit = 3): string[] {
  return options
    .map((option) => ({ option, score: similarity(value, option) }))
    .filter((m) => m.score > 0.34)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((m) => m.option)
}

const list = (items: readonly string[], limit = 24) =>
  items.length > limit ? `${items.slice(0, limit).join(', ')} and ${items.length - limit} more` : items.join(', ')

/** "a, b and c" */
export const joined = (items: readonly string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? '')

/** "1 shot", "3 shots" */
export const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

/** "Did you mean a or b?" when something is close, the full choice otherwise. */
export function suggest(value: string, options: readonly string[]): string {
  const near = closest(value, options)
  return near.length ? `Did you mean ${near.join(' or ')}?` : `Choose one of: ${list(options)}.`
}

/** Finds a preset by id or name, forgiving case and punctuation. */
export function pickPreset<T extends { id: string; name: string }>(
  value: string,
  presets: readonly T[],
  what: string,
  kind: string,
): T {
  const key = words(value).join(' ')
  const hit =
    presets.find((p) => p.id === value) ??
    presets.find((p) => words(p.id).join(' ') === key || words(p.name).join(' ') === key)
  if (hit) return hit
  const ids = presets.map((p) => p.id)
  throw new CommandError(
    `There is no ${what} called "${value}". ${suggest(value, ids)} list_presets with kind "${kind}" describes them all.`,
  )
}

/* ------------------------------------------------------------ validation */

type Path = readonly PropertyKey[]
type Bag = Record<PropertyKey, unknown>

const valueAt = (root: unknown, path: Path) =>
  path.reduce<unknown>((node, key) => (node && typeof node === 'object' ? (node as Bag)[key] : undefined), root)

function schemaAt(schema: unknown, path: Path): unknown {
  let node = schema
  for (const key of [...path, null]) {
    while (node instanceof z.ZodOptional || node instanceof z.ZodNullable || node instanceof z.ZodDefault)
      node = node.unwrap()
    if (key === null) return node
    if (node instanceof z.ZodObject) node = node.shape[key as string]
    else if (node instanceof z.ZodArray) node = node.element
    else return undefined
  }
}

/** Rewrites one leaf without touching the original. */
function replaceAt(root: unknown, path: Path, value: unknown): unknown {
  if (!path.length) return value
  const [key, ...rest] = path
  const copy = (Array.isArray(root) ? [...root] : { ...(root as object) }) as Bag
  copy[key] = replaceAt(copy[key], rest, value)
  return copy
}

const fields = (node: unknown) => (node instanceof z.ZodObject ? Object.keys(node.shape) : [])

/** "It belongs in key or gobo.", for an input that a group has and the tool itself does not. */
function groupsWith(key: string, node: unknown): string {
  const groups = fields(node).filter((name) => fields(schemaAt(node, [name])).includes(key))
  return groups.length ? `It belongs in ${groups.join(' or ')}, like {"${groups[0]}": {"${key}": ...}}.` : ''
}

const aOrAn = (noun: string) => `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`

/** One problem as a sentence that says what to do instead. */
export function explain(issue: z.core.$ZodIssue, schema: z.ZodType, input: unknown): string {
  const where = issue.path.join('.')
  const at = where ? `"${where}"` : 'The input'
  const got = valueAt(input, issue.path)
  // An input that takes true or a word says which words as one that only takes words does.
  if (issue.code === 'invalid_union' && got !== undefined) {
    const values = issue.errors.flat().flatMap((e) => (e.code === 'invalid_value' && !e.path.length ? e.values : []))
    if (values.length) return explain({ ...issue, code: 'invalid_value', values }, schema, input)
  }
  switch (issue.code) {
    case 'unrecognized_keys': {
      const node = schemaAt(schema, issue.path)
      const advice = (key: string) => {
        const other = meant(key, fields(node))
        return other ? `Did you mean ${other}?` : groupsWith(key, node) || suggest(key, fields(node))
      }
      return issue.keys.map((key) => `"${where ? `${where}.` : ''}${key}" is not an input. ${advice(key)}`).join(' ')
    }
    case 'too_big':
      if (issue.origin === 'string' || issue.origin === 'array')
        return `${at} is too long: at most ${issue.maximum} ${issue.origin === 'array' ? 'items' : 'characters'}.`
      return `${at} is ${got}, the largest allowed value is ${issue.maximum}.`
    case 'too_small':
      if (issue.origin === 'string' || issue.origin === 'array')
        return `${at} is too short: at least ${issue.minimum} ${issue.origin === 'array' ? 'items' : 'characters'}.`
      return `${at} is ${got}, the smallest allowed value is ${issue.minimum}.`
    case 'invalid_value': {
      const options = issue.values.map(String)
      const near = typeof got === 'string' ? closest(got, options, 1) : []
      return `${at} is ${JSON.stringify(got)}, use one of: ${options.join(', ')}.${near[0] ? ` Closest: ${near[0]}.` : ''}`
    }
    case 'invalid_type': {
      if (got === undefined) return `${at} is required (${issue.expected}).`
      const inside = fields(schemaAt(schema, issue.path))
      return `${at} must be ${aOrAn(issue.expected)}${inside.length ? ` with any of ${joined(inside)}` : ''}, not ${JSON.stringify(got)?.slice(0, 40)}.`
    }
    default:
      return got === undefined ? `${at} is required.` : `${at}: ${issue.message}.`
  }
}

/** A slip can hide another one behind it: text that holds a number that stands for a group. */
const PASSES = 4

/** Puts right what one problem is about, or returns the same input. */
function mend(value: unknown, issue: z.core.$ZodIssue, schema: z.ZodType): unknown {
  const { path } = issue
  const got = valueAt(value, path)
  const node = schemaAt(schema, path)
  if (issue.code === 'unrecognized_keys') {
    const given = { ...(got as Bag) }
    for (const key of issue.keys) {
      const other = meant(key, fields(node))
      if (!other || given[other] !== undefined) continue
      given[other] = given[key]
      delete given[key]
    }
    return replaceAt(value, path, given)
  }
  if (typeof path.at(-1) === 'number' && fields(node).includes('pos')) {
    const list = path.slice(0, -1)
    return replaceAt(value, list, spread(valueAt(value, list)))
  }
  const next = repair(got, issue, node)
  return next === undefined ? value : replaceAt(value, path, next)
}

/** Parses input, repairing harmless slips, or throws an error that says how to fix the call. */
export function parseInput<S extends z.ZodObject>(name: string, schema: S, input: unknown): z.output<S> {
  let value: unknown = input ?? {}
  let result = schema.safeParse(value)
  for (let pass = 0; pass < PASSES && !result.success; pass++) {
    value = result.error.issues.reduce((v, issue) => mend(v, issue, schema), value)
    result = schema.safeParse(value)
  }
  if (result.success) return result.data
  const problems = result.error.issues.slice(0, 6).map((issue) => explain(issue, schema, value))
  throw new CommandError(`${name} was not applied. ${problems.join(' ')}`)
}
