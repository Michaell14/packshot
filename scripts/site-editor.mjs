#!/usr/bin/env node
// Takes the pictures of the editor that the website shows, from a production build of the real thing.
//
//   node scripts/site-editor.mjs                              builds, then writes public/site/editor
//   node scripts/site-editor.mjs --only wide --out /tmp/x     one shape, somewhere else
//   node scripts/site-editor.mjs --paper sage                 only on one of the papers of src/site/shots/papers.ts
//
// The scene in it is the opening of the website, src/site/shots/reveal.ts, with the playhead at the end, once on every
// paper. The picture in the viewport is the finished last frame of it, so run `node scripts/site.mjs` before.
// Next to the pictures it writes `editor.json`: where the viewport, the clock, the timeline and the file on the phone sit
// in each of them, in fractions of the picture. The page lays its own live picture and playhead over exactly those places,
// and the screenshot of a visitor who has given one.
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { deflateSync } from 'node:zlib'
import { build as bundle } from 'esbuild'
import { chromium } from 'playwright'
import { preview, build } from 'vite'

const root = resolve(import.meta.dirname, '..')
const studio = join(root, 'apps/studio')
const { values } = parseArgs({
  options: {
    out: { type: 'string', default: join(studio, 'public/site/editor') },
    only: { type: 'string' },
    paper: { type: 'string' },
  },
})

const VIEWS = {
  wide: { viewport: { width: 1440, height: 760 }, deviceScaleFactor: 2 },
  tall: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
}
/** The finished picture on a paper. The first paper has no name of its own. */
const last = (shape, paper) => `${[shape, 'last', ...paper].join('-')}-${{ wide: 2880, tall: 1290 }[shape]}.webp`

/** The same address the editor writes when it shares a project. */
const link = (project) => `#project=${deflateSync(JSON.stringify(project), { level: 9 }).subarray(2, -4).toString('base64url')}`

/**
 * The page draws its own playhead and clock, so the picture must not show them twice.
 * The others are readings of one moment, which would be wrong as soon as the visitor moves the playhead.
 * And nobody can drop a file on a picture of the editor.
 */
const LIVE = `
  [class*='_playheadLayer_'],
  [class*='_clock_'] [class*='_face_'],
  [class*='_preparing_'],
  [class*='_scrubber_'] b,
  [class*='_labels_'] [class*='_value_'] { visibility: hidden !important }
  [class*='_readout_'], [class*='_invite_'] { display: none !important }
`

async function shoot(browser, url, name, project, paper) {
  const { viewport } = VIEWS[name]
  const page = await browser.newPage(VIEWS[name])
  // On a busy machine without a graphics card the first picture alone can take a minute.
  page.setDefaultTimeout(180_000)
  // The interface in full sharpness, the engine as light as it goes. Its picture is replaced below.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'devicePixelRatio', { get: () => 1 })
    // As low as the timeline gets by itself. The picture is what the page is about.
    localStorage.setItem('packshot:timeline-height', '220')
  })
  await page.goto(`${url}editor/${link(project)}`)
  const picture = page.locator('[data-picture]')
  await picture.waitFor()
  await page.getByRole('slider', { name: 'Playhead' }).press('End')
  if (name === 'wide') {
    // Camera values change with time. Light and set do not, so they stay true while the visitor moves the playhead.
    await page.getByRole('complementary', { name: 'Studio' }).evaluate((panel) => {
      const light = [...panel.querySelectorAll('section, h2, h3')].find((el) => el.textContent.startsWith('Light'))
      light?.scrollIntoView({ block: 'start' })
    })
  }
  await page.evaluate(() => document.activeElement?.blur())
  await page.mouse.move(0, 0)
  await page.addStyleTag({ content: LIVE })
  // What the engine would get to after a few minutes without a graphics card.
  const finished = await readFile(join(studio, 'public/site/pull', last(name, paper)), 'base64')
  await picture.evaluate(async (canvas, src) => {
    const { left, top, width, height } = canvas.getBoundingClientRect()
    const image = Object.assign(new Image(), { src })
    Object.assign(image.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })
    await image.decode()
    canvas.after(image)
  }, `data:image/webp;base64,${finished}`)

  const place = async (locator) => {
    const { x, y, width, height } = await locator.first().boundingBox()
    return [x / viewport.width, y / viewport.height, width / viewport.width, height / viewport.height].map((v) => Number(v.toFixed(5)))
  }
  const places = {
    width: viewport.width,
    height: viewport.height,
    picture: await place(picture),
    clock: await place(page.locator("[class*='_clock_'] [class*='_face_']")),
    // The bar of the shot runs from the first moment to the last.
    shot: await place(page.locator("[class*='_shot_']")),
    // The playhead runs over all of the lanes, from the ruler down.
    lanes: await place(page.locator("[class*='_playheadLayer_']")),
    play: await place(page.getByRole('button', { name: 'Play', exact: true })),
    // The small picture of the file on the phone, and the line with its name and size. A phone has no room for them.
    ...(name === 'wide' && {
      media: await place(page.locator("[class*='_shown_'] > [class*='_preview_']")),
      file: await place(page.locator("[class*='_about_'] > [class*='_file_']")),
    }),
  }
  const png = join(temp, `${name}.png`)
  await page.screenshot({ path: png })
  await page.close()
  await mkdir(resolve(values.out), { recursive: true })
  const target = join(resolve(values.out), `${[name, ...paper].join('-')}.webp`)
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-c:v', 'libwebp', '-quality', '82', target])
  console.log(target)
  return places
}

const temp = await mkdtemp(join(tmpdir(), 'packshot-editor-'))
let server
let browser
try {
  const configFile = join(studio, 'vite.config.ts')
  const outDir = join(temp, 'dist')
  await build({ root: studio, configFile, logLevel: 'error', build: { outDir, emptyOutDir: true } })
  server = await preview({ root: studio, configFile, logLevel: 'error', build: { outDir }, preview: { port: 0 } })
  browser = await chromium.launch()
  const load = async (name) => {
    const outfile = join(temp, `${name}.mjs`)
    await bundle({ entryPoints: [join(studio, 'src/site/shots', `${name}.ts`)], outfile, bundle: true, format: 'esm', logLevel: 'error' })
    return import(outfile)
  }
  const [{ REVEAL, hung }, { PAPERS }] = await Promise.all([load('reveal'), load('papers')])
  const file = join(resolve(values.out), 'editor.json')
  const places = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'))
  for (const name of values.only ? [values.only] : Object.keys(VIEWS)) {
    for (const [i, paper] of PAPERS.entries()) {
      if (values.paper && values.paper !== paper.id) continue
      const scene = i ? hung(REVEAL[name], paper) : REVEAL[name]
      const found = await shoot(browser, server.resolvedUrls.local[0], name, scene, i ? [paper.id] : [])
      if (!i) places[name] = found
    }
  }
  await writeFile(file, `${JSON.stringify(places, null, 2)}\n`)
} finally {
  await browser?.close()
  await server?.close()
  await rm(temp, { recursive: true, force: true })
}
