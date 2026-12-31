import type { NotedFile } from '@/lib/media'
import { takeFiles } from './place'

/**
 * Receives captures from the Packshot browser extension.
 *
 * The extension's content script shares this window, so its messages carry
 * this window as source and this origin. Frames, openers and other tabs cannot
 * fake that. A file is only taken after a greeting that agreed on a nonce, and
 * each nonce works once.
 */

const CHANNEL = 'packshot-handoff'

interface SentFile {
  name: string
  type: string
  /** A blob, which Chrome can keep on disk. Older versions of the extension send a buffer. */
  buffer: Blob | ArrayBuffer
  /** Pixels per point of the page. It tells a phone from a window as wide, and older versions leave it out. */
  density?: unknown
}

const isSentFile = (f: unknown): f is SentFile =>
  !!f &&
  typeof f === 'object' &&
  'buffer' in f &&
  (f.buffer instanceof Blob || f.buffer instanceof ArrayBuffer) &&
  'name' in f

const toFile = ({ name, type, buffer, density }: SentFile): NotedFile =>
  Object.assign(new File([buffer], String(name), { type: String(type) }), {
    density: typeof density === 'number' && density >= 0.1 && density <= 10 ? density : undefined,
  })

/** Starts listening. Returns a function that stops. */
export function listenToExtension(): () => void {
  const greeted = new Set<string>()
  const answer = (step: 'ready' | 'done', nonce: string, more: object = {}) =>
    window.postMessage({ channel: CHANNEL, step, nonce, ...more }, location.origin)

  const receive = async (event: MessageEvent) => {
    if (event.source !== window || event.origin !== location.origin) return
    const { channel, step, nonce, files } = event.data ?? {}
    if (channel !== CHANNEL || typeof nonce !== 'string') return
    if (step === 'hello') {
      greeted.add(nonce)
      answer('ready', nonce)
    }
    if (step === 'files' && greeted.delete(nonce) && Array.isArray(files)) {
      answer('done', nonce, { count: await takeFiles(files.filter(isSentFile).map(toFile)) })
    }
  }
  window.addEventListener('message', receive)
  return () => window.removeEventListener('message', receive)
}
