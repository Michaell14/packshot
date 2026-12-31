import { type Asset, type Project, usedAssets } from '@packshot/core'
import { useEffect, useState } from 'react'
import { openPicture } from '@/engine/media/picture'
import { getEngine } from '@/store/engine'
import { assetById, useEditor } from '@/store/store'
import { QuotaError, database, fingerprint } from './db'
import { PlainError, notify, reportFiles, whileBusy } from './notices'
import { publicUrl } from './paths'
import { type ReadMedia, SAFE_TEXTURE, canvasOf, encode, readMedia, videoFrame } from './read-media'
import { discard } from './scratch'
import { isBundled } from './sources'
import { FULL, warnUnsaved } from './unsaved'

/* ---------------------------------------------------------------- sources */

/** Media that did not fit in browser storage. It lasts as long as the tab, and every save tries again. */
const held = new Map<string, Blob>()

/**
 * Resolves an asset to a URL or its stored bytes.
 *
 * Projects and templates come from strangers, so an address in one is only
 * followed when it points into the app itself. Anything else could tell a
 * third party who opened the file, and when. Addresses people enter themselves
 * go through `importAddress`, which stores the bytes instead.
 */
export async function resolveAsset(asset: Asset): Promise<Blob | string> {
  if (asset.src) {
    if (isBundled(asset.src)) return publicUrl(asset.src)
    throw new Error(`"${asset.name}" points outside Packshot`)
  }
  const blob = held.get(asset.id) ?? (await (await database()).getMedia(asset.id))
  if (!blob) throw new Error(`"${asset.name}" is not stored in this browser`)
  return blob
}

/* ----------------------------------------------------------------- import */

async function store(id: string, blob: Blob) {
  const db = await database()
  if (!(await db.hasMedia(id))) await db.putMedia(id, blob)
  held.delete(id)
}

/** Whether the browser says there is room. Asking spares the disk a long recording that is refused at the end. */
async function fits(size: number): Promise<boolean> {
  const { usage = 0, quota = Infinity } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {}
  return usage + size < quota
}

/** Stores what a project uses and did not fit before. False while some of it still lives in this tab only. */
export async function storeHeld(project: Project): Promise<boolean> {
  if (!held.size) return true
  let stored = true
  for (const { id } of usedAssets(project)) {
    const blob = held.get(id)
    if (!blob) continue
    if (!(await fits(blob.size))) stored = false
    else await store(id, blob).catch(() => (stored = false))
  }
  return stored
}

/** Whether everything that was added is stored. Until then, files are read from where they came from. */
export const allStored = () => !held.size

/** Files a blob under its fingerprint and returns that id. */
export async function storeBlob(blob: Blob): Promise<string> {
  const id = await fingerprint(blob)
  try {
    await store(id, blob)
  } catch (error) {
    held.set(id, blob)
    warnUnsaved(error instanceof QuotaError ? FULL : 'This browser could not store the file. Save a project file before you close the tab.')
  }
  return id
}

/** What whoever took a picture knows about it. */
type Notes = Partial<Pick<Asset, 'density'>>
export type NotedFile = File & Notes

interface Taken extends Pick<ReadMedia, 'kept' | 'stopped'> {
  asset: Asset
}

async function take(file: Blob, name: string, { density }: Notes = {}): Promise<Taken> {
  const limit = Math.min(16384, getEngine()?.renderer.capabilities.maxTextureSize ?? SAFE_TEXTURE)
  const { blob, kept, stopped, ...facts } = await readMedia(file, name, limit)
  const id = await storeBlob(blob)
  if (!held.has(id)) discard(blob)
  return { asset: { id, name, bytes: blob.size, ...facts, ...(density && { density }) }, kept, stopped }
}

/** Says that an animation does not move here, before somebody waits for it. */
function tellStopped(taken: Taken[]) {
  const [first, ...more] = taken.filter((t) => t.stopped)
  if (!first) return
  const text = more.length
    ? `Only the first picture of each of these ${more.length + 1} animations is shown. Convert them to MP4 to see them move.`
    : `Only the first picture of ${first.asset.name} is shown. Convert it to MP4 to see it move.`
  notify({ id: 'stopped', text, seconds: 14 })
}

/** Says which pages came in without their end, and why. */
function tellShortened(taken: Taken[]) {
  const [first, ...more] = taken.filter((t) => t.kept)
  if (!first) return
  const text = more.length
    ? `${more.length + 1} of these pages are longer than one picture can be. To keep them sharp, their ends were left out.`
    : `${first.asset.name} is longer than one picture can be. To keep it sharp, only the top ${Math.round(first.kept! * 100)} % came in.`
  notify({ id: 'shortened', text, seconds: 14 })
}

/** Stores a file and describes it. Adding it to a project is up to the caller. */
export async function importFile(file: Blob, name: string): Promise<Asset> {
  const taken = await take(file, name)
  tellShortened([taken])
  return taken.asset
}

/**
 * Stores files locally and returns them as assets. Adding them to a project is
 * up to the caller, in the same step that shows them. Files that cannot be
 * read are reported and left out.
 */
export async function importFiles(files: Iterable<NotedFile>): Promise<Asset[]> {
  const list = [...files]
  const failures: Parameters<typeof reportFiles>[0] = []
  const work = list.map((file) => take(file, file.name, file).catch((error) => void failures.push({ name: file.name, error })))
  const label = list.length === 1 ? `Adding ${list[0].name}` : `Adding ${list.length} files`
  const added = (await whileBusy(label, Promise.all(work))).filter((t) => !!t)
  reportFiles(failures)
  tellShortened(added)
  tellStopped(added)
  return added.map((t) => t.asset)
}

/** History key shared with placement, so adding a file and showing it undo together. */
export const ADD_MEDIA = 'add-media'

/** Downloads media from an address the person entered. The project keeps the bytes, never the address. */
export const importAddress = async (url: string): Promise<Asset[]> => importFiles([await downloadMedia(url)])

/** A file name as people wrote it. Some addresses hold a percent sign that encodes nothing. */
function readable(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

export async function downloadMedia(url: string): Promise<File> {
  const { pathname, hostname } = new URL(url)
  const name = readable(pathname.split('/').at(-1) || hostname)
  const download = async () => {
    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => null)
    if (!response?.ok)
      throw new PlainError('That site does not let its files be loaded from here. Save the file and drop it instead.')
    return new File([await response.blob()], name)
  }
  return whileBusy(`Loading ${name}`, download())
}

export const ACCEPT = {
  visual: 'image/*,video/*,.heic,.avif,.svg,.mov,.webm',
  image: 'image/*,.heic,.avif,.svg',
  audio: 'audio/*',
  font: '.ttf,.otf,.woff,.woff2',
}

/** Opens the system file picker. Resolves to an empty list when it is dismissed. */
export function chooseFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((ok) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.hidden = true
    const done = (files: File[]) => {
      input.remove()
      ok(files)
    }
    input.onchange = () => done([...(input.files ?? [])])
    input.oncancel = () => done([])
    // Safari on phones forgets about a picker whose input is not in the page, and the choice never arrives.
    document.body.append(input)
    input.click()
  })
}

/** What is asked for in a picker, in words and by what the file turned out to be. The sound of a recording is music too. */
const WANTED = {
  image: { one: 'a picture', all: 'pictures', is: ({ kind }: Asset) => kind === 'image' },
  audio: { one: 'music', all: 'music', is: ({ kind, sound }: Asset) => kind === 'audio' || (kind === 'video' && !!sound) },
  font: { one: 'a font', all: 'fonts', is: ({ kind }: Asset) => kind === 'font' },
}

/**
 * Opens the system file picker and imports the choice. People can choose any
 * file there, so those of another kind are named and left out. Empty when
 * another project was opened in the meantime, because the files were not meant
 * for that one.
 */
export async function pickFiles(accept: keyof typeof WANTED, multiple = false): Promise<Asset[]> {
  const { id } = useEditor.getState().project
  const files = await chooseFiles(ACCEPT[accept], multiple)
  const { one, all, is } = WANTED[accept]
  const taken = files.length ? await importFiles(files) : []
  const [assets, others] = [true, false].map((yes) => taken.filter((a) => is(a) === yes))
  if (others.length) {
    const text = others.length > 1 ? `${others.length} of these files are not ${all}.` : `${others[0].name} is not ${one}.`
    notify({ id: 'other-kind', text, seconds: 10 })
  }
  if (!assets.length || useEditor.getState().project.id === id) return assets
  notify({ id: 'late', text: `${assets[0].name} was not added, because another project was opened in the meantime.`, seconds: 10 })
  return []
}

/* ------------------------------------------------------------- thumbnails */

const THUMBNAIL = 320

const thumbnails = new Map<string, Promise<string>>()
/** The same results without the wait, so a list never flashes when it is drawn again. */
const drawn = new Map<string, string>()

async function drawThumbnail(asset: Asset): Promise<string> {
  const source = await resolveAsset(asset)
  if (asset.kind === 'video') {
    const url = typeof source === 'string' ? source : URL.createObjectURL(source)
    try {
      return URL.createObjectURL(await encode(await videoFrame(url, 0.5, THUMBNAIL), 'image/webp', 0.82))
    } finally {
      if (typeof source !== 'string') URL.revokeObjectURL(url)
    }
  }
  const image = await openPicture(source)
  const width = asset.width || image.naturalWidth
  const height = asset.height || image.naturalHeight
  // Tall pages keep a readable width and show their top.
  const k = Math.min(1, THUMBNAIL / Math.min(Math.max(width, height), width * 2))
  const { canvas, ctx } = canvasOf(width * k, Math.min(height * k, THUMBNAIL * 2))
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, width * k, height * k)
  return URL.createObjectURL(await encode(canvas, 'image/webp', 0.82))
}

const HAS_PICTURE = new Set<Asset['kind']>(['image', 'video'])

/** Small preview URL for an asset, or undefined while it loads and for what has no picture. */
export function useThumbnail(assetId: string | null): string | undefined {
  const asset = useEditor((s) => assetById(s, assetId))
  const key = asset && HAS_PICTURE.has(asset.kind) ? `${asset.id}|${asset.src ?? ''}` : ''
  const [, refresh] = useState(0)
  useEffect(() => {
    if (!asset || !key || drawn.has(key)) return
    let mounted = true
    let work = thumbnails.get(key)
    if (!work) {
      work = drawThumbnail(asset)
      thumbnails.set(key, work)
    }
    work.then(
      (url) => {
        drawn.set(key, url)
        if (mounted) refresh((n) => n + 1)
      },
      // Missing media may turn up later, for example after an undo.
      () => thumbnails.delete(key),
    )
    return () => {
      mounted = false
    }
  }, [asset, key])
  return drawn.get(key)
}
