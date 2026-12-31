/**
 * Takes a screenshot wherever on the page it is dropped or pasted. A file that nobody takes would replace the page, and
 * most people miss a phone in a picture at the first try.
 */

export interface Seat {
  /** What gets an outline while a file is over the window. */
  el: HTMLElement
  /** What to do with the file, on a strip below the header. */
  says: string
}

/** Milliseconds after which a file that has stopped reporting its place has left the window. Firefox reports slowly. */
const GONE = 500
/** How long an answer stays. */
const READ = 6000

const typing = 'input:not([type=range], [type=radio], [type=file]), textarea, [contenteditable]'

/** Asks for a picture and hands the one that the visitor chooses to `use`. */
export function pictureInput(use: (file: File) => void): HTMLInputElement {
  const input = document.createElement('input')
  Object.assign(input, { type: 'file', accept: 'image/*' })
  input.addEventListener('change', () => {
    const [file] = input.files ?? []
    // So that the same one can be chosen twice.
    input.value = ''
    if (file) use(file)
  })
  return input
}

/** Returns what opens the files of the visitor and hands the one they choose to `use`. */
export function picker(use: (file: File) => void) {
  const input = pictureInput(use)
  input.hidden = true
  // Some browsers let go of one that is nowhere in the page while it is open.
  document.body.append(input)
  return () => input.click()
}

/**
 * Asks `seat` where a file would go at this moment and hands it to `take`, which answers with a sentence if there is
 * something to say. Returns the same way for a file that comes from somewhere else.
 */
export function catchFiles(seat: () => Seat, take: (file: File) => Promise<string | null>) {
  const strip = document.createElement('p')
  strip.className = 'drop-note'
  strip.role = 'status'
  document.body.append(strip)
  let timer = 0
  let marked: HTMLElement | null = null

  function mark(next: Seat | null) {
    marked?.removeAttribute('data-drop')
    marked = next?.el ?? null
    marked?.setAttribute('data-drop', '')
    strip.textContent = next?.says ?? ''
  }
  const later = (then: () => void, ms: number) => {
    clearTimeout(timer)
    timer = window.setTimeout(then, ms)
  }
  async function receive(file: File) {
    clearTimeout(timer)
    mark(null)
    const answer = await take(file)
    if (!answer) return
    strip.textContent = answer
    later(() => mark(null), READ)
  }

  const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  for (const type of ['dragenter', 'dragover'] as const) {
    document.addEventListener(type, (e) => {
      if (!files(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'copy'
      const next = seat()
      if (next.el !== marked) mark(next)
      later(() => mark(null), GONE)
    })
  }
  document.addEventListener('drop', (e) => {
    if (!files(e)) return
    e.preventDefault()
    const [file] = e.dataTransfer!.files
    if (file) void receive(file)
  })
  document.addEventListener('paste', (e) => {
    const [file] = e.clipboardData?.files ?? []
    if (!file || (e.target as Element | null)?.closest?.(typing)) return
    e.preventDefault()
    void receive(file)
  })
  return receive
}
