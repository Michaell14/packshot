import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { BRIDGE_CLOSE, BRIDGE_PROTOCOL, COMMANDS, TEMPLATES } from '@packshot/core'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { FakeEditor, openSocket, readLink } from './editor'

const root = resolve(import.meta.dirname, '..')
const PORT = 7600 + (process.pid % 300)

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

let dir: string
const cleanup: (() => unknown)[] = []

/** The built server, spawned the way an AI client does it. */
async function start(env: Record<string, string> = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(root, 'dist/index.js')],
    cwd: dir,
    env: { PATH: process.env.PATH!, PACKSHOT_PORT: String(PORT), PACKSHOT_TIMEOUT: '1', ...env },
    stderr: 'pipe',
  })
  const client = new Client({ name: 'test-client', version: '1.0.0' })
  await client.connect(transport)
  cleanup.push(() => client.close())
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as CallToolResult
    const said = result.content.map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
    return { ...result, said, failed: !!result.isError }
  }
  const link = async () => (await call('open_editor')).said
  const pair = async () => {
    const editor = await FakeEditor.connect(await link())
    cleanup.push(() => editor.socket.terminate())
    return editor
  }
  return { client, transport, call, link, pair }
}

beforeAll(() => {
  execFileSync(process.execPath, ['build.mjs'], { cwd: root })
})

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'packshot-mcp-')))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
})

afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo()
})

describe('tools', () => {
  it('lists every command and studio tool with a described schema', async () => {
    const { client } = await start()
    const { tools } = await client.listTools()
    const names = tools.map((t) => t.name)
    for (const c of COMMANDS) expect(names).toContain(c.name)
    expect(names).toEqual(expect.arrayContaining(['open_editor', 'render_preview', 'export_image', 'export_video']))
    // Some clients stop offering tools beyond forty.
    expect(tools.length).toBeLessThanOrEqual(40)
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object')
      expect(t.description!.length).toBeGreaterThan(20)
    }
    expect(client.getInstructions()).toContain('render_preview')
    // Older versions of Claude Code leave out what comes after.
    expect(client.getInstructions()!.length).toBeLessThanOrEqual(2048)
    const hinted = (hint: 'openWorldHint' | 'destructiveHint') =>
      tools.filter((t) => t.annotations?.[hint]).map((t) => t.name)
    expect(hinted('openWorldHint').sort()).toEqual([
      'add_image',
      'add_text',
      'set_backdrop',
      'set_media',
      'set_soundtrack',
      'update_layer',
    ])
    expect(hinted('destructiveHint')).toEqual(
      expect.arrayContaining(['delete_shot', 'export_image', 'export_video', 'remove_layer']),
    )
  })

  it('names only tools and templates in its instructions that there are', async () => {
    const { client } = await start()
    const { tools } = await client.listTools()
    const words = client.getInstructions()!
    const named = words.match(/\b[a-z]+_[a-z_]+\b/g)!
    expect(named.length).toBeGreaterThan(10)
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(named))
    const templates = words.match(/^3\. apply_template: .*$/m)![0].match(/\b[a-z]+-[a-z-]+\b/g)!
    expect(TEMPLATES.map((t) => t.id)).toEqual(expect.arrayContaining(templates))
  })

  it('answers catalogue questions before an editor is connected', async () => {
    const { call } = await start()
    expect((await call('list_presets', { kind: 'angles' })).said).toContain('macro')
    const refused = await call('get_project')
    expect(refused.failed).toBe(true)
    expect(refused.said).toMatch(/#connect=\d+\./)
  })

  it('runs commands in the editor and reports ids', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    expect(editor.client).toBe('test-client')
    const added = await call('add_text', { text: 'Ship faster', y: 0.2 })
    expect(added.said).toMatch(/Added text "Ship faster".*\nids: shot \S+, layer layer_/s)
    expect(editor.project.shots[0].layers).toHaveLength(1)
  })

  it('explains mistakes', async () => {
    const { call, pair } = await start()
    await pair()
    const wrong = await call('set_camera', { yaw: 10, zom: 2, pitch: 200 })
    expect(wrong.failed).toBe(true)
    expect(wrong.said).toContain('Did you mean zoom')
    expect(wrong.said).toContain('89.9')
  })

  it('returns previews as images', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    const { content } = await call('render_preview', { width: 640 })
    expect(content[0]).toMatchObject({ type: 'image', mimeType: 'image/png' })
    expect(Buffer.from((content[0] as { data: string }).data, 'base64')).toEqual(editor.files[0].bytes)
  })

  it('shows several shots or moments in one answer', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    const { content } = await call('render_preview', { shots: ['1', '2'], time: 1 })
    expect(content.map((c) => c.type)).toEqual(['image', 'text', 'image', 'text'])
    await call('render_preview', { shot: '1', times: [0, 2.5] })
    const asked = editor.requests.map((r) => r.op === 'preview' && r.input)
    expect(asked).toEqual([{ shot: '1', time: 1 }, { shot: '2', time: 1 }, { shot: '1', time: 0 }, { shot: '1', time: 2.5 }])
    expect((await call('render_preview', { shots: ['1'], times: [1] })).said).toContain('not both')
  })

  it('keeps previews small enough for every client', async () => {
    const { client, call, pair } = await start({ PACKSHOT_TIMEOUT: '10' })
    const editor = await pair()
    editor.answer = ({ id, ...request }) => {
      const { width } = (request as { input: { width: number } }).input
      const bytes = Buffer.alloc(width * width)
      editor.send({ type: 'progress', id, value: 0.8 })
      editor.sendFile(id, { name: 'preview', mime: 'image/png', size: bytes.byteLength }, bytes, 500_000)
      return undefined
    }
    const { content, said } = await call('render_preview', { width: 1600 })
    expect((content[0] as { data: string }).data.length).toBeLessThan(1_000_000)
    expect(said).toContain('Smaller than asked for')
    expect(editor.requests).toHaveLength(2)
    const seen: number[] = []
    await client.callTool({ name: 'render_preview', arguments: { width: 1600 } }, undefined, {
      onprogress: (p) => seen.push(p.progress),
    })
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
    await call('render_preview', { width: 800 })
    expect(editor.requests).toHaveLength(5)
  })
})

describe('media', () => {
  it('says where it looked for a file', async () => {
    const { call, pair } = await start()
    await pair()
    const { failed, said } = await call('set_media', { source: 'home.png' })
    expect(failed).toBe(true)
    expect(said).toContain(`There is no file "home.png" in ${dir}`)
    expect(said).toContain('is not in this project')
  })

  it('says which files it takes when the type is none of them, whether or not there is one', async () => {
    const { call, pair } = await start()
    await pair()
    writeFileSync(join(dir, 'there.heic'), PNG)
    for (const source of ['there.heic', 'gone.heic']) {
      const { failed, said } = await call('set_media', { source })
      expect(failed).toBe(true)
      expect(said).toContain('Files that end in .heic cannot be used. Supported: png, jpg')
      expect(said).not.toContain('There is no file')
    }
    expect((await call('set_media', { source: 'Home v2.1' })).said).not.toContain('Files that end in')
  })

  it('sends a local file to the editor and puts it on the screen', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    writeFileSync(join(dir, 'home.png'), PNG)
    const { said } = await call('set_media', { source: 'home.png' })
    expect(said).toContain('"home.png" is on the screen')
    expect(editor.files[0].bytes).toEqual(PNG)
    expect(editor.project.shots[0].devices[0].screen.assetId).toBe('media1')
    // The name now belongs to an asset, so it works without the file.
    rmSync(join(dir, 'home.png'))
    expect((await call('set_media', { source: 'home.png' })).failed).toBe(false)
  })

  it('sends large files in pieces', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    const big = Buffer.concat([PNG, Buffer.alloc(3_000_000, 7)])
    writeFileSync(join(dir, 'big.png'), big)
    expect((await call('set_media', { source: join(dir, 'big.png') })).failed).toBe(false)
    expect(editor.files[0].bytes.equals(big)).toBe(true)
  })

  it('accepts data URLs', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    await call('set_media', { source: `data:image/png;base64,${PNG.toString('base64')}` })
    expect(editor.files[0].bytes).toEqual(PNG)
    expect(JSON.stringify(editor.requests)).not.toContain('base64')
  })

  it.each([
    ['a file without a media extension', '/etc/passwd', 'not a supported'],
    ['a hidden key', '~/.ssh/id_rsa', 'not a supported'],
    ['the wrong kind', './song.mp3', 'not a supported'],
    ['a missing file', './gone.png', 'no readable file'],
    ['plain http', 'http://example.com/a.png', 'only https'],
    ['the local machine', 'https://127.0.0.1/a.png', 'private network'],
    ['a name for the local machine', 'https://localhost/a.png', 'private network'],
    ['the local network', 'https://[::ffff:192.168.1.1]/a.png', 'private network'],
  ])('refuses %s', async (_, source, reason) => {
    const { call, pair } = await start()
    const editor = await pair()
    const { failed, said } = await call('set_media', { source })
    expect(failed).toBe(true)
    expect(said).toContain(reason)
    expect(editor.requests).toHaveLength(0)
  })

  it('leaves an address it cannot reach to the editor', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    const source = 'https://nowhere.invalid/a.png'
    await call('set_media', { source })
    expect(JSON.stringify(editor.requests)).toContain(source)
  })

  it('refuses a secret that only pretends to be a picture', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    writeFileSync(join(dir, 'secret.txt'), 'token=hunter2')
    symlinkSync(join(dir, 'secret.txt'), join(dir, 'innocent.png'))
    mkdirSync(join(dir, 'folder.png'))
    expect((await call('set_media', { source: './innocent.png' })).said).toContain('does not contain media')
    expect((await call('set_media', { source: './folder.png' })).said).toContain('no readable file')
    expect(editor.requests).toHaveLength(0)
  })

  it('survives a file made to keep it busy', async () => {
    const { call, pair } = await start()
    await pair()
    writeFileSync(join(dir, 'logo.svg'), `${'<!---->'.repeat(140)}nothing`)
    expect((await call('set_media', { source: './logo.svg' })).said).toContain('does not contain media')
    expect((await call('get_project')).failed).toBe(false)
  })
})

describe('exports', () => {
  it('saves into the working directory', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    const { said } = await call('export_image', { path: 'out/hero.webp' })
    expect(said).toContain(join(dir, 'out/hero.webp'))
    expect(readFileSync(join(dir, 'out/hero.webp'))).toEqual(editor.files[0].bytes)
    expect(editor.requests[0]).toMatchObject({ op: 'image', input: { format: 'webp' } })
  })

  it('asks for another format, and for a sequence of pictures', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    await call('export_video', { path: 'frames.zip', ratio: '9:16', transparent: true, sound: false })
    expect(editor.requests[0]).toMatchObject({
      op: 'video',
      input: { format: 'png', ratio: '9:16', transparent: true, sound: false },
    })
    expect((await call('export_image', { path: 'a.png', ratio: '7:3' })).failed).toBe(true)
    await call('export_image', { path: 'b.png', ratio: '9:16', also: ['9:16 whole'] })
    expect(readdirSync(dir)).toEqual(expect.arrayContaining(['b.png', 'b-9x16-whole.png']))
    expect(editor.requests.at(-1)).toMatchObject({ input: { ratio: '9:16 whole' } })
  })

  it('saves several formats in one call, each under its own name', async () => {
    const { client, call, pair } = await start()
    const editor = await pair()
    const seen: number[] = []
    const film = { path: 'film.mp4', also: ['9:16', '1:1', '9:16'], quality: 'draft' }
    await client.callTool({ name: 'export_video', arguments: film }, undefined, { onprogress: (p) => seen.push(p.progress) })
    expect(readdirSync(dir).sort()).toEqual(['film-1x1.mp4', 'film-9x16.mp4', 'film.mp4'])
    expect(editor.requests.map((r) => (r as { input: { ratio?: string } }).input.ratio)).toEqual([undefined, '9:16', '1:1'])
    expect(editor.requests[1]).toMatchObject({ input: { quality: 'draft', format: 'mp4' } })
    expect(seen.map((v) => Number(v.toFixed(3)))).toEqual([0.167, 0.5, 0.833])
    // One name that is taken stops all of it before anything renders.
    rmSync(join(dir, 'film.mp4'))
    expect((await call('export_video', film)).said).toContain('film-9x16.mp4" exists already')
    expect(existsSync(join(dir, 'film.mp4'))).toBe(false)
    expect(editor.requests).toHaveLength(3)
  })

  it('saves a picture of each shot, named after it', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    await call('export_image', { path: 'night.png', shots: ['Lights out', '2'], also: ['1:1'] })
    expect(readdirSync(dir).sort()).toEqual(['night-2-1x1.png', 'night-2.png', 'night-lights-out-1x1.png', 'night-lights-out.png'])
    expect(editor.requests.map((r) => (r as { input: { shot?: string; ratio?: string } }).input)).toMatchObject([
      { shot: 'Lights out' },
      { shot: 'Lights out', ratio: '1:1' },
      { shot: '2' },
      { shot: '2', ratio: '1:1' },
    ])
    await call('export_image', { path: 'a.png', shots: ['Dusk!', 'Dusk?'] })
    expect(readdirSync(dir).filter((f) => f.startsWith('a-'))).toEqual(['a-dusk-2.png', 'a-dusk.png'])
  })

  it('keeps the formats that were done when a later one fails', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    const plain = { type: 'result' as const, summary: 'Done.' }
    editor.answer = ({ id, ...r }) =>
      (r as { input: { ratio?: string } }).input.ratio ? { type: 'error', id, message: 'Out of memory.' } : { ...plain, id }
    const { failed, said } = await call('export_image', { path: 'a.png', also: ['1:1'] })
    expect(failed).toBe(true)
    expect(said).toMatch(/Saved .*a\.png.*\nThe others were not saved: Out of memory\./)
    expect(readdirSync(dir)).toEqual(['a.png'])
  })

  it('forwards progress of a video', async () => {
    const { client, pair } = await start()
    await pair()
    const seen: number[] = []
    await client.callTool({ name: 'export_video', arguments: { path: 'film.mp4' } }, undefined, {
      onprogress: (p) => seen.push(p.progress),
    })
    expect(seen).toEqual([0.5])
    expect(existsSync(join(dir, 'film.mp4'))).toBe(true)
  })

  it('lets a client that is busy hear of all progress before the result', async () => {
    const { client, transport, pair } = await start()
    const editor = await pair()
    const { stdout } = (transport as unknown as { _process: { stdout: NodeJS.ReadableStream } })._process
    editor.answer = ({ id }) => {
      // Everything the server says in the meantime arrives at once.
      stdout.pause()
      setTimeout(() => stdout.resume(), 300)
      editor.send({ type: 'progress', id, value: 0.5 })
      return { type: 'result', id, summary: 'Done.' }
    }
    const seen: number[] = []
    await client.callTool({ name: 'export_image', arguments: { path: 'a.png' } }, undefined, {
      onprogress: (p) => seen.push(p.progress),
    })
    expect(seen).toEqual([0.5])
  })

  it('never overwrites unless told to', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    writeFileSync(join(dir, 'a.png'), 'mine')
    expect((await call('export_image', { path: 'a.png' })).said).toContain('exists already')
    expect(readFileSync(join(dir, 'a.png'), 'utf8')).toBe('mine')
    expect(editor.requests).toHaveLength(0)
    editor.answer = ({ id }) => ({ type: 'error', id, message: 'Out of memory.' })
    expect((await call('export_image', { path: 'a.png', overwrite: true })).said).toBe('Out of memory.')
    expect(readFileSync(join(dir, 'a.png'), 'utf8')).toBe('mine')
    editor.answer = undefined
    expect((await call('export_image', { path: 'a.png', overwrite: true })).failed).toBe(false)
    expect(readFileSync(join(dir, 'a.png'))).toEqual(editor.files[0].bytes)
    expect(readdirSync(dir)).toEqual(['a.png'])
  })

  it('stays inside the working directory', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    const outside = realpathSync(mkdtempSync(join(tmpdir(), 'packshot-outside-')))
    cleanup.push(() => rmSync(outside, { recursive: true, force: true }))
    symlinkSync(outside, join(dir, 'link'))
    for (const path of ['../a.png', join(outside, 'a.png'), 'link/a.png', 'link/new/a.png'])
      expect((await call('export_image', { path })).said).toContain('is outside')
    expect((await call('export_image', { path: 'run.sh' })).said).toContain('.png, .jpg, .jpeg, .webp or .avif')
    expect(readdirSync(outside)).toEqual([])
    expect(editor.requests).toHaveLength(0)
  })

  it('does not promise a transparent JPEG', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    const { failed, said } = await call('export_image', { path: 'a.jpg', transparent: true })
    expect(failed).toBe(true)
    expect(said).toContain('.png')
    expect(editor.requests).toHaveLength(0)
  })

  it('leaves nothing behind when the editor fails', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    editor.answer = ({ id }) => ({ type: 'error', id, message: 'Out of memory.' })
    expect((await call('export_image', { path: 'a.png' })).said).toBe('Out of memory.')
    expect(readdirSync(dir)).toEqual([])
  })

  it('leaves nothing behind when the client quits', async () => {
    const { client, call, pair } = await start({ PACKSHOT_TIMEOUT: '30' })
    const editor = await pair()
    editor.answer = () => undefined
    writeFileSync(join(dir, 'b.mp4'), 'mine')
    const cut = [call('export_video', { path: 'a.mp4' }), call('export_video', { path: 'b.mp4', overwrite: true })]
    const settled = Promise.allSettled(cut)
    await expect.poll(() => editor.requests.length).toBe(2)
    expect(readdirSync(dir)).toHaveLength(3)
    await client.close()
    await settled
    await expect.poll(() => readdirSync(dir)).toEqual(['b.mp4'])
    expect(readFileSync(join(dir, 'b.mp4'), 'utf8')).toBe('mine')
  })

  it('has no file by the name asked for until it is whole, and never takes a name that is gone by then', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    editor.answer = () => undefined
    const film = call('export_video', { path: 'film.mp4' })
    await expect.poll(() => editor.requests.length).toBe(1)
    expect(readdirSync(dir)).toEqual([expect.stringMatching(/^film\.mp4\.\d+\.part$/)])
    expect((await call('export_video', { path: 'film.mp4' })).said).toContain('is being written already')
    // Another program saves one meanwhile.
    writeFileSync(join(dir, 'film.mp4'), 'mine')
    editor.answer = undefined
    editor.handle(editor.requests[0])
    expect((await film).said).toContain(join(dir, 'film-2.mp4'))
    expect(readFileSync(join(dir, 'film.mp4'), 'utf8')).toBe('mine')
    expect(readdirSync(dir).sort()).toEqual(['film-2.mp4', 'film.mp4'])
  })

  it('finds a name for each export that was given none', async () => {
    const { call, pair } = await start()
    await pair()
    const done = await Promise.all([1, 2, 3].map(() => call('export_image')))
    expect(done.filter((d) => d.failed)).toEqual([])
    expect(readdirSync(dir)).toHaveLength(3)
  })
})

describe('settings', () => {
  it.each([
    ['PACKSHOT_TIMEOUT', '2m'],
    ['PACKSHOT_TIMEOUT', '0'],
    ['PACKSHOT_TIMEOUT', '1e9'],
    ['PACKSHOT_PORT', 'any'],
  ])('refuses to start with %s set to %s', (name, value) => {
    const run = spawnSync(process.execPath, [join(root, 'dist/index.js')], { env: { [name]: value }, input: '' })
    expect(run.status).toBe(1)
    expect(run.stderr.toString()).toContain(`${name} is "${value}", expected`)
  })

  it('refuses to start with a folder that is not there', () => {
    const value = join(dir, 'nowhere')
    const run = spawnSync(process.execPath, [join(root, 'dist/index.js')], { env: { PACKSHOT_DIR: value }, input: '' })
    expect(run.status).toBe(1)
    expect(run.stderr.toString()).toContain(`PACKSHOT_DIR is "${value}", expected a folder that exists.`)
  })

  it('takes an empty value for none', async () => {
    const { call, pair } = await start({ PACKSHOT_TIMEOUT: '', PACKSHOT_EDITOR: '', PACKSHOT_ORIGINS: '', PACKSHOT_DIR: '' })
    await pair()
    expect((await call('get_project')).failed).toBe(false)
  })
})

describe('trust', () => {
  it('refuses other websites, missing origins and foreign hosts', async () => {
    const { link } = await start({ PACKSHOT_ORIGINS: 'https://studio.example' })
    const { port } = readLink(await link())
    const can = async (headers: Record<string, string>) => {
      const { socket, opened } = openSocket(port, headers)
      cleanup.push(() => socket.terminate())
      return opened
    }
    expect(await can({ origin: 'https://evil.example' })).toBe(false)
    expect(await can({ origin: 'http://localhost.evil.example' })).toBe(false)
    expect(await can({ origin: 'null' })).toBe(false)
    expect(await can({})).toBe(false)
    expect(await can({ origin: 'http://localhost:5173', host: 'evil.example' })).toBe(false)
    expect(await can({ origin: 'https://studio.example' })).toBe(true)
    expect(await can({ origin: 'http://127.0.0.1:5414' })).toBe(true)
  })

  it('refuses a wrong code and anything before the code', async () => {
    const { link, call } = await start()
    const text = await link()
    const stranger = await FakeEditor.connect(text, 'x'.repeat(22))
    expect(await stranger.closed).toBe(BRIDGE_CLOSE.badToken)
    expect(stranger.trusted).toBe(false)
    const early = openSocket(readLink(text).port)
    await early.opened
    early.socket.send(JSON.stringify({ type: 'result', id: 1, summary: 'hi' }))
    expect(await early.closed).toBe(BRIDGE_CLOSE.badMessage)
    expect((await call('get_project')).failed).toBe(true)
  })

  it('drops oversized messages', async () => {
    const { pair, call } = await start()
    const editor = await pair()
    editor.socket.send('x'.repeat(5 * 1024 * 1024))
    // The server hangs up while the rest is still on its way, so the reason (1009) may not get through.
    expect([1009, 1006]).toContain(await editor.closed)
    await pair()
    expect((await call('get_project')).failed).toBe(false)
  })

  it('gives every session its own code', async () => {
    const [a, b] = await Promise.all([start(), start()])
    expect(readLink(await a.link()).token).not.toBe(readLink(await b.link()).token)
  })
})

describe('connection', () => {
  it('shows the editor that it knows the code, and says goodbye for good', async () => {
    const { client, pair } = await start()
    const editor = await pair()
    expect(editor.trusted).toBe(true)
    await client.close()
    expect(await editor.closed).toBe(BRIDGE_CLOSE.stopped)
  })

  it('moves to the newest editor', async () => {
    const { call, pair } = await start()
    const first = await pair()
    const second = await pair()
    expect(await first.closed).toBe(BRIDGE_CLOSE.replaced)
    await call('set_canvas', { name: 'Second' })
    expect(second.project.name).toBe('Second')
    expect(first.project.name).toBe('Test')
  })

  it('says so when the session moves in the middle of a request', async () => {
    const { call, pair } = await start({ PACKSHOT_TIMEOUT: '10' })
    const first = await pair()
    first.answer = () => undefined
    const pending = call('render_preview')
    await expect.poll(() => first.requests.length).toBe(1)
    await pair()
    expect((await pending).said).toContain('another tab')
    expect((await call('get_project')).failed).toBe(false)
  })

  it('tells about an editor of another version', async () => {
    const { call, link, pair } = await start()
    const { socket, opened, closed } = openSocket(readLink(await link()).port)
    await opened
    socket.send(JSON.stringify({ type: 'hello', protocol: BRIDGE_PROTOCOL + 1, nonce: 'n' }))
    expect(await closed).toBe(BRIDGE_CLOSE.oldProtocol)
    expect((await call('get_project')).said).toContain('another version')
    expect(await link()).toContain('another version')
    const editor = await pair()
    editor.socket.close(BRIDGE_CLOSE.left)
    await editor.closed
    expect((await call('get_project')).said).not.toContain('another version')
  })

  it('does not claim that a change it gave up on never happened', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    editor.answer = () => undefined
    expect((await call('add_text', { text: 'Ship faster' })).said).toContain('get_project before you try again')
  })

  it.skipIf(process.platform === 'win32')('goes on with a request that a sleeping computer interrupted', async () => {
    const { transport, call, pair } = await start()
    const editor = await pair()
    editor.answer = () => undefined
    const pending = call('render_preview')
    await expect.poll(() => editor.requests.length).toBe(1)
    process.kill(transport.pid!, 'SIGSTOP')
    await new Promise((ok) => setTimeout(ok, 3500))
    process.kill(transport.pid!, 'SIGCONT')
    await new Promise((ok) => setTimeout(ok, 200))
    editor.sendFile(editor.requests[0].id, { name: 'preview', mime: 'image/png', size: PNG.byteLength }, PNG)
    expect((await pending).failed).toBe(false)
  })

  it('gives up on a silent editor and cancels the work', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    editor.answer = () => undefined
    const { failed, said } = await call('render_preview')
    expect(failed).toBe(true)
    expect(said).toContain('did not answer')
    expect(editor.cancelled).toEqual([editor.requests[0].id])
  })

  it('reports a disconnect in the middle of a request', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    editor.answer = () => {
      editor.socket.terminate()
      return undefined
    }
    const { failed, said } = await call('export_image', { path: 'a.png' })
    expect(failed).toBe(true)
    expect(said).toContain('disconnected')
    expect(readdirSync(dir)).toEqual([])
  })

  it('waits for an editor that is reloading', async () => {
    const { call, link, pair } = await start()
    const text = await link()
    const editor = await pair()
    editor.socket.close()
    await editor.closed
    const pending = call('set_canvas', { name: 'After reload' })
    await new Promise((ok) => setTimeout(ok, 300))
    const back = await FakeEditor.connect(text)
    cleanup.push(() => back.socket.terminate())
    expect((await pending).failed).toBe(false)
    expect(back.project.name).toBe('After reload')
  })

  it('respects that the person disconnected', async () => {
    const { call, pair } = await start()
    const editor = await pair()
    editor.socket.close(BRIDGE_CLOSE.left)
    await editor.closed
    const { failed, said } = await call('set_canvas', { name: 'Again' })
    expect(failed).toBe(true)
    expect(said).toContain('Ask whether you should go on')
  })

  it('finds a free port when several clients start at once', async () => {
    const busy = createServer().listen(PORT, '127.0.0.1')
    await new Promise((ok) => busy.once('listening', ok))
    cleanup.push(() => busy.close())
    const servers = await Promise.all([start(), start(), start()])
    const ports = await Promise.all(servers.map(async (s) => readLink(await s.link()).port))
    expect(new Set(ports).size).toBe(3)
    expect(ports).not.toContain(PORT)
  })

  it('frees its port when the client leaves', async () => {
    const { client, link } = await start()
    const { port } = readLink(await link())
    await client.close()
    await expect
      .poll(async () => {
        const { socket, opened } = openSocket(port)
        const open = await opened
        socket.terminate()
        return open
      })
      .toBe(false)
  })
})
