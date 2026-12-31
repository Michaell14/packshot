import { z } from 'zod'
import { getPath, setPath } from '../anim'
import type { Shot } from '../schema'

/**
 * Partial updates in the vocabulary of the project schema. Input schemas are
 * derived from it, so ranges and names can never drift apart.
 */

export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T

type PatchShape<S extends z.ZodObject> = {
  [K in keyof S['shape']]: z.ZodOptional<z.ZodType<DeepPartial<z.output<S['shape'][K]>>>>
}

function strip(schema: z.core.$ZodType, docs: Record<string, string>, path: string): z.ZodType {
  const at = (key: string) => (path ? `${path}.${key}` : key)
  const plain = (): z.ZodType => {
    if (schema instanceof z.ZodDefault || schema instanceof z.ZodPrefault || schema instanceof z.ZodOptional)
      return strip(schema.unwrap(), docs, path)
    if (schema instanceof z.ZodObject)
      return z.strictObject(
        Object.fromEntries(Object.entries(schema.shape).map(([k, v]) => [k, strip(v, docs, at(k)).optional()])),
      )
    // Several AI clients reject tuple schemas, a fixed-length array says the same.
    if (schema instanceof z.ZodTuple) return z.array(schema.def.items[0] as z.ZodType).length(schema.def.items.length)
    return schema as z.ZodType
  }
  const out = plain()
  return docs[path] ? out.describe(docs[path]) : out
}

/** Every field of `schema`, optional and without defaults. `docs` describes fields by dotted path. */
export function patchShape<S extends z.ZodObject, Skip extends string = never>(
  schema: S,
  docs: Record<string, string>,
  skip: readonly Skip[] = [],
): Omit<PatchShape<S>, Skip> {
  const entries = Object.entries(schema.shape).filter(([k]) => !skip.includes(k as Skip))
  return Object.fromEntries(entries.map(([k, v]) => [k, strip(v, docs, k).optional()])) as Omit<PatchShape<S>, Skip>
}

type Bag = Record<string, unknown>
const isBag = (v: unknown): v is Bag => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Deep merge. Arrays are replaced, `undefined` is skipped, and an unchanged branch keeps its identity. */
export function mergePatch<T>(base: T, patch: DeepPartial<NoInfer<T>>): T {
  if (!isBag(base) || !isBag(patch)) return (patch === undefined ? base : patch) as T
  let out: Bag = base
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    const next = isBag(base[key]) ? mergePatch(base[key], value as Bag) : value
    if (JSON.stringify(next) === JSON.stringify(base[key])) continue
    if (out === base) out = { ...base }
    out[key] = next
  }
  return out as T
}

/** Dotted paths of every leaf in a patch. */
export function leaves(patch: unknown, prefix = ''): string[] {
  if (!isBag(patch)) return prefix && patch !== undefined ? [prefix] : []
  return Object.entries(patch).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k))
}

export function show(value: unknown): string {
  if (typeof value === 'number') return String(Number(value.toFixed(3)))
  if (typeof value === 'string') return value.length > 48 ? `"${value.slice(0, 45)}..."` : value || 'none'
  if (value === true) return 'on'
  if (value === false) return 'off'
  if (value === null || value === undefined) return 'none'
  if (Array.isArray(value)) {
    if (value.every((v) => typeof v === 'number')) return `[${value.map(show).join(', ')}]`
    return value.map((v) => (isBag(v) && 'color' in v ? show(v.color) : show(v))).join(', ')
  }
  return JSON.stringify(value)
}

/** "yaw 0 to 30, zoom 1 to 1.4", or an empty string when nothing changed. */
export function describeChange(before: unknown, after: unknown, paths: string[]): string {
  return paths
    .filter((p) => JSON.stringify(getPath(before, p)) !== JSON.stringify(getPath(after, p)))
    .map((p) => `${p} ${show(getPath(before, p))} to ${show(getPath(after, p))}`)
    .join(', ')
}

/** Warns about fields whose keyframes will hide a plain value. */
export function animatedNote(shot: Shot, base: string, paths: string[]): string {
  const animated = Object.keys(shot.tracks).filter((track) => shot.tracks[track].length)
  const hidden = paths
    .map((p) => (base ? `${base}.${p}` : p))
    .flatMap((p) => animated.filter((track) => track === p || track.startsWith(`${p}.`)))
  if (!hidden.length) return ''
  const one = hidden.length === 1
  return ` ${hidden.join(', ')} ${one ? 'is' : 'are'} animated, so keyframes still decide ${one ? 'its' : 'their'} value: use animate to change them or clear_animation to remove them.`
}

/** Applies a patch to one branch of a shot and reports it. */
export function patchShot<T>(
  shot: Shot,
  path: string,
  patch: DeepPartial<T>,
): { shot: Shot; changes: string; note: string } {
  const before = getPath(shot, path) as T
  const after = mergePatch(before, patch)
  const paths = leaves(patch)
  return {
    shot: setPath(shot, path, after),
    changes: describeChange(before, after, paths),
    note: animatedNote(shot, path, paths),
  }
}
