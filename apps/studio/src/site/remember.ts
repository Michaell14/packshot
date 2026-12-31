import type { Kind } from './print/scenes'

/**
 * What the visitor has made of the page, for as long as the tab is open. Whoever comes back from the studio, or reloads,
 * finds their paper and their screenshot again. Nothing leaves the browser. The file cannot go with the tab. The first
 * page clears it away when somebody comes back a day later.
 */

const CACHE = 'packshot-visit'
const DAY = 86_400_000

export function note(name: string, value: unknown) {
  try {
    if (value === null) sessionStorage.removeItem(`packshot-${name}`)
    else sessionStorage.setItem(`packshot-${name}`, JSON.stringify(value))
  } catch {
    // Without storage the page forgets, as every page would.
  }
}

export function noted<T>(name: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(`packshot-${name}`) ?? 'null')
  } catch {
    return null
  }
}

/** A screenshot that is kept: when it was, which is its address, what it is called, and the device it goes on. */
interface Kept {
  at: number
  name: string
  kind: Kind
}

/** The device that the visitor's screenshot goes on, or null if this tab has none. */
export const ownKind = () => noted<Kept>('own')?.kind ?? null

const addressOf = (at: number) => `/own-screenshot/${at}`

/** Clears away the files of tabs that are long gone. */
export async function clearOld(): Promise<void> {
  if (!(await caches.has(CACHE))) return
  const cache = await caches.open(CACHE)
  const mine = noted<Kept>('own')?.at
  for (const { url } of await cache.keys()) {
    const at = Number(url.split('/').at(-1))
    if (at !== mine && Date.now() - at > DAY) await cache.delete(url)
  }
}

let asked = 0

export async function keepOwn(own: { file: File; kind: Kind } | null): Promise<void> {
  const mine = ++asked
  const before = noted<Kept>('own')
  note('own', null)
  const cache = await caches.open(CACHE)
  if (before) await cache.delete(addressOf(before.at))
  if (!own) return
  const at = Date.now()
  await cache.put(addressOf(at), new Response(own.file))
  // Taken away again while it was being written, or followed by another one.
  if (mine !== asked) return void (await cache.delete(addressOf(at)))
  note('own', { at, name: own.file.name, kind: own.kind })
}

export async function keptOwn(): Promise<File | null> {
  const own = noted<Kept>('own')
  if (!own) return null
  const cache = await caches.open(CACHE)
  const file = await (await cache.match(addressOf(own.at)))?.blob()
  return file ? new File([file], own.name, { type: file.type }) : null
}

/**
 * The studio takes a moment to start. It shows the picture that somebody came from until it has one of its own, see
 * `editor/address.ts`. `of` says which picture that is for a link.
 */
export function leavePictures(of = (link: HTMLAnchorElement) => link.dataset.picture) {
  document.addEventListener('click', ({ target, ctrlKey, metaKey, shiftKey }) => {
    const link = (target as Element).closest<HTMLAnchorElement>('a[href*="/editor/"]')
    if (!link || ctrlKey || metaKey || shiftKey) return
    const picture = of(link)
    note('arriving', picture ? new URL(picture, document.baseURI).href : null)
  })
}
