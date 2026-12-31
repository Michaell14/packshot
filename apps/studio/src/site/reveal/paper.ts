import type { ProjectInput } from '@packshot/core'
import { note, noted } from '../remember'
import { PAPERS } from '../shots/papers'
import { hung, REVEAL, still } from '../shots/reveal'
import { swap } from '../swap'

/**
 * The sheet the visitor has put on the roll. The picture of the editor and every link that opens this scene follow it,
 * with or without the camera move.
 */

export type Shape = keyof typeof REVEAL

/** The same condition as for the pictures in the page. */
export const wide = matchMedia('(min-aspect-ratio: 4/5)')
export const shape = (): Shape => (wide.matches ? 'wide' : 'tall')

/** Whoever only wants to know that there is another sheet listens to its `change`. */
export const rolls = document.querySelector<HTMLElement>('.rolls')!
const inputs = [...rolls.querySelectorAll<HTMLInputElement>('input')]
const links = [...document.querySelectorAll<HTMLAnchorElement>('a[data-scene]')]
const editor = document.querySelector<HTMLElement>('.screen picture')!
const [first] = PAPERS

const before = inputs.find((p) => p.value === noted('sheet'))
if (before) before.checked = true

/** The id of the sheet, or an empty string for the one in the opening picture. */
export const chosen = () => {
  const id = inputs.find((p) => p.checked)?.value
  return !id || id === first.id ? '' : id
}

/** The name a file has on this sheet: `wide-last-1200.webp` or `wide-last-sage-1200.webp`. */
export const onSheet = (file: string, id: string) =>
  file.replace(/(-last|\/(?:editor|end)\/(?:wide|tall))(?:-(?!\d)\w+)?/g, `$1${id && `-${id}`}`)

/** The project of the opening on the sheet the visitor has put up. */
export function scene(shape: Shape, id = chosen()) {
  const paper = PAPERS.find((p) => p.id === id)
  return paper ? hung(REVEAL[shape], paper) : structuredClone(REVEAL[shape])
}

/** The same kind of address the editor makes itself when a project is shared. */
async function hashOf(project: ProjectInput) {
  const packed = new Blob([JSON.stringify(project)]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  const bytes = new Uint8Array(await new Response(packed).arrayBuffer())
  return `#project=${btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_' })[c] ?? '')}`
}

function dress() {
  const id = chosen()
  void swap(editor, (file) => onSheet(file, id), () => id === chosen())
}

/**
 * Every door of this scene opens it as it was photographed, on the sheet of the visitor and in the shape of the window.
 * The one in the picture of the editor has the move as well.
 */
export async function point() {
  const id = chosen()
  const project = scene(shape(), id)
  const [film, picture] = await Promise.all([project, still(project)].map(hashOf))
  if (id !== chosen()) return
  for (const link of links) link.href = link.href.replace(/#.*$/, link.dataset.scene === 'film' ? film : picture)
}

/** Calls `change` with every new sheet, and keeps the rest of the page in step. */
export function followPaper(change: (id: string) => void, signal?: AbortSignal) {
  const hang = () => {
    note('sheet', chosen() || null)
    change(chosen())
    dress()
    // An older browser cannot pack the project. The links then open the scene on the first sheet.
    void point().catch(() => {})
  }
  for (const input of inputs) input.addEventListener('change', hang, { signal })
  if (chosen()) dress()
  // The links in the page open the scene for wide windows.
  if (chosen() || shape() !== 'wide') void point().catch(() => {})
}
