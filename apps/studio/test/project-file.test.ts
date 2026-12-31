import { PROJECT_VERSION, type ProjectInput, createProject } from '@packshot/core'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import {
  LIMITS,
  detach,
  fileName,
  migrate,
  packProject,
  parseProject,
  readProjectFile,
  renameAssets,
} from '@/lib/project-file'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const image = (id: string, more: object = {}) => ({ id, kind: 'image' as const, name: id, ...more })

const sample = (more: ProjectInput = {}) =>
  createProject({
    name: 'Launch',
    assets: [image('shot-a'), image('bundled', { src: 'samples/desk.png' })],
    shots: [{ devices: [{ id: 'd1', screen: { assetId: 'shot-a' } }] }],
    ...more,
  })

const zip = (files: Record<string, Uint8Array>) => new Blob([zipSync(files) as Uint8Array<ArrayBuffer>])
const json = (value: unknown) => strToU8(JSON.stringify(value))

describe('packing', () => {
  it('takes font files along, and nothing else under their name', async () => {
    const TTF = new Uint8Array([0, 1, 0, 0, 0, 12, 0, 128, 0, 3, 0, 64])
    const project = createProject({
      assets: [{ id: 'f', kind: 'font', name: 'Acme.ttf', font: { family: 'Acme', weights: [100, 900] } }],
      shots: [{ layers: [{ id: 'a', type: 'text', font: 'Acme' }] }],
    })
    const travel = async (bytes: Uint8Array<ArrayBuffer>) =>
      readProjectFile(await packProject(project, async () => new Blob([bytes], { type: 'font/ttf' })))
    const out = await travel(TTF)
    expect(out.project.assets[0]).toMatchObject({ kind: 'font', mime: 'font/ttf', font: { weights: [100, 900] } })
    expect([...out.media.keys()]).toEqual(['f'])
    expect((await travel(PNG)).media.size).toBe(0)
  })

  it('survives a round trip under a new id', async () => {
    const project = sample()
    const file = await packProject(project, async () => new Blob([PNG], { type: 'image/png' }))
    const out = await readProjectFile(file)
    expect(out.project.id).not.toBe(project.id)
    expect({ ...out.project, id: project.id }).toEqual({
      ...project,
      assets: [{ ...project.assets[0], mime: 'image/png', bytes: PNG.length }],
    })
    expect([...out.media.keys()]).toEqual(['shot-a'])
    expect(new Uint8Array(await out.media.get('shot-a')!.arrayBuffer())).toEqual(PNG)
  })

  it('leaves out media that was replaced, and its name', async () => {
    const read = vi.fn(async () => new Blob([PNG], { type: 'image/png' }))
    const assets = [image('customer-names'), image('shot-a'), image('samples', { src: 'samples/desk.png' })]
    const out = await readProjectFile(await packProject(sample({ assets }), read))
    expect(out.project.assets.map((a) => a.id)).toEqual(['shot-a'])
    expect(read).toHaveBeenCalledOnce()
  })

  it('never holds a recording in memory', async () => {
    const bytes = new Uint8Array(4 * 1024 * 1024).fill(7)
    bytes.set(PNG)
    const source = new Blob([bytes], { type: 'image/png' })
    const loaded = vi.spyOn(Blob.prototype, 'arrayBuffer')
    const file = await packProject(sample(), async () => source)
    const part = (await readProjectFile(file)).media.get('shot-a')!
    expect(Math.max(...loaded.mock.contexts.map((blob) => (blob as Blob).size))).toBeLessThan(100_000)
    loaded.mockRestore()
    const copy = await detach(part)
    expect(copy.type).toBe('image/png')
    expect(Buffer.from(await copy.arrayBuffer()).equals(bytes)).toBe(true)
  })

  it('says so when a project is too large for a file, before reading it', async () => {
    const recording = { size: LIMITS.file, stream: vi.fn() }
    await expect(packProject(sample(), async () => recording as unknown as Blob)).rejects.toThrow('4 GB')
    expect(recording.stream).not.toHaveBeenCalled()
  })

  it('keeps the project when media is gone', async () => {
    const file = await packProject(sample(), async () => undefined)
    const out = await readProjectFile(file)
    expect(out.media.size).toBe(0)
    expect(out.project.shots[0].devices[0].screen.assetId).toBe('shot-a')
  })

  it('opens a bare project.json', async () => {
    const out = await readProjectFile(new Blob([JSON.stringify(sample())]))
    expect(out.project.name).toBe('Launch')
  })
})

describe('files from strangers', () => {
  it('drops addresses outside the app', async () => {
    const assets = [
      image('a', { src: 'https://example.com/pixel.png' }),
      image('b', { src: '//example.com/pixel.png' }),
      image('c', { src: 'samples/../../secret.png' }),
      image('d', { src: '/samples/fine.png' }),
    ]
    const { project } = await readProjectFile(zip({ 'project.json': json(sample({ assets })) }))
    expect(project.assets.map((a) => a.src)).toEqual([undefined, undefined, undefined, '/samples/fine.png'])
  })

  it('ignores entries with unexpected names', async () => {
    const out = await readProjectFile(
      zip({
        'project.json': json(sample()),
        '../../media/shot-a.png': PNG,
        'media/../shot-a.png': PNG,
        'media/nested/shot-a.png': PNG,
        'evil.js': strToU8('alert(1)'),
      }),
    )
    expect(out.media.size).toBe(0)
  })

  it('trusts bytes over names', async () => {
    const page = strToU8('<!doctype html><script>alert(1)</script>')
    const bad = await readProjectFile(zip({ 'project.json': json(sample()), 'media/shot-a.png': page }))
    expect(bad.media.size).toBe(0)
    const good = await readProjectFile(zip({ 'project.json': json(sample()), 'media/shot-a.html': PNG }))
    expect(good.media.get('shot-a')?.type).toBe('image/png')
  })

  it('refuses archives that unpack to more than the limit', async () => {
    const bytes = zipSync({ 'project.json': json(sample()), 'media/shot-a.png': PNG })
    // Raise the unpacked size announced for the last entry in the central directory.
    const view = new DataView(bytes.buffer)
    let at = bytes.length - 22
    while (view.getUint32(at, true) !== 0x02014b50) at--
    view.setUint32(at + 24, LIMITS.unpacked + 1, true)
    await expect(readProjectFile(new Blob([bytes as Uint8Array<ArrayBuffer>]))).rejects.toThrow()
  })

  it('refuses entries that share their bytes', async () => {
    const picture = new Uint8Array(50_000)
    picture.set(PNG)
    const files = { 'media/shot-a.png': picture, 'media/shot-a.jpg': picture, 'project.json': json(sample()) }
    const bytes = zipSync(files, { level: 0 })
    const claim = async (share: number) => {
      const view = new DataView(bytes.slice().buffer)
      const index = view.getUint32(bytes.length - 6, true)
      for (const at of [index, index + 46 + 'media/shot-a.png'.length])
        for (const field of [20, 24]) view.setUint32(at + field, bytes.length * share, true)
      return readProjectFile(new Blob([view]))
    }
    expect((await claim(0.4)).media.size).toBe(1)
    await expect(claim(0.5)).rejects.toThrow('damaged')
  })

  it('refuses archives that were cut short', async () => {
    const whole = await packProject(sample(), async () => new Blob([PNG], { type: 'image/png' }))
    await expect(readProjectFile(whole.slice(0, -30))).rejects.toThrow('damaged')
    await expect(readProjectFile(whole.slice(0, 60))).rejects.toThrow('damaged')
  })

  it('refuses archives with too many entries', async () => {
    const files = Object.fromEntries(Array.from({ length: LIMITS.entries + 1 }, (_, i) => [`x${i}`, new Uint8Array()]))
    await expect(readProjectFile(zip(files))).rejects.toThrow('too large')
  })

  it('never unpacks past the announced size', async () => {
    const huge = zipSync({ 'project.json': new Uint8Array(4 * 1024 * 1024).fill(32) }, { level: 9 })
    const view = new DataView(huge.buffer)
    let at = huge.length - 22
    while (view.getUint32(at, true) !== 0x02014b50) at--
    view.setUint32(at + 24, 64, true)
    await expect(readProjectFile(new Blob([huge as Uint8Array<ArrayBuffer>]))).rejects.toThrow('damaged')
  })

  it('mends a value that is out of range', async () => {
    const { project } = await readProjectFile(zip({ 'project.json': json({ shots: [{ id: 'x', duration: -1 }] }) }))
    expect(project.shots).toMatchObject([{ id: 'x', duration: 0.1 }])
  })

  it.each([
    ['random bytes', new Blob(['hello'])],
    ['a zip without a project', zip({ 'readme.txt': strToU8('hi') })],
    ['settings of something else', zip({ 'project.json': json({ name: 'app', version: 1 }) })],
    ['an array', zip({ 'project.json': json([]) })],
  ])('refuses %s', async (_, file) => {
    await expect(readProjectFile(file)).rejects.toThrow('damaged')
  })
})

describe('documents', () => {
  it('runs migrations in order', () => {
    const steps = {
      1: (d: Record<string, unknown>) => ({ ...d, trail: [1] }),
      2: (d: Record<string, unknown>) => ({ ...d, trail: [...(d.trail as number[]), 2] }),
    }
    expect(migrate({ version: 1 }, steps, 3)).toEqual({ version: 3, trail: [1, 2] })
    expect(migrate({}, steps, 2)).toEqual({ version: 2, trail: [1] })
  })

  it('refuses versions from the future', () => {
    expect(() => parseProject({ version: PROJECT_VERSION + 1 })).toThrow('newer version')
  })

  it('leaves a layout alone that was made before wide devices came closer', () => {
    const shot = { fitted: true, compositions: [{ aspect: 1.6, home: true }] }
    const fitted = (more: object) => parseProject({ shots: [{ ...shot, ...more }, null] }).shots[0].fitted
    expect(fitted({})).toBe(false)
    expect(fitted({ crops: [] })).toBe(true)
    expect(parseProject(JSON.parse(JSON.stringify(sample({ shots: [shot] })))).shots[0].fitted).toBe(true)
  })

  it('always has a shot to show', () => {
    expect(parseProject({ shots: [] }).shots).toHaveLength(1)
  })

  it('follows assets through every reference', () => {
    const project = createProject({
      assets: [image('a'), image('b'), { id: 'm', kind: 'audio' }],
      shots: [
        {
          devices: [{ id: 'd1', screen: { assetId: 'a' }, screen2: { assetId: 'b' } }],
          background: { image: { assetId: 'b' } },
          layers: [{ id: 'l1', type: 'image', assetId: 'a' }],
        },
      ],
      soundtrack: { assetId: 'm' },
    })
    const out = renameAssets(project, new Map([['a', 'x'], ['b', 'x'], ['m', 'y']]))
    expect(out.assets.map((a) => a.id)).toEqual(['x', 'y'])
    expect(JSON.stringify(out)).not.toMatch(/"assetId":"[abm]"/)
    expect(out.soundtrack?.assetId).toBe('y')
  })
})

it('makes safe file names', () => {
  expect(fileName('Q3: launch/plan')).toBe('Q3 launch plan.packshot')
  expect(fileName('../..')).toBe('Untitled.packshot')
  expect(fileName('')).toBe('Untitled.packshot')
})
