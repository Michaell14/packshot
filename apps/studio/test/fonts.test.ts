import 'fake-indexeddb/auto'
import { createProject } from '@packshot/core'
import { deflateSync, zlibSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanUp } from '@/lib/autosave'
import { database } from '@/lib/db'
import { keepFonts, loadOwnFonts, removeFont } from '@/lib/own-fonts'
import { factsFromName, fontFacts } from '@/lib/read-font'

vi.hoisted(() => Object.assign(globalThis, { location: { origin: 'http://localhost' }, window: globalThis }))

/* A font with nothing in it but what it says about itself. */

const u16 = (...n: number[]) => n.flatMap((v) => [(v >> 8) & 255, v & 255])
const u32 = (...n: number[]) => n.flatMap((v) => u16(v >>> 16, v & 65535))
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const utf16 = (s: string) => [...s].flatMap((c) => u16(c.charCodeAt(0)))

/** Names by id: 1 is the family of four styles, 16 the family of them all. */
function nameTable(names: Record<number, string>) {
  const entries = Object.entries(names)
  let offset = 0
  const records = entries.flatMap(([id, name]) => {
    const record = u16(3, 1, 0x409, Number(id), name.length * 2, offset)
    offset += name.length * 2
    return record
  })
  return [...u16(0, entries.length, 6 + records.length), ...records, ...entries.flatMap(([, name]) => utf16(name))]
}

function os2(weight: number, selection: number) {
  const table = Array<number>(78).fill(0)
  table.splice(4, 2, ...u16(weight))
  table.splice(62, 2, ...u16(selection))
  return table
}

const fvar = (from: number, to: number) => [
  ...u16(1, 0, 16, 2, 1, 20, 0, 8),
  ...ascii('wght'),
  ...u32(from * 65536, 400 * 65536, to * 65536, 0),
]

function sfnt(tables: Record<string, number[]>): ArrayBuffer {
  const entries = Object.entries(tables)
  let at = 12 + entries.length * 16
  const directory = entries.flatMap(([tag, data]) => {
    const row = [...ascii(tag), ...u32(0, at, data.length)]
    at += data.length
    return row
  })
  const head = [0, 1, 0, 0, ...u16(entries.length, 0, 0, 0)]
  return new Uint8Array([...head, ...directory, ...entries.flatMap(([, data]) => data)]).buffer
}

/** Tables that packing would not make smaller are stored as they are. */
function pack(data: number[]) {
  const packed = [...zlibSync(new Uint8Array(data))]
  return packed.length < data.length ? packed : data
}

function woff(tables: Record<string, number[]>): ArrayBuffer {
  const entries = Object.entries(tables).map(([tag, data]) => ({ tag, data, packed: pack(data) }))
  let at = 44 + entries.length * 20
  const directory = entries.flatMap(({ tag, data, packed }) => {
    const row = [...ascii(tag), ...u32(at, packed.length, data.length, 0)]
    at += packed.length
    return row
  })
  const head = [...ascii('wOFF'), 0, 1, 0, 0, ...u32(at), ...u16(entries.length, 0), ...Array<number>(28).fill(0)]
  return new Uint8Array([...head, ...directory, ...entries.flatMap((e) => e.packed)]).buffer
}

describe('what a font says about itself', () => {
  it('is read from the file rather than from its name', async () => {
    const tables = { name: nameTable({ 1: 'Acme Semibold', 16: 'Acme' }), 'OS/2': os2(600, 1) }
    expect(await fontFacts(sfnt(tables), 'download (3).ttf')).toEqual({ family: 'Acme', weights: [600, 600], italic: true })
  })

  it('covers every weight of a variable font, also when it is packed for the web', async () => {
    const padded = 'Acme Variable for a page with room to pack'
    const tables = { name: nameTable({ 1: padded, 4: padded, 6: padded }), 'OS/2': os2(400, 0), fvar: fvar(200, 850) }
    expect(await fontFacts(woff(tables), 'x.woff')).toEqual({ family: padded, weights: [200, 850], italic: false })
  })

  it('comes from the name of the file when nothing else can be read', async () => {
    const cut = sfnt({ name: nameTable({ 1: 'Acme' }) }).slice(0, 30)
    expect(await fontFacts(cut, 'AcmeGrotesk-ExtraBoldItalic.ttf')).toEqual({
      family: 'Acme Grotesk',
      weights: [800, 800],
      italic: true,
    })
    const web = new Uint8Array([...ascii('wOF2'), ...Array<number>(8).fill(0), ...u16(1), ...Array<number>(34).fill(0), 47, 20])
    expect(await fontFacts(web.buffer, 'Acme[wght].woff2')).toMatchObject({ weights: [100, 900] })
    expect(await fontFacts(deflateSync(web).buffer as ArrayBuffer, 'Acme.ttf')).toMatchObject({ family: 'Acme' })
  })

  it.each([
    ['Söhne-Buch.woff2', 'Söhne Buch', 400, false],
    ['acme_sans_500italic.woff2', 'acme sans 500italic', 400, false],
    ['acme-sans-700-italic.woff2', 'acme sans', 700, true],
    ['Black Tie-Light.otf', 'Black Tie', 300, false],
    ['GT-America-Semi-Bold.ttf', 'GT America', 600, false],
  ])('reads %s', (file, family, weight, italic) => {
    expect(factsFromName(file)).toEqual({ family, weights: [weight, weight], italic })
  })
})

describe('fonts of your own', () => {
  const file = (id: string, family: string, weight = 400) =>
    createProject({ assets: [{ id, kind: 'font', name: `${id}.ttf`, font: { family, weights: [weight, weight] } }] }).assets[0]

  beforeEach(async () => {
    const db = await database()
    for (const { id } of [...(await db.list()), ...(await db.fonts())]) await db.remove(id)
    vi.stubGlobal('localStorage', {})
  })

  it('are kept once, for every project, and are no projects themselves', async () => {
    const db = await database()
    await db.putMedia('a', new Blob(['a']))
    await keepFonts([file('a', 'Acme'), file('b', 'Acme', 700)])
    await keepFonts([file('a', 'Acme')])
    expect((await loadOwnFonts()).map((a) => a.id).toSorted()).toEqual(['a', 'b'])
    expect(await db.list()).toEqual([])
    await cleanUp()
    expect(await db.hasMedia('a')).toBe(true)
  })

  it('go as a family, and come back as one', async () => {
    await keepFonts([file('a', 'Acme'), file('b', 'Acme', 700), file('c', 'Other')])
    const removed = await removeFont('Acme')
    expect((await loadOwnFonts()).map((a) => a.id)).toEqual(['c'])
    await removed.restore()
    expect(await loadOwnFonts()).toHaveLength(3)
  })
})
