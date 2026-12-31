#!/usr/bin/env node
// Renders the picture of the website that takes every shape, from apps/studio/src/site/shots/parcel.ts to
// apps/studio/public/site/formats. Right next to them it writes down where things are in it, in picture.json, and the
// project of every format as the studio is to open it, in projects.json.
//
//   node scripts/site-formats.mjs                         everything that is not there yet
//   node scripts/site-formats.mjs layout                  only the two files. Says which pictures do not go with them
//   node scripts/site-formats.mjs stills                  only these: stills, frames, masks, letters
//   node scripts/site-formats.mjs square 04.webp          only this still and this frame
//   node scripts/site-formats.mjs --draft --out /tmp/x    smaller and quicker, somewhere else
//   node scripts/site-formats.mjs --force                 again, for example after a change to the engine
//
// The editor itself lays the picture out for each format. Between two formats the camera goes in a straight line.
// Stop it at any time: every file is saved as soon as it is finished and the next run goes on from there.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { createServer } from 'vite'

const { chromium } = createRequire(import.meta.url)('playwright')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    draft: { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
  },
})
const studio = resolve(import.meta.dirname, '../apps/studio')
const site = join(studio, 'src/site')
const out = resolve(values.out ?? join(studio, 'public/site/formats'))

/** Pixels on the long side of a still, and on a side of the square that has as many as a frame. */
const FULL = { stills: { widths: [1100, 2200], samples: 48 }, frames: { side: 1300, samples: 16 } }
const DRAFT = { stills: { widths: [1100, 2200], samples: 12, scale: 0.4 }, frames: { side: 1300, samples: 8, scale: 0.48 } }
const setting = values.draft ? DRAFT : FULL
/** Masks have one soft edge and nothing else, so they can be small. */
const MASK = 640
/** Pixels in one em of the letters. */
const EM = 256
/**
 * The largest change of shape from one frame to the next, as a logarithm. Laid on each other phone on phone, the screens
 * of two neighbours are then a quarter of a pixel apart and the edge of the board three, in a phone 500 pixels high.
 */
const STEP = 0.11

const temp = await mkdtemp(join(tmpdir(), 'packshot-formats-'))
const even = (v) => Math.max(2, Math.round(v / 2) * 2)
const neat = (v) => Number(v.toFixed(4))
const mix = (a, b, k) => a + (b - a) * k

async function load(entry) {
  const outfile = join(temp, `${createHash('sha256').update(entry).digest('hex').slice(0, 8)}.mjs`)
  await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' })
  return import(outfile)
}
const core = await load(resolve(import.meta.dirname, '../packages/core/src/index.ts'))
const { FORMATS } = await load(join(site, 'formats/places.ts'))
const { PARCEL } = await load(join(site, 'shots/parcel.ts'))

const project = core.createProject(PARCEL)
const plain = structuredClone(project.shots[0])
// Pages are served from the site root in the harness, relative to it in the app.
for (const a of project.assets) a.src = `/${a.src}`

/** Opens the page that has the engine in it. */
async function open() {
  const server = await createServer({
    root: studio,
    configFile: join(studio, 'vite.config.ts'),
    logLevel: 'error',
    cacheDir: join(studio, `node_modules/.vite-shot-${process.pid % 4}`),
    server: { port: 5300 + (process.pid % 600), hmr: false, watch: null, fs: { strict: false } },
  })
  await server.listen()
  const browser = await chromium.launch()
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error('page error:', e.message))
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/harness.html`)
  await page.waitForFunction(() => 'renderJob' in window, null, { timeout: 60000 })
  return { page, close: () => browser.close().then(() => server.close()) }
}

/** The project in every format, the words broken into lines, and a picture of each word. */
const layOut = ([project, sizes, em]) =>
  Promise.all([
    import('/src/editor/formats.ts'),
    import('/src/engine/layers/fonts.ts'),
    import('/src/engine/layers/layout.ts'),
  ]).then(async ([{ inFormat }, { measureText }, { fontOf, layerBounds, layoutText }]) => {
    const formats = []
    for (const { width, height } of sizes) {
      const { shots } = await inFormat(project, { width, height })
      const [layer] = shots[0].layers
      const ratio = width / height
      const { x, y } = layerBounds(layer, ratio, measureText)
      const { words } = layoutText(layer, ratio, measureText)
      formats.push({ shot: shots[0], x, y, em: layer.size, words: words.map((w) => [w.x, w.y]) })
    }
    const [layer] = project.shots[0].layers
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    const font = fontOf(layer).replace(/\d+px/, `${em}px`)
    const spacing = `${layer.tracking * em}px`
    Object.assign(context, { font, letterSpacing: spacing })
    let x = 0
    const cells = layer.text.split(/\s+/).map((word) => {
      const m = context.measureText(word)
      const [left, up] = [Math.ceil(m.actualBoundingBoxLeft) + 2, Math.ceil(m.actualBoundingBoxAscent) + 2]
      const w = left + Math.ceil(m.actualBoundingBoxRight) + 2
      const cell = { word, box: [x, 0, w, up + Math.ceil(m.actualBoundingBoxDescent) + 2], at: [left, up] }
      x += w
      return cell
    })
    canvas.width = x
    canvas.height = Math.max(...cells.map(({ box }) => box[3]))
    Object.assign(context, { font, letterSpacing: spacing })
    for (const { word, box, at } of cells) context.fillText(word, box[0] + at[0], at[1])
    return { formats, cells: cells.map(({ box, at }) => ({ box, at })), letters: canvas.toDataURL('image/png').split(',')[1] }
  })

/** Middle and height of the front of the phone, as `Place` in `layout.ts` measures them. */
function phoneIn(shot, ratio) {
  const [device] = shot.devices
  const [, height, depth] = core.deviceInfo(device.model).size.map((v) => v / 200)
  const see = core.projector(shot.camera, core.shotFraming(shot, ratio))
  const [top, foot] = [height, -height].map((y) => see(core.deviceToWorld(device, [0, y, depth])))
  return [(top.x + foot.x + 2) / 4, (2 - top.y - foot.y) / 4, (top.y - foot.y) / 2 / Math.sqrt(ratio)].map(neat)
}

/** The camera on its way from one format to another. The distance it keeps depends on the shorter side of the frame. */
function halfway(a, b, ratio) {
  const k = Math.log(ratio / a.ratio) / Math.log(b.ratio / a.ratio)
  const near = (f) => f.shot.camera.zoom * Math.min(1, f.ratio)
  const pans = ['panX', 'panY', 'panZ'].map((key) => [key, mix(a.shot.camera[key], b.shot.camera[key], k)])
  const zoom = near(a) ** (1 - k) * near(b) ** k / Math.min(1, ratio)
  return { ...a.shot, camera: { ...a.shot.camera, ...Object.fromEntries(pans), zoom } }
}

/**
 * Every format, and as many shapes between two of them as it takes to never see one turn into the next. Where the words
 * change sides there is nothing between: the page moves the phone over, and goes on with the wall and the board.
 */
function along(formats) {
  return formats.flatMap((a, i) => {
    const b = formats[i + 1]
    const steps = b?.side === a.side ? Math.ceil(Math.log(a.ratio / b.ratio) / STEP) : 1
    const ratios = Array.from({ length: steps - 1 }, (_, n) => a.ratio * (b.ratio / a.ratio) ** ((n + 1) / steps))
    const between = ratios.map((ratio) => ({ ratio, side: a.side, shot: halfway(a, b, ratio) }))
    return [{ ratio: a.ratio, side: a.side, shot: a.shot }, ...between]
  })
}

/** The picture as a project in one of the formats: as it was written down, with all that moved for this one. */
function projectIn(size, shot) {
  const moved = Object.entries(shot).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(plain[key]))
  return { ...PARCEL, canvas: size, shots: [{ ...PARCEL.shots[0], ...Object.fromEntries(moved) }] }
}

/** Without the words, which the page sets itself. */
const bare = (shot) => ({ ...shot, layers: [], compositions: [], fitted: false })
/** What the words stand behind: the phone and the board, cut out. */
const cut = (shot) => ({
  ...bare(shot),
  background: { type: 'transparent' },
  lighting: { ...shot.lighting, shadow: { enabled: false } },
})

const { page, close } = await open()
try {
  await mkdir(out, { recursive: true })
  const sizes = FORMATS.map(({ width, height }) => ({ width, height }))
  const laid = await page.evaluate(layOut, [project, sizes, EM])

  const lines = []
  const formats = laid.formats.map(({ shot, x, y, em, words }, i) => {
    const ratio = sizes[i].width / sizes[i].height
    const broken = JSON.stringify(words.map((w) => w.map(neat)))
    if (!lines.includes(broken)) lines.push(broken)
    const phone = phoneIn(shot, ratio)
    return { shot, ratio, phone, words: [x, y, em / Math.sqrt(ratio)].map(neat), lines: lines.indexOf(broken), side: 0 }
  })
  // Whether the phone stands beside the words or below them.
  for (const f of formats) f.side = f.phone[0] > 0.68 ? 0 : 1

  const frames = along(formats).map((f, i) => ({ ...f, file: `${String(i).padStart(2, '0')}.webp` }))
  const [layer] = project.shots[0].layers
  const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const wall = channels(project.shots[0].background.color)
  const picture = {
    formats: formats.map(({ shot, ratio, ...f }) => ({ ratio: neat(ratio), ...f })),
    lines: lines.map((l) => JSON.parse(l)),
    letters: { em: EM, cells: laid.cells },
    ink: `rgb(${channels(layer.color).map((v, i) => Math.round((v / wall[i]) * 255)).join(' ')})`,
    frames: frames.map(({ ratio, side, shot }) => ({ ratio: neat(ratio), phone: phoneIn(shot, ratio), side })),
  }
  await writeFile(join(out, 'picture.json'), `${JSON.stringify(picture)}\n`)
  const projects = formats.map(({ shot }, i) => [FORMATS[i].id, projectIn(sizes[i], shot)])
  await writeFile(join(out, 'projects.json'), `${JSON.stringify(Object.fromEntries(projects))}\n`)

  const record = join(out, 'made.json')
  const made = values.force ? {} : JSON.parse(await readFile(record, 'utf8').catch(() => '{}'))
  const wanted = (...names) => !positionals.length || names.some((name) => positionals.includes(name))
  /** Pictures of another layout, which nobody has asked for this time. */
  const old = []

  /** Renders one picture and saves it in the sizes it is needed in, unless that has been done before. */
  async function render(kind, name, shot, ratio, area, { samples, scale = 1 }, files, encode) {
    const [w, h] = [Math.sqrt(area * ratio), Math.sqrt(area / ratio)]
    const size = { width: even(w * scale), height: even(h * scale) }
    const scene = { ...project, canvas: { ...project.canvas, ...size }, shots: [shot] }
    const print = createHash('sha256').update(JSON.stringify([scene, samples, files, encode])).digest('hex').slice(0, 16)
    if (made[name] === print && files.every(([file]) => existsSync(join(out, file)))) return
    if (!wanted(kind, name)) return void old.push(name)
    const { ms, png } = await page.evaluate((job) => window.renderJob(job), { project: scene, ...size, samples, time: 0 })
    const source = join(temp, 'picture.png')
    await writeFile(source, Buffer.from(png, 'base64'))
    const weights = []
    for (const [file, k] of files) {
      const scaled = `scale=${even(w * k)}:${even(h * k)}:flags=lanczos`
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source, '-vf', scaled, '-c:v', 'libwebp', ...encode, join(out, file)])
      weights.push(`${file} ${Math.round((await stat(join(out, file))).size / 1000)} kB`)
    }
    made[name] = print
    await writeFile(record, JSON.stringify(made))
    console.log(`${size.width} × ${size.height}  ${(ms / 1000).toFixed(1)} s  ${weights.join(', ')}`)
  }
  const photo = (quality) => ['-quality', String(quality), '-compression_level', '6']

  if (wanted('letters')) {
    await writeFile(join(temp, 'letters.png'), Buffer.from(laid.letters, 'base64'))
    const target = join(out, 'letters.webp')
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(temp, 'letters.png'), '-c:v', 'libwebp', '-lossless', '1', target])
  }
  for (const [i, { shot, ratio }] of formats.entries()) {
    const { id } = FORMATS[i]
    const { widths, ...rest } = setting.stills
    const largest = widths.at(-1)
    const area = largest ** 2 / Math.max(ratio, 1 / ratio)
    const files = widths.map((long) => [`${id}-${even(long * Math.min(1, ratio))}.webp`, long / largest])
    await render('stills', id, { ...shot, compositions: [] }, ratio, area, rest, files, photo(82))
    await render('masks', `front-${i}`, cut(shot), ratio, MASK ** 2, { samples: 8 }, [[`front-${i}.webp`, 1]], ['-lossless', '0', '-quality', '1'])
  }
  for (const { shot, ratio, file } of frames) {
    const { side, ...rest } = setting.frames
    await render('frames', file, bare(shot), ratio, side ** 2, rest, [[file, 1]], photo(78))
  }
  if (old.length) console.log(`To be rendered again: ${old.join(', ')}`)
} finally {
  await close()
  await rm(temp, { recursive: true, force: true })
}
