import type { Preset } from '@packshot/core'
import s from './studio.module.css'

/**
 * Real renders of every preset, made by `thumbs/render.mjs`. A preset without
 * one yet falls back to its initial, so adding presets never breaks the grid.
 */
const FILES = import.meta.glob<string>('./thumbs/*/*.webp', { eager: true, query: '?url&no-inline', import: 'default' })

export type ThumbKind = 'rigs' | 'sets' | 'surfaces' | 'animated'

export function Thumb({ kind, preset }: { kind: ThumbKind; preset: Preset }) {
  const src = FILES[`./thumbs/${kind}/${preset.id}.webp`]
  return src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <span className={s.initial}>{preset.name[0]}</span>
}

/** Presets as choices for `Tiles` and `TilePicker`. */
export const presetTiles = (kind: ThumbKind, presets: readonly Preset[]) =>
  presets.map((p) => ({ value: p.id, label: p.name, hint: p.description, thumb: <Thumb kind={kind} preset={p} /> }))
