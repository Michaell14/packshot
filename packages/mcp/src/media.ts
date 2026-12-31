import { open, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Asset, MEDIA_HEAD, sniff } from '@packshot/core'
import { download } from './download'
import { refuseNetwork } from './paths'

/**
 * Reads media named by an AI tool. Only files that are media by extension and
 * by content ever leave the disk, so a prompt cannot talk its way to
 * documents or keys.
 */

type Kind = Asset['kind']

interface Type {
  kind: Kind
  mime: string
}

export interface MediaFile extends Type {
  name: string
  size: number
  read(): AsyncIterable<Uint8Array>
  /** Call when done, whether or not it was read. */
  close(): Promise<void>
}

const MB = 1024 * 1024
const LIMIT: Record<Kind, number> = { image: 100 * MB, video: 1024 * MB, audio: 200 * MB, font: 60 * MB }

const EXTENSIONS: Record<string, Kind> = {
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.webp': 'image',
  '.avif': 'image',
  '.gif': 'image',
  '.svg': 'image',
  '.mp4': 'video',
  '.m4v': 'video',
  '.mov': 'video',
  '.webm': 'video',
  '.mp3': 'audio',
  '.m4a': 'audio',
  '.aac': 'audio',
  '.wav': 'audio',
  '.ogg': 'audio',
  '.flac': 'audio',
  '.ttf': 'font',
  '.otf': 'font',
  '.woff': 'font',
  '.woff2': 'font',
}

const supported = (kinds: readonly Kind[]) =>
  Object.entries(EXTENSIONS)
    .filter(([, kind]) => kinds.includes(kind))
    .map(([ext]) => ext.slice(1))
    .join(', ')

/** What the first bytes say it is, or an error when that is not what was asked for. */
function identify(label: string, head: Uint8Array, kinds: readonly Kind[]): Type {
  const type = sniff(head)
  if (!type) throw new Error(`${label} does not contain media this studio can read. Supported: ${supported(kinds)}.`)
  // The start of an MP4 does not tell whether it holds only sound. The editor finds out when it measures the file.
  if (type.mime === 'video/mp4' && !kinds.includes('video') && kinds.includes('audio'))
    return { kind: 'audio', mime: 'audio/mp4' }
  if (!kinds.includes(type.kind)) throw new Error(`${label} is ${type.kind}, this needs ${kinds.join(' or ')}.`)
  return type
}

function checkSize(label: string, kind: Kind, size: number) {
  if (size > LIMIT[kind]) throw new Error(`${label} is larger than ${LIMIT[kind] / MB} MB, the limit for ${kind}.`)
}

const inMemory = (name: string, type: Type, parts: Uint8Array[]): MediaFile => ({
  name,
  ...type,
  size: parts.reduce((sum, part) => sum + part.byteLength, 0),
  async *read() {
    yield* parts
  },
  close: async () => {},
})

/** Percent escapes name bytes, not letters. A % that starts none stands for itself, as in width="100%". */
const percentDecoded = (text: string) =>
  Buffer.from(
    Buffer.from(text)
      .toString('latin1')
      .replace(/%[0-9a-f]{2}/gi, (escape) => String.fromCharCode(Number.parseInt(escape.slice(1), 16))),
    'latin1',
  )

function fromDataUrl(source: string, kinds: readonly Kind[]): MediaFile {
  const match = /^data:([^,]*),(.*)$/s.exec(source)
  if (!match) throw new Error('That data URL is malformed. Expected data:<type>;base64,<data>.')
  const [, meta, body] = match
  const plain = percentDecoded(body)
  const bytes = /;base64$/i.test(meta) ? Buffer.from(plain.toString('latin1'), 'base64') : plain
  const type = identify('The data URL', bytes, kinds)
  checkSize('The data URL', type.kind, bytes.byteLength)
  return inMemory('Pasted media', type, [bytes])
}

async function fromAddress(source: string, kinds: readonly Kind[], signal?: AbortSignal): Promise<MediaFile> {
  const { name, announced, body } = await download(source, signal)
  const parts: Buffer[] = []
  let size = 0
  let type: Type | undefined
  for await (const part of body) {
    parts.push(part)
    size += part.byteLength
    // The first bytes settle whether the rest is worth waiting for.
    if (!type && size >= MEDIA_HEAD) type = identify(source, Buffer.concat(parts), kinds)
    if (type) checkSize(source, type.kind, Math.max(size, announced))
  }
  return inMemory(name, type ?? identify(source, Buffer.concat(parts), kinds), parts)
}

async function fromFile(path: string, kinds: readonly Kind[]): Promise<MediaFile> {
  // The extension is checked before the disk is touched, so errors never reveal whether other files exist.
  const kind = EXTENSIONS[extname(path).toLowerCase()]
  if (!kind || !kinds.includes(kind))
    throw new Error(`"${path}" is not a supported ${kinds.join(' or ')} file. Supported: ${supported(kinds)}.`)
  const info = await stat(path).catch(() => null)
  if (!info?.isFile()) throw new Error(`There is no readable file at "${path}". Check the name, or pass the full path of the file.`)
  const handle = await open(path)
  try {
    const { size } = await handle.stat()
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(MEDIA_HEAD), 0, MEDIA_HEAD, 0)
    const type = identify(`"${path}"`, buffer.subarray(0, bytesRead), kinds)
    checkSize(`"${path}"`, type.kind, size)
    return {
      name: basename(path),
      ...type,
      size,
      // The checked handle is the one that is read, so the file cannot be swapped in between.
      read: () => handle.createReadStream({ start: 0, highWaterMark: 512 * 1024 }),
      close: () => handle.close(),
    }
  } catch (error) {
    await handle.close()
    throw error
  }
}

const hasMediaExtension = (s: string) => extname(s).toLowerCase() in EXTENSIONS
const looksLikePath = (s: string) => /^(~|\.|file:)|[\\/]/.test(s) || hasMediaExtension(s)

/** "home.png" may be the name of an asset rather than a file. */
export const isFileName = (source: string) => basename(source) === source && hasMediaExtension(source)

/** What to say of "photo.heic", which is no name of an asset and no file that could be read. Empty for anything else. */
export const wrongType = (source: string, kinds: readonly Kind[]) =>
  basename(source) === source && /\.[a-z][a-z0-9]{1,4}$/i.test(source) && !hasMediaExtension(source)
    ? `Files that end in ${extname(source)} cannot be used. Supported: ${supported(kinds)}.`
    : ''

/** Media behind `source`, or null when it can only be the id or name of something already in the project. */
export async function loadMedia(
  source: string,
  kinds: readonly Kind[],
  dir: string,
  signal?: AbortSignal,
): Promise<MediaFile | null> {
  if (/^data:/i.test(source)) return fromDataUrl(source, kinds)
  if (/^https?:/i.test(source)) return fromAddress(source, kinds, signal)
  if (!looksLikePath(source)) return null
  const path = source.startsWith('file:') ? fileURLToPath(source) : source.replace(/^~(?=[\\/])/, homedir())
  const full = resolve(dir, path)
  refuseNetwork(full, dir, homedir())
  if (isFileName(source) && !(await stat(full).catch(() => null))) return null
  return fromFile(full, kinds)
}
