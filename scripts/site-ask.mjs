#!/usr/bin/env node
// Holds the conversation on the website again and keeps what comes out of it, for public/site/ask.
//
//   node scripts/site-ask.mjs                          the pictures and the film between the first two
//   node scripts/site-ask.mjs pictures                 only these: pictures, film
//   node scripts/site-ask.mjs --draft --out /tmp/x     smaller and quicker, somewhere else
//   node scripts/site-ask.mjs pictures --say           also prints what the server answers to every call
//
// The pictures come from the MCP server in packages/mcp, which is given the calls in apps/studio/src/site/shots/ask.ts,
// and from the editor it is connected to. The film is the same project, rendered frame by frame. Frames are kept in
// --frames, and a second run only renders those that are missing.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const root = resolve(import.meta.dirname, '..')
const studio = join(root, 'apps/studio')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: join(studio, 'public/site/ask') },
    frames: { type: 'string', default: join(tmpdir(), 'packshot-ask') },
    draft: { type: 'boolean', default: false },
    say: { type: 'boolean', default: false },
  },
})
const wanted = (part) => !positionals.length || positionals.includes(part)
const out = resolve(values.out)
const temp = await mkdtemp(join(tmpdir(), 'packshot-ask-'))

/** The pictures of the page: what they are called in the conversation, and the widths the page asks for. */
const PICTURES = [
  { name: 'noon', file: 'noon.png', widths: [900, 1600] },
  { name: 'run', file: 'last-run.png', widths: [1200, 2560] },
  { name: 'story', file: 'last-run-story.png', widths: [720, 1080] },
]
const FILM = { width: values.draft ? 800 : 1600, fps: values.draft ? 12 : 24, samples: values.draft ? 6 : 16 }

const bundle = async (entry, name, more) => {
  const outfile = join(temp, `${name}.mjs`)
  await build({ entryPoints: [join(root, entry)], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'error', ...more })
  return outfile
}
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args.map(String)], { stdio: 'inherit' })

/** Starts the server the way an AI tool does, in the folder with the screenshot. */
async function startServer(editor, folder) {
  const server = await bundle('packages/mcp/src/index.ts', 'server', {
    define: { PACKAGE_VERSION: '"site"' },
    banner: { js: "import { createRequire } from 'node:module'\nconst require = createRequire(import.meta.url)" },
  })
  const client = new Client({ name: 'claude-code', version: '1.0.0' })
  // Without a graphics card one picture can take longer than anybody would wait for an answer.
  const env = { PATH: process.env.PATH, PACKSHOT_EDITOR: editor, PACKSHOT_TIMEOUT: '900' }
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], cwd: folder, env }))
  const call = async (name, input = {}) => {
    const { content, isError } = await client.callTool({ name, arguments: input }, undefined, { timeout: 3_600_000 })
    const said = content.map((c) => c.text ?? `[${c.type}]`).join('\n')
    if (isError) throw new Error(`${name}: ${said}`)
    if (values.say) console.log(`${name}\n  ${said.replaceAll('\n', '\n  ')}`)
    return said
  }
  return { call, close: () => client.close() }
}

/** Makes every call of the conversation in order. Returns the folder it was held in, with the pictures. */
async function talk({ TURNS, SCREENSHOT }) {
  const folder = join(temp, 'launch')
  await mkdir(folder)
  ffmpeg('-i', join(studio, 'public', SCREENSHOT.src), join(folder, SCREENSHOT.file))
  const vite = await createServer({
    root: studio,
    configFile: join(studio, 'vite.config.ts'),
    logLevel: 'error',
    cacheDir: join(studio, 'node_modules/.vite-ask'),
    server: { port: 5900 + (process.pid % 90), hmr: false, watch: null },
  })
  await vite.listen()
  const editor = `http://127.0.0.1:${vite.httpServer.address().port}/editor/`
  const browser = await chromium.launch()
  const server = await startServer(editor, folder)
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 640 } })
    page.setDefaultTimeout(170_000)
    page.on('pageerror', (e) => console.error('page error:', e.message))
    const [link] = /http\S+#connect=\S+/.exec(await server.call('open_editor'))
    await page.goto(link)
    await page.getByRole('button', { name: 'Allow', exact: true }).click()
    await page.getByRole('status').getByText('is connected').waitFor()
    const small = (path) => ({ quality: 'draft', width: PICTURES.find((p) => p.file === path).widths[0] / 1.25 })
    const picture = (path) => server.call('export_image', { path, ...(values.draft && small(path)) })
    for (const [i, { calls }] of TURNS.entries()) {
      for (const [name, input] of calls) {
        const start = Date.now()
        // A draft leaves out the looks at the picture on the way, which cost as much as the picture.
        if (name === 'export_image') await picture(input.path)
        else if (name !== 'render_preview' || !values.draft) await server.call(name, input)
        console.log(`${name}  ${Date.now() - start} ms`)
      }
      // The person only sees this one in the editor. On the page it is the first picture.
      if (i === 0) await picture(PICTURES[0].file)
    }
  } finally {
    await server.close()
    await browser.close()
    await vite.close()
  }
  return folder
}

try {
  await mkdir(out, { recursive: true })
  const shots = await import(await bundle('apps/studio/src/site/shots/ask.ts', 'shots'))

  if (wanted('pictures')) {
    const folder = await talk(shots)
    for (const { name, file, widths } of PICTURES) {
      for (const width of widths) {
        const target = join(out, `${name}-${width}.webp`)
        ffmpeg('-i', join(folder, file), '-vf', `scale=${width}:-2:flags=lanczos`, '-c:v', 'libwebp', '-quality', 84, target)
      }
    }
  }

  if (wanted('film')) {
    const { width, fps, samples } = FILM
    const project = shots.change(shots.afterEach())
    for (const a of project.assets) a.src = `/${a.src}`
    const height = Math.round((width * project.canvas.height) / project.canvas.width / 2) * 2
    const dir = join(resolve(values.frames), values.draft ? 'draft' : 'full')
    await mkdir(dir, { recursive: true })
    const frames = Math.round(project.shots[0].duration * fps)
    const jobs = Array.from({ length: frames }, (_, i) => ({
      out: join(dir, `${String(i).padStart(3, '0')}.png`),
      ...{ project, w: width, h: height, t: i / fps, samples },
    })).filter((job) => !existsSync(job.out))
    if (jobs.length) {
      const batch = join(temp, 'batch.json')
      await writeFile(batch, JSON.stringify(jobs))
      execFileSync(process.execPath, [join(root, 'scripts/shot.mjs'), batch], { stdio: 'inherit' })
    }
    const color = ['-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
    const h264 = [...color, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', 21, '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
    ffmpeg('-framerate', fps, '-i', join(dir, '%03d.png'), ...h264, join(out, 'change.mp4'))
  }
} finally {
  await rm(temp, { recursive: true, force: true })
}
