import { COLLECTIONS, type Template, type TemplateCategory, createProject, deviceInfo } from '@packshot/core'
import { KINDS } from '@/lib/kinds'

export type DeviceFilter = (typeof KINDS)[number]['id']

/** What people call a kind of template besides its name. */
const CATEGORY_WORDS: Partial<Record<TemplateCategory, string>> = {
  phone: 'mobile',
  laptop: 'notebook',
  display: 'monitor desktop',
  flat: 'plain window',
  multi: 'group',
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')

const wordsOf = (text: string) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

const shapeOf = (ratio: number) =>
  ratio > 1.05 ? 'landscape wide' : ratio > 0.95 ? 'square' : ratio > 0.6 ? 'portrait' : 'portrait story vertical'

const known = new WeakMap<Template, string[]>()

/** Everything somebody might call a template. */
function wordsFor(t: Template): string[] {
  let words = known.get(t)
  if (!words) {
    const { canvas, shots } = createProject(t.project)
    const models = shots.flatMap((s) => s.devices).map((d) => deviceInfo(d.model).name)
    const collection = COLLECTIONS.find((c) => c.id === t.collection)?.name ?? ''
    words = wordsOf(
      [
        ...[t.name, t.description, collection, ...t.tags, ...new Set(models)],
        KINDS.find((k) => k.id === t.category)?.name,
        CATEGORY_WORDS[t.category],
        shapeOf(canvas.width / canvas.height),
        `${canvas.width}x${canvas.height}`,
        t.kind === 'video' ? 'film video animation motion' : 'picture still image',
      ].join(' '),
    )
    known.set(t, words)
  }
  return words
}

/** Whether every word of `query` begins a word that goes with the template. */
export function matches(t: Template, query: string, device: DeviceFilter = 'all'): boolean {
  if (device !== 'all' && t.category !== device) return false
  const asked = wordsOf(query)
  if (!asked.length) return true
  const words = wordsFor(t)
  return asked.every((w) => words.some((word) => word.startsWith(w)))
}
