import type { Asset } from '@packshot/core'
import type { MediaType } from './media-type'
import { PlainError } from './notices'
import type { ReadMedia } from './read-media'

type Facts = NonNullable<Asset['font']>

/** Room for the largest Chinese and Japanese fonts. */
const MOST = 60 * 1024 * 1024

const STYLES: [pattern: RegExp, weight: number][] = [
  [/^(hairline|thin)$/, 100],
  [/^(extra|ultra)light$/, 200],
  [/^light$/, 300],
  [/^(regular|normal|book|roman|text)$/, 400],
  [/^medium$/, 500],
  [/^(semi|demi)(bold)?$/, 600],
  [/^bold$/, 700],
  [/^(extra|ultra)bold$|^heavy$/, 800],
  [/^black$/, 900],
]
const SLANTED = /^(italic|oblique|slanted)$/
const PLAIN = /^(vf|var|variable|webfont|web|latin|wght|opsz|\[.*\])$/

/** What a file name such as "AcmeGrotesk-BoldItalic.woff2" says. Web fonts are packed in a way that hides the rest. */
export function factsFromName(fileName: string): Facts {
  const parts = fileName
    .replace(/\.\w+$/, '')
    .replace(/(Extra|Ultra|Semi|Demi)[-_ ]?(Light|Bold)/gi, (_, a: string, b: string) => ` ${a}${b.toLowerCase()} `)
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .split(/[-_\s]+/)
    .filter(Boolean)
  let weight = 400
  let italic = false
  const rest = parts.filter((part, i) => {
    const word = part.toLowerCase()
    const style = STYLES.find(([pattern]) => pattern.test(word))
    const number = /^[1-9]00$/.test(word) ? Number(word) : 0
    // The first word is the name, even when it is one of these.
    if (i === 0) return true
    if (SLANTED.test(word)) italic = true
    else if (style || number) weight = style?.[1] ?? number
    else return !PLAIN.test(word)
    return false
  })
  return { family: rest.join(' ').slice(0, 100) || 'My font', weights: [weight, weight], italic }
}

const text = (view: DataView, at: number, length: number, wide: boolean) => {
  let out = ''
  for (let i = 0; i < length; i += wide ? 2 : 1)
    out += String.fromCharCode(wide ? view.getUint16(at + i) : view.getUint8(at + i))
  return out.trim()
}

/** The family in a `name` table. Fonts with many styles name it twice, and the second name covers all of them. */
function familyIn(view: DataView): string | undefined {
  const count = view.getUint16(2)
  const strings = view.getUint16(4)
  let best: { rank: number; name: string } | undefined
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 12
    const platform = view.getUint16(at)
    const id = view.getUint16(at + 6)
    if ((id !== 1 && id !== 16) || platform === 2) continue
    const english = platform !== 3 || view.getUint16(at + 4) === 0x409
    const rank = (id === 16 ? 4 : 0) + (english ? 2 : 0) + (platform === 3 ? 1 : 0)
    if (best && best.rank >= rank) continue
    const name = text(view, strings + view.getUint16(at + 10), view.getUint16(at + 8), platform !== 1)
    if (name) best = { rank, name }
  }
  return best?.name
}

const legal = (weight: number) => Math.min(1000, Math.max(1, Math.round(weight)))

/** Lightest and boldest weight of a variable font. */
function weightAxis(view: DataView): [number, number] | undefined {
  const start = view.getUint16(4)
  const size = view.getUint16(10)
  const weight = (at: number) => legal(view.getInt32(at) / 65536)
  for (let i = 0; i < view.getUint16(8); i++) {
    const at = start + i * size
    if (text(view, at, 4, false) === 'wght') return [weight(at + 4), weight(at + 12)]
  }
  return undefined
}

type Table = () => Promise<DataView>

const inflate = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()

/** Where the tables of a TrueType, OpenType or WOFF file are. */
function tablesOf(buffer: ArrayBuffer): Map<string, Table> {
  const view = new DataView(buffer)
  const packed = text(view, 0, 4, false) === 'wOFF'
  const count = view.getUint16(packed ? 12 : 4)
  const tables = new Map<string, Table>()
  for (let i = 0; i < count; i++) {
    const at = packed ? 44 + i * 20 : 12 + i * 16
    const start = view.getUint32(at + (packed ? 4 : 8))
    const length = view.getUint32(at + (packed ? 8 : 12))
    const smaller = packed && length < view.getUint32(at + 12)
    tables.set(text(view, at, 4, false), async () =>
      smaller ? new DataView(await inflate(new Uint8Array(buffer, start, length))) : new DataView(buffer, start, length),
    )
  }
  return tables
}

/** Whether a WOFF2 file is variable, going by its list of tables. Its contents need a decoder browsers keep to themselves. */
function isVariableWoff2(buffer: ArrayBuffer): boolean {
  const view = new DataView(buffer)
  let at = 48
  const number = () => {
    let n = 0
    for (;;) {
      const byte = view.getUint8(at++)
      n = n * 128 + (byte & 127)
      if (byte < 128) return n
    }
  }
  for (let i = 0; i < view.getUint16(12); i++) {
    const flags = view.getUint8(at++)
    const known = flags & 63
    // 63 spells the name out, 47 stands for `fvar`, 10 and 11 for outlines, which are always repacked but for version 3.
    if (known === 47 || (known === 63 && text(view, at, 4, false) === 'fvar')) return true
    if (known === 63) at += 4
    number()
    const version = flags >> 6
    if (known === 10 || known === 11 ? version !== 3 : version !== 0) number()
  }
  return false
}

/** Reads what a font says about itself. Whatever it leaves out or gets wrong comes from the name of the file. */
export async function fontFacts(buffer: ArrayBuffer, fileName: string): Promise<Facts> {
  const facts = factsFromName(fileName)
  try {
    if (text(new DataView(buffer), 0, 4, false) === 'wOF2') {
      if (isVariableWoff2(buffer)) facts.weights = [100, 900]
      return facts
    }
    const tables = tablesOf(buffer)
    const names = await tables.get('name')?.()
    if (names) facts.family = (familyIn(names) ?? facts.family).slice(0, 100)
    const os2 = await tables.get('OS/2')?.()
    if (os2) {
      const weight = legal(os2.getUint16(4))
      facts.weights = [weight, weight]
      facts.italic = (os2.getUint16(62) & 0x201) > 0
    }
    const axes = await tables.get('fvar')?.()
    facts.weights = (axes && weightAxis(axes)) ?? facts.weights
  } catch {
    // Cut short or odd. The browser decides whether it can be used, see below.
  }
  return facts
}

/** Checks a font and finds out what it is called. */
export async function readFont(blob: Blob, type: MediaType, name: string): Promise<ReadMedia> {
  if (blob.size > MOST) throw new PlainError(`${name} is too large. A font can have ${MOST / 1024 / 1024} MB.`)
  const buffer = await blob.arrayBuffer()
  const font = await fontFacts(buffer, name)
  try {
    await new FontFace('check', buffer).load()
  } catch {
    throw new PlainError(`${name} could not be read. The file may be damaged.`)
  }
  return { kind: 'font', mime: type.mime, width: 0, height: 0, duration: 0, blob, font }
}
