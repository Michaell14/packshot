#!/usr/bin/env node
// Renders the sample screens in ./screens to apps/studio/public/samples.
//
//   node scripts/samples/build.mjs                  everything
//   node scripts/samples/build.mjs tide-chart       some of it
//   node scripts/samples/build.mjs --png /tmp/look  lossless PNGs to inspect, nothing encoded
//
// Sizes come from packages/core/src/samples.ts. Needs Node 22.18 or later and ffmpeg.
// Fonts are fetched into a cache outside the repo (override with SAMPLE_FONTS).
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { SAMPLES } from '../../packages/core/src/samples.ts'

const { chromium } = createRequire(import.meta.url)('playwright')
const run = promisify(execFile)

const here = import.meta.dirname
const out = resolve(here, '../../apps/studio/public/samples')
const fonts = process.env.SAMPLE_FONTS ?? join(tmpdir(), 'packshot-sample-fonts')
const args = process.argv.slice(2)
const pngAt = args.indexOf('--png')
const png = pngAt < 0 ? null : resolve(args.splice(pngAt, 2)[1])

/** Device pixels per CSS pixel. Watches and tablets are 2x like the desktops. */
const DENSITY = { phone: 3, desktop: 2, tablet: 2, watch: 2, page: 2 }
/** Recordings drive an existing screen through its `seek(seconds)`. Some screens lay themselves out for a second size. */
const SOURCE = {
  'tide-scrub': 'tide-chart',
  'type-morph': 'type-tool',
  'night-train-cover': 'night-train',
  'bakery-board-11': 'bakery-board',
  'weaving-draft-11': 'weaving-draft',
}
/** Printed in flat colour, so 256 of them look the same as millions and stay lossless. */
const FLAT = new Set(['sail-freight', 'type-tool', 'bakery-board', 'bakery-board-11'])
const FPS = 60
const LIMIT = 480_000
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' }

async function installFonts() {
  const wanted = JSON.parse(await readFile(join(here, 'fonts.json'), 'utf8'))
  const missing = Object.keys(wanted).filter((name) => !existsSync(join(fonts, 'node_modules', name)))
  if (!missing.length) return
  await mkdir(fonts, { recursive: true })
  await run('npm', ['install', '--prefix', fonts, '--no-audit', '--no-fund', ...missing.map((n) => `${n}@${wanted[n]}`)])
}

/** Serves the screens and fonts from disk, without a server. */
const serve = async (route) => {
  const path = decodeURIComponent(new URL(route.request().url()).pathname)
  const file = path.startsWith('/fonts/') ? join(fonts, 'node_modules', path.slice(7)) : join(here, path)
  try {
    await route.fulfill({ body: await readFile(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' })
  } catch {
    await route.fulfill({ status: 404, body: '' })
  }
}

const ffmpeg = (...options) => run('ffmpeg', ['-y', '-loglevel', 'error', ...options])

/** Lossless keeps coloured hairlines clean in macro shots. Fall back to lossy only when it gets heavy. */
async function encodeImage(buffer, file, flat) {
  const source = join(tmpdir(), `packshot-${process.pid}.png`)
  await writeFile(source, buffer)
  const palette = '[0]split[a][b];[a]palettegen=reserve_transparent=0[p];[b][p]paletteuse=dither=none,format=bgra'
  await ffmpeg('-i', source, ...(flat ? ['-filter_complex', palette] : []), '-c:v', 'libwebp', '-lossless', '1', '-quality', '100', '-compression_level', '6', file)
  for (const q of [94, 91, 88, 84, 80, 74, 68, 62]) {
    if ((await stat(file)).size <= LIMIT) break
    await ffmpeg('-i', source, '-c:v', 'libwebp', '-quality', String(q), '-compression_level', '6', file)
  }
  await unlink(source)
}

async function encodeVideo(page, sample, file) {
  const encoder = spawn('ffmpeg', [
    ...['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-'],
    ...['-vf', `crop=${sample.width}:${sample.height}:0:0,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
    ...['-c:v', 'libx264', '-profile:v', 'high', '-preset', 'veryslow', '-crf', '21', '-movflags', '+faststart', file],
  ], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((ok, fail) => encoder.on('close', (code) => (code ? fail(new Error(`ffmpeg ${code}`)) : ok())))
  for (let i = 0; i < sample.duration * FPS; i++) {
    await page.evaluate((t) => window.seek(t), i / FPS)
    if (!encoder.stdin.write(await page.screenshot())) await new Promise((ok) => encoder.stdin.once('drain', ok))
  }
  encoder.stdin.end()
  await done
}

await installFonts()
await mkdir(png ?? out, { recursive: true })
const wanted = args.length ? SAMPLES.filter((s) => args.includes(s.id)) : SAMPLES
const browser = await chromium.launch({ args: ['--font-render-hinting=none', '--force-color-profile=srgb'] })
for (const sample of wanted) {
  const density = sample.type === 'video' && sample.kind === 'desktop' ? 1.25 : DENSITY[sample.kind]
  const page = await browser.newPage({
    viewport: { width: Math.round(sample.width / density), height: Math.ceil(sample.height / density) },
    deviceScaleFactor: density,
  })
  page.on('pageerror', (e) => console.error(`${sample.id}: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && console.error(`${sample.id}: ${m.text()}`))
  await page.route('**/*', serve)
  await page.goto(`http://samples.test/screens/${SOURCE[sample.id] ?? sample.id}.html`)
  await page.evaluate(() => Promise.all([document.fonts.ready, window.ready]))
  const file = png ? join(png, `${sample.id}.png`) : join(out, sample.src.replace('samples/', ''))
  if (sample.type === 'video' && !png) await encodeVideo(page, sample, file)
  else {
    const buffer = await page.screenshot()
    await (png ? writeFile(file, buffer) : encodeImage(buffer, file, FLAT.has(sample.id)))
  }
  await page.close()
  console.log(`${sample.id}  ${Math.round((await stat(file)).size / 1000)} KB`)
}
await browser.close()
