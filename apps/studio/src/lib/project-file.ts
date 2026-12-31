import {
  type Asset,
  PROJECT_VERSION,
  type Project,
  type Repaired,
  createId,
  createShot,
  repairProject,
  sampleOf,
  usedAssets,
} from '@packshot/core'
import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from 'fflate'
import { sniffBlob } from './media-type'
import { PlainError, notify } from './notices'
import { isBundled } from './sources'
import { type ZipEntry, zipEntries } from './zip'

/**
 * `.packshot` files: a zip with `project.json` and one `media/<asset id>.<ext>`
 * per file the project uses.
 *
 * These files are meant to be shared, so reading one assumes the worst: sizes
 * are checked before anything is unpacked, names are matched against the only
 * two shapes we write, media types come from the bytes, and addresses are
 * dropped.
 */

export const EXTENSION = '.packshot'
export const FILE_TYPE = 'application/x-packshot'

const MB = 1024 * 1024
export const LIMITS = {
  /** Where a plain zip ends. Recordings stay on the disk while a file is read or written, so size costs no memory. */
  file: 4096 * MB - 1,
  /** Everything that does have to be unpacked. Packshot itself only compresses the project. */
  unpacked: 2048 * MB,
  json: 32 * MB,
  entries: 1000,
  index: MB,
}

const DAMAGED = 'This file is damaged or is not a Packshot project.'
const TOO_LARGE = 'This project file is too large to open.'
const PROJECT_NAME = 'project.json'
const MEDIA_NAME = /^media\/([\w-]{1,64})\.[a-z0-9]{1,5}$/

/* ------------------------------------------------------------- documents */

type Json = Record<string, unknown>

/** `MIGRATIONS[n]` turns a version n document into version n + 1. */
const MIGRATIONS: Record<number, (doc: Json) => Json> = {}

export function migrate(doc: Json, migrations = MIGRATIONS, latest: number = PROJECT_VERSION): Json {
  let version = typeof doc.version === 'number' ? doc.version : 1
  if (version > latest) throw new PlainError('This project was made with a newer version of Packshot. Reload to update.')
  let out = doc
  for (; version < latest; version++) out = { ...(migrations[version]?.(out) ?? out), version: version + 1 }
  return out
}

/**
 * A project from before wide devices came closer in tall frames. Shots that were laid out for a frame back then stay as
 * they are, like what is placed by hand. Otherwise they would be laid out again by the rules of today when somebody
 * changes something else about them, or as soon as their fonts are there.
 */
function holdLayouts(doc: Json): Json {
  if (!Array.isArray(doc.shots)) return doc
  const isOld = (shot: Json | null) => !!shot?.fitted && !('crops' in shot)
  return { ...doc, shots: doc.shots.map((shot) => (isOld(shot) ? { ...shot, fitted: false } : shot)) }
}

/** Says what could not be read, by name where that helps to find it again. */
function tellRepairs({ lost, mended }: Repaired) {
  const names = lost.map((name) => `"${name}"`).join(', ')
  if (lost.length || mended)
    notify({
      id: 'repaired',
      text: lost.length
        ? `${names} could not be read and ${lost.length === 1 ? 'was' : 'were'} left out. The rest of the project is here.`
        : 'Parts of this project could not be read and were set back.',
      seconds: 14,
    })
}

/**
 * Turns untrusted JSON into a valid project without any outside address in it.
 * One bad value never costs the rest, only what is no project at all is refused.
 */
export function parseProject(json: unknown): Project {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new PlainError(DAMAGED)
  const repaired = repairProject(holdLayouts(migrate(json as Json)))
  if (!repaired) throw new PlainError(DAMAGED)
  tellRepairs(repaired)
  const { project } = repaired
  if (!project.shots.length) project.shots.push(createShot({ name: 'Shot 1' }))
  for (const asset of project.assets) {
    if (asset.src && !isBundled(asset.src)) delete asset.src
    // Links and older projects may call a bundled screen by its file.
    asset.name = sampleOf(asset)?.name ?? asset.name
  }
  return project
}

/** Points every reference to an asset at its new id. */
export function renameAssets(project: Project, ids: ReadonlyMap<string, string>): Project {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk)
    if (!node || typeof node !== 'object') return node
    return Object.fromEntries(
      Object.entries(node).map(([key, value]) => [
        key,
        key === 'assetId' && typeof value === 'string' ? (ids.get(value) ?? value) : walk(value),
      ]),
    )
  }
  const seen = new Set<string>()
  return {
    ...(walk(project) as Project),
    assets: project.assets
      .map((a) => ({ ...a, id: ids.get(a.id) ?? a.id }))
      .filter((a) => !seen.has(a.id) && seen.add(a.id)),
  }
}

/* ---------------------------------------------------------------- writing */

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/flac': 'flac',
  'audio/aac': 'aac',
  'font/ttf': 'ttf',
  'font/otf': 'otf',
  'font/woff': 'woff',
  'font/woff2': 'woff2',
}

/**
 * Packs a project with the media it uses, and nothing that was replaced along
 * the way. `read` returns the stored bytes of an asset, or undefined when they
 * are gone; those assets are kept as empty references.
 */
export async function packProject(project: Project, read: (asset: Asset) => Promise<Blob | undefined>): Promise<Blob> {
  const assets = usedAssets(project)
  const parts: BlobPart[] = []
  let failure: Error | null = null
  let passing: Uint8Array | undefined
  let size = 0
  const zip = new Zip((error, chunk) => {
    failure ??= error
    if (chunk && chunk !== passing) parts.push(chunk as Uint8Array<ArrayBuffer>)
  })
  const json = new ZipDeflate(PROJECT_NAME, { level: 6 })
  zip.add(json)
  json.push(strToU8(JSON.stringify({ ...project, assets })), true)
  for (const asset of assets) {
    const blob = asset.src ? undefined : await read(asset)
    if (!blob) continue
    size += blob.size
    if (size > LIMITS.file - LIMITS.json)
      throw new PlainError('A project file can hold 4 GB of media. This project has more.')
    // Images and videos are compressed already. Copying them in keeps saving fast.
    const entry = new ZipPassThrough(`media/${asset.id}.${EXTENSIONS[blob.type] ?? 'bin'}`)
    zip.add(entry)
    // The zip needs to see the bytes for its checksum. The file then takes them from the blob, not from memory.
    const reader = blob.stream().getReader()
    for (let next = await reader.read(); !next.done; next = await reader.read()) entry.push((passing = next.value))
    parts.push(blob)
    entry.push(new Uint8Array(), true)
  }
  zip.end()
  if (failure) throw failure
  return new Blob(parts, { type: FILE_TYPE })
}

/* ---------------------------------------------------------------- reading */

export interface UnpackedProject {
  project: Project
  /** Media by the asset id used inside `project`, as parts of the file. */
  media: Map<string, Blob>
}

/** Cuts media loose from the file it came in, which may be saved over while the tab still needs it. */
export const detach = (part: Blob) =>
  new Response(part.stream(), { headers: { 'Content-Type': part.type } }).blob()

/** The entries of an archive that have a name we write, once it is clear that they fit in memory and on the disk. */
async function unpack(file: Blob): Promise<ZipEntry[]> {
  const all = await zipEntries(file, LIMITS.index)
  const entries = all.filter(({ name }) => name === PROJECT_NAME || MEDIA_NAME.test(name))
  const sum = (bytes: (e: ZipEntry) => number) => entries.reduce((n, e) => n + bytes(e), 0)
  if (all.length > LIMITS.entries || sum((e) => (e.size === e.packed ? 0 : e.size)) > LIMITS.unpacked)
    throw new PlainError(TOO_LARGE)
  // Entries that share their bytes could turn a small file into any amount of media.
  if (sum((e) => e.packed) > file.size) throw new PlainError(DAMAGED)
  return entries
}

const isTimed = ({ kind }: Pick<Asset, 'kind'>) => kind === 'video' || kind === 'audio'

async function readEntries(file: Blob): Promise<UnpackedProject> {
  const zipped = (await file.slice(0, 2).text()) === 'PK'
  const entries = zipped ? await unpack(file) : []
  const json = zipped ? entries.find((e) => e.name === PROJECT_NAME) : file
  if (!json || json.size > LIMITS.json) throw new PlainError(DAMAGED)
  const project = parseProject(JSON.parse(await (json instanceof Blob ? json : await json.read()).text()))

  const media = new Map<string, Blob>()
  for (const entry of entries) {
    const id = MEDIA_NAME.exec(entry.name)?.[1]
    const asset = project.assets.find((a) => a.id === id)
    if (!asset) continue
    const part = await entry.read()
    const type = await sniffBlob(part)
    // A WebM or MP4 without pictures is audio, so only those two may stand in for each other.
    if (!type || (type.kind !== asset.kind && !(isTimed(type) && isTimed(asset)))) continue
    asset.mime = type.kind === asset.kind ? type.mime : type.mime.replace(/^\w+/, asset.kind)
    asset.bytes = part.size
    media.set(asset.id, part.slice(0, part.size, asset.mime))
  }
  // A project from a file is a new one: it must never overwrite what is already here.
  return { project: { ...project, id: createId('prj') }, media }
}

/** Reads a `.packshot` file, or a bare `project.json`. Throws a `PlainError` when it cannot be used. */
export async function readProjectFile(file: Blob): Promise<UnpackedProject> {
  if (file.size > LIMITS.file) throw new PlainError(TOO_LARGE)
  try {
    return await readEntries(file)
  } catch (error) {
    // The browser speaks up when the disk does not answer. Anything else comes from what is in the file.
    throw error instanceof PlainError || error instanceof DOMException ? error : new PlainError(DAMAGED)
  }
}

/** File name for a project, without characters any system objects to. */
export const fileName = (name: string, ext = EXTENSION) =>
  `${name.replace(/[\s\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 80) || 'Untitled'}${ext}`
