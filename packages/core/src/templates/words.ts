import { type Keyframe, type Project, type Shot, TextLayer } from '../schema'
import type { Template } from './types'

type KeyframeInput = Pick<Keyframe, 't' | 'v'> & Partial<Keyframe>

const { text: NEW_TEXT } = TextLayer.parse({ id: 'new', type: 'text' })

const known = new WeakMap<readonly Template[], ReadonlySet<string>>()

/** Everything written in some templates. */
function wordsOf(templates: readonly Template[]): ReadonlySet<string> {
  let words = known.get(templates)
  if (!words) {
    const layers = templates.flatMap(({ project }) => (project.shots ?? []).flatMap(({ layers = [] }) => layers))
    known.set(templates, (words = new Set(layers.flatMap((l) => (l.type === 'text' && l.text) || []))))
  }
  return words
}

/** Whether nobody wrote this: a template of ours says it, or a new text does before anybody typed. */
const isSample = (text: string, templates: readonly Template[]) => text === NEW_TEXT || wordsOf(templates).has(text)

/** The texts of a shot that show, the largest first. That is the order they are read in. */
const textsOf = ({ layers }: Shot): TextLayer[] =>
  layers.flatMap((l) => (l.type === 'text' && l.visible ? [l] : [])).toSorted((a, b) => b.size - a.size)

/** Texts in some shots that still say what a template of ours said, or what a new text says before anybody typed. */
export function sampleTexts(shots: readonly Shot[], templates: readonly Template[]): { shotId: string; layer: TextLayer }[] {
  return shots.flatMap(({ id: shotId, layers }) =>
    layers.flatMap((layer) =>
      layer.type === 'text' && layer.visible && isSample(layer.text, templates) ? [{ shotId, layer }] : [],
    ),
  )
}

/** What somebody wrote into one shot, the headline first. */
export interface Written {
  words: string[]
  /** What the shot has on its screens. */
  pictures: ReadonlySet<string>
}

const picturesOf = ({ devices }: Shot) =>
  new Set(devices.flatMap((d) => [d.screen.assetId, d.screen2?.assetId]).filter((id) => !!id) as string[])

/** The words of their own that people have in a project, shot by shot. */
export const ownWords = ({ shots }: Project, templates: readonly Template[]): Written[] =>
  shots.flatMap((shot) => {
    const words = textsOf(shot).flatMap(({ text }) => (text.trim() && !isSample(text, templates) ? [text] : []))
    return words.length ? [{ words, pictures: picturesOf(shot) }] : []
  })

/**
 * Writes somebody's words where a template has its own: the headline into the first text, the line below it into the
 * second. Words stay with their picture. What a template says in several places is still the same everywhere, and it
 * keeps its samples only where nothing is left to say.
 */
export function withWords(shots: Shot[], written: readonly Written[]): Shot[] {
  const texts = new Map(shots.map((shot) => [shot, textsOf(shot)]))
  const open = shots.filter((shot) => texts.get(shot)!.length)
  if (!written.length || !open.length) return shots
  const pairs = new Map<Shot, Written>()
  const pair = (match: (shot: Shot, own: Written) => boolean) => {
    for (const own of written) {
      if ([...pairs.values()].includes(own)) continue
      const shot = open.find((x) => !pairs.has(x) && match(x, own))
      if (shot) pairs.set(shot, own)
    }
  }
  pair((shot, { pictures }) => [...picturesOf(shot)].some((id) => pictures.has(id)))
  pair(() => true)

  const said = new Map<string, string>()
  const now = new Map<TextLayer, string>()
  const say = (layer: TextLayer, words: string) => {
    now.set(layer, words)
    if (!said.has(layer.text)) said.set(layer.text, words)
  }
  for (const [shot, { words }] of pairs)
    for (const [i, layer] of texts.get(shot)!.slice(0, words.length).entries()) say(layer, words[i])
  const left = [...new Set(written.flatMap((w) => w.words))].filter((w) => ![...now.values()].includes(w))
  for (const layer of open.flatMap((shot) => texts.get(shot)!)) {
    if (now.has(layer)) continue
    const words = said.get(layer.text) ?? left.shift()
    if (words !== undefined) say(layer, words)
  }
  return shots.map((shot) => ({
    ...shot,
    layers: shot.layers.map((l) => (l.type === 'text' && now.has(l) ? { ...l, text: now.get(l)! } : l)),
  }))
}

/** What people made themselves and a whole template would replace. */
export interface OwnWork {
  /** Words they wrote. */
  words: string[]
  /** Whether they made something move. */
  moves: boolean
}

/** Finds words and movement in a project that do not come from one of `templates`. */
export function ownWork({ shots }: Project, templates: readonly Template[]): OwnWork {
  const words = wordsOf(templates)
  const moves = new Set<string>()
  for (const { project } of templates)
    for (const { tracks } of project.shots ?? [])
      for (const keys of Object.values(tracks ?? {})) moves.add(signature(keys))
  const texts = shots.flatMap((s) => s.layers.flatMap((l) => (l.type === 'text' && l.text.trim() ? [l.text] : [])))
  return {
    words: [...new Set(texts)].filter((t) => !words.has(t)),
    moves: shots.some((s) => Object.values(s.tracks).some((keys) => keys.length > 0 && !moves.has(signature(keys)))),
  }
}

/** The same keys read the same, whether or not somebody spelled out the usual curve. */
const signature = (keys: readonly KeyframeInput[]) => JSON.stringify(keys.map(({ t, v, ease = 'smooth' }) => [t, v, ease]))
