#!/usr/bin/env node
// Renders the long sheet of paper of the website with every device on it, from apps/studio/src/site/shots/line-up.ts,
// once for wide windows and once for phones.
//
//   node scripts/site-devices.mjs                          both, to apps/studio/public/site/devices
//   node scripts/site-devices.mjs small                    only the one for phones
//   node scripts/site-devices.mjs --draft --out /tmp/x     small and quick, somewhere else
//   node scripts/site-devices.mjs --samples 96             smoother shadows, for the same pictures
//
// A sheet is not one picture out of Packshot. It is six, each a project like any other, and this script joins them: they
// show the same paper where they meet, with nothing on it, and dissolve into each other there. Stop it at any time. The
// photographs that are finished are kept in node_modules/.cache/site-devices, so the next run goes on from there.
// Next to the pictures it writes `devices.json` with the place of each device on both sheets, so the page can point at
// them. A device that is in the catalogue but not in the line-up stops the script.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const root = resolve(import.meta.dirname, '..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: join(root, 'apps/studio/public/site/devices') },
    draft: { type: 'boolean', default: false },
    samples: { type: 'string' },
  },
})
const setting = { height: values.draft ? 480 : 1440, samples: Number(values.samples ?? (values.draft ? 12 : 48)) }

/** Heights of the files. Browsers without AVIF get one size. A draft has the same files, so a page can use it. */
const FILES = [
  ...[720, 1080, 1440].map((height) => ({ height, type: 'avif' })),
  { height: 1080, type: 'webp' },
]
/**
 * The paper is one long gradient, and browsers unpack its colours in 256 steps that can be seen. This tells them to put
 * back the fine grain of the photographs, which the encoder wipes away: as strong as that was in the brightness, and
 * enough of it in the colours to hide the steps. The format is that of libaom.
 */
const GRAIN = `filmgrn1
E 0 9223372036854775807 1 7391 1
	p 0 7 0 11 0 1 128 192 256 128 192 256
	sY 2  0 38 255 38
	sCb 2  0 32 255 32
	sCr 2  0 32 255 32
	cY
	cCb 0
	cCr 0
`
const ENCODE = {
  avif: {
    scale: ':out_color_matrix=bt709:out_range=pc,format=yuv420p10le',
    options: [
      ...['-c:v', 'libaom-av1', '-usage', 'allintra', '-still-picture', '1', '-crf', '26', '-cpu-used', '4', '-row-mt', '1'],
      // The third mode of deltaq spends more on what is smooth. Without it the paper is a little off at the joints.
      ...['-aom-params', 'film-grain-table=grain.tbl:deltaq-mode=3'],
      ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', '-color_range', 'pc'],
    ],
  },
  webp: { scale: '', options: ['-c:v', 'libwebp', '-quality', '82', '-compression_level', '6'] },
}

const out = resolve(values.out)
const kept = join(root, 'node_modules/.cache/site-devices')
const record = join(out, 'devices.json')
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)
const ffmpeg = (inputs, graph, outputs) =>
  // From the folder of the grain, because its path cannot have a colon in it.
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs.flatMap((i) => ['-i', i]), '-filter_complex', graph, ...outputs], {
    cwd: kept,
  })

/**
 * Runs in the page. What can be seen of each device in a photograph, from left, from top, width and height as shares of
 * it: every one is drawn alone, and what stands nearer to the camera covers it.
 */
async function measure({ project, width, height }) {
  const [shot] = project.shots
  // Of two that lie on each other the upper one is nearer. Otherwise the height says nothing: only the first has one.
  const nearer = shot.devices.toSorted((a, b) => b.position[2] - a.position[2] || b.position[1] - a.position[1])
  const canvas = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  const covered = new Uint8Array(width * height)
  const places = {}
  for (const { id } of nearer) {
    const alone = {
      ...shot,
      devices: shot.devices.map((d) => ({ ...d, visible: d.id === id })),
      background: { type: 'transparent' },
      set: { id: 'none' },
      lighting: { ...shot.lighting, shadow: { enabled: false } },
      effects: { ...shot.effects, bloom: { enabled: false } },
    }
    const { png } = await window.renderJob({ project: { ...project, shots: [alone] }, width, height, samples: 1, time: 0 })
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
    canvas.clearRect(0, 0, width, height)
    canvas.drawImage(await createImageBitmap(new Blob([bytes])), 0, 0)
    const { data } = canvas.getImageData(0, 0, width, height)
    const [across, down] = [new Uint16Array(width), new Uint16Array(height)]
    for (let i = 0; i < covered.length; i++) {
      if (data[4 * i + 3] < 128) continue
      if (!covered[i]) {
        across[i % width]++
        down[Math.floor(i / width)]++
      }
      covered[i] = 1
    }
    // A few pixels between two edges are not something that anybody sees.
    const [[left, right], [top, bottom]] = [across, down].map((line) => {
      const seen = (count) => count > 4
      return [line.findIndex(seen), line.findLastIndex(seen) + 1]
    })
    places[id] = [left / width, top / height, (right - left) / width, (bottom - top) / height]
  }
  return places
}

const server = await createServer({
  root: join(root, 'apps/studio'),
  configFile: join(root, 'apps/studio/vite.config.ts'),
  mode: 'harness',
  logLevel: 'error',
  cacheDir: join(root, 'node_modules/.vite-shot-0'),
  server: { port: 5950, strictPort: false, hmr: false, watch: null, fs: { strict: false } },
})
let browser
/** The page that renders, opened for the first picture that has to be made. */
async function camera() {
  if (browser) return browser.contexts()[0].pages()[0]
  await server.listen()
  browser = await chromium.launch()
  const page = await (await browser.newContext()).newPage()
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/harness.html`)
  await page.waitForFunction(() => 'renderJob' in window, null, { timeout: 60000 })
  return page
}

/** One stretch of a sheet, cut in the middle of the laps with its neighbours, in all sizes. */
function cut(photos, n, lap, files) {
  const first = Math.max(0, n - 1)
  /** Part of a photograph, as wide and as far from its left edge as it says. */
  const part = (i, wide, from, name) => `[${i - first}:v]crop=${wide}:ih:${from}:0,format=gbrp[${name}]`
  // Eases in and out, so that not even the ends of the dissolve can be seen.
  const dissolve = "blend=all_expr='A+(B-A)*(X/W)*(X/W)*(3-2*X/W)'"
  const joint = (i, side, from) => [
    part(i, lap, `iw-${lap}`, `${side}a`),
    part(i + 1, lap, 0, `${side}b`),
    `[${side}a][${side}b]${dissolve},crop=iw/2:ih:${from}:0[${side}]`,
  ]
  const parts = [
    ...(n ? joint(n - 1, 'left', 'iw/2') : [part(n, lap / 2, lap / 2, 'left')]),
    part(n, `iw-${2 * lap}`, lap, 'middle'),
    ...(photos[n + 1] ? joint(n, 'right', 0) : [part(n, lap / 2, `iw-${lap}`, 'right')]),
    `[left][middle][right]hstack=3,split=${files.length}${files.map((_, i) => `[t${i}]`).join('')}`,
    ...files.map(([, height, type], i) => `[t${i}]scale=-2:${height}:flags=lanczos${ENCODE[type].scale}[o${i}]`),
  ]
  const outputs = files.flatMap(([file, , type], i) => ['-map', `[o${i}]`, '-frames:v', '1', ...ENCODE[type].options, file])
  ffmpeg(photos.slice(first, n + 2), parts.join(';'), outputs)
}

try {
  const { createProject, DEVICES } = await server.ssrLoadModule('@packshot/core')
  const { LAP, LINE_UP } = await server.ssrLoadModule('/src/site/shots/line-up.ts')
  const unknown = positionals.filter((shape) => !LINE_UP[shape])
  if (unknown.length) throw new Error(`Nothing called ${unknown.join(', ')}. There is: ${Object.keys(LINE_UP).join(', ')}`)

  await mkdir(kept, { recursive: true })
  await writeFile(join(kept, 'grain.tbl'), GRAIN)
  await mkdir(out, { recursive: true })
  /** A stretch with its project as the page that renders wants it, and a print of all that its photograph depends on. */
  const ready = ({ name, wide, project: input }) => {
    const project = createProject({ id: name, ...input })
    for (const a of project.assets) a.src = `/${a.src}`
    return { name, wide, project, print: hash([project, setting]) }
  }
  const made = JSON.parse(await readFile(record, 'utf8').catch(() => '{}'))
  const lap = 2 * LAP * setting.height
  let changed = false
  for (const [shape, sheet] of Object.entries(LINE_UP)) {
    if (positionals.length && !positionals.includes(shape)) continue
    const stretches = sheet.map(ready)
    const there = new Set(stretches.flatMap(({ project }) => project.shots[0].devices.map(({ model }) => model)))
    const lost = DEVICES.filter((d) => (d.family !== 'flat' || d.id === 'tv') && !there.has(d.id))
    if (lost.length) throw new Error(`Not in the line-up: ${lost.map((d) => d.id).join(', ')}`)

    made[shape] ??= {}
    const photos = stretches.map(({ print }) => join(kept, `${print}.png`))
    for (const [n, { name, project }] of stretches.entries()) {
      const files = FILES.map(({ height, type }) => [join(out, `${shape}-${name}-${height}.${type}`), height, type])
      // Its edges show its neighbours too.
      const print = hash([stretches.slice(Math.max(0, n - 1), n + 2).map((s) => s.print), FILES, ENCODE, GRAIN, cut.toString(), measure.toString()])
      if (made[shape][name]?.print === print && files.every(([file]) => existsSync(file))) continue
      changed = true
      for (const i of [n - 1, n, n + 1].filter((i) => stretches[i] && !existsSync(photos[i]))) {
        const start = performance.now()
        const { name, wide, project } = stretches[i]
        // Even, like the canvas of the project. Of an odd one the colours of the last column would come out wrong.
        const width = 2 * Math.round(((wide + 2 * LAP) * setting.height) / 2)
        const job = { project, width, height: setting.height, samples: setting.samples, time: 0 }
        const { png } = await (await camera()).evaluate((job) => window.renderJob(job), job)
        await writeFile(`${photos[i]}.part`, Buffer.from(png, 'base64'))
        await rename(`${photos[i]}.part`, photos[i])
        const seconds = ((performance.now() - start) / 1000).toFixed(0)
        console.log(`${shape} ${name}: ${width} × ${setting.height}, ${setting.samples} samples, ${seconds} s`)
      }
      const whole = stretches[n].wide + 2 * LAP
      const places = await (await camera()).evaluate(measure, { project, width: Math.round(whole * 480), height: 480 })
      const outside = Object.keys(places).filter((id) => {
        const [x, y, w, h] = places[id]
        return Math.min(x * whole, (1 - x - w) * whole) <= LAP || y <= 0 || y + h >= 1
      })
      if (outside.length) throw new Error(`Not all of it in ${shape} ${name}: ${outside.join(', ')}`)
      cut(photos, n, lap, files)
      const heights = ([x, y, w, h]) => [x * whole - LAP, y, w * whole, h].map((v) => Number(v.toFixed(4)))
      made[shape][name] = {
        print,
        places: Object.fromEntries(Object.entries(places).map(([id, place]) => [id, heights(place)])),
      }
      await writeFile(record, JSON.stringify(made))
    }

    const band = join(out, 'band.webp')
    if (shape === 'wide' && (changed || !existsSync(band))) {
      const tiles = stretches.map(({ name }) => join(out, `wide-${name}-1080.webp`))
      const all = tiles.map((_, i) => `[${i}:v]`).join('')
      ffmpeg(tiles, `${all}hstack=${tiles.length},scale=-2:128:flags=lanczos`, ENCODE.webp.options.concat(band))
    }
  }
  if (!changed) console.log('Nothing to do')
  if (!values.draft) {
    // Photographs of a line-up that is no longer the one there is.
    const wanted = Object.values(LINE_UP).flat().map((stretch) => `${ready(stretch).print}.png`)
    const old = (await readdir(kept)).filter((file) => file.includes('.png') && !wanted.includes(file))
    for (const file of old) await rm(join(kept, file))
  }
} finally {
  await browser?.close()
  await server.close()
}
