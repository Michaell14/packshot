#!/usr/bin/env node
// Renders the pictures of the devices in their picker with the real engine, one for each finish.
//
//   node apps/studio/src/editor/subject/devices/render.mjs                    every finish without a picture
//   node apps/studio/src/editor/subject/devices/render.mjs iphone-17-pro      redo one device
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'

const { chromium } = createRequire(import.meta.url)('playwright')
const here = import.meta.dirname
const root = resolve(here, '../../../../../..')
const only = process.argv.slice(2)

// Twice the size they are shown at.
const SIZE = { w: 320, h: 214 }
/** Over so many pixels a shadow is gone before the picture ends, or its edge would draw a box on the panel. */
const FADE = 44

const { outputFiles } = await build({
  entryPoints: [join(root, 'packages/core/src/index.ts')],
  bundle: true,
  format: 'esm',
  write: false,
})
const core = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`)

/** A screen that is on but says nothing. It stands out from a dark and from a light panel. */
const wall = ({ width, height }) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <linearGradient id="g" x2="1" y2="1"><stop stop-color="#d2d2d6"/><stop offset=".55" stop-color="#96969c"/><stop offset="1" stop-color="#505056"/></linearGradient>
    <rect width="100%" height="100%" fill="url(#g)"/></svg>`
  return { id: 'wall', kind: 'image', src: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, width, height }
}

/** The radius that fills the picture. One for a whole family, so a larger model looks larger. */
const FULL = { phone: 0.91, foldable: 0.9, tablet: 1.58, laptop: 1.95, watch: 0.42, display: 3.65, flat: 1.5 }
/** A television among sheets of glass is on a scale of its own. */
const TV = 7.4

function scene(info, finish) {
  const { id: model, family, radius, screen, size } = info
  const device = { model, finish, screen: { assetId: 'wall', brightness: 0.9 } }
  const zoom = radius / (model === 'tv' ? TV : FULL[family])
  const shot = {
    background: { type: 'transparent' },
    lighting: { rig: 'softbox', shadow: { opacity: 0.3 } },
    focus: { enabled: false },
  }
  if (family === 'phone') {
    // What tells one phone from another is on its back.
    const width = size[0] / 100
    shot.devices = [
      { ...device, position: [width * 0.46, 0, 0.35], rotation: [0, 14, 0] },
      { ...device, position: [-width * 0.52, 0, -0.35], rotation: [0, 164, 0] },
    ]
    shot.camera = { yaw: -14, pitch: 8, panX: -0.2, lens: 85, zoom }
  } else {
    shot.devices = [{ ...device, ...(family === 'foldable' && { pose: { unfold: 0.7 } }) }]
    shot.camera = { yaw: -28, pitch: family === 'laptop' || family === 'watch' ? 14 : 10, lens: 85, zoom }
  }
  return { shots: [shot], assets: [wall(screen)] }
}

const jobs = core.DEVICES.flatMap((info) =>
  info.finishes
    .map(({ id }) => ({ out: join(here, `${info.id}.${id}.webp`), project: scene(info, id) }))
    .filter(({ out }) => (only.length ? only.includes(info.id) : !existsSync(out))),
)

const dir = await mkdtemp(join(tmpdir(), 'devices-'))
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  // A few at a time, so that what is done stays when somebody stops it.
  for (let i = 0; i < jobs.length; i += 12) {
    const some = jobs.slice(i, i + 12).map((job, n) => ({ ...job, png: join(dir, `${n}.png`) }))
    const batch = join(dir, 'jobs.json')
    await writeFile(batch, JSON.stringify(some.map(({ png, project }) => ({ out: png, project, ...SIZE, samples: 24 }))))
    execFileSync('node', [join(root, 'scripts/shot.mjs'), batch], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] })
    for (const { png, out } of some) {
      const webp = await page.evaluate(
        async ([src, fade]) => {
          const image = new Image()
          image.src = `data:image/png;base64,${src}`
          await image.decode()
          const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
          const g = canvas.getContext('2d')
          g.drawImage(image, 0, 0)
          const { width, height } = canvas
          const pixels = g.getImageData(0, 0, width, height)
          const near = (at, size) => {
            const t = Math.min(1, Math.min(at, size - 1 - at) / fade)
            return t * t * (3 - 2 * t)
          }
          for (let i = 0; i < width * height; i++) {
            const alpha = pixels.data[i * 4 + 3]
            const kept = near(i % width, width) * near(Math.floor(i / width), height)
            // The device is solid and stays, however close it comes.
            const solid = Math.min(1, Math.max(0, (alpha - 228) / 24))
            pixels.data[i * 4 + 3] = alpha * (kept + (1 - kept) * solid)
          }
          g.putImageData(pixels, 0, 0)
          return canvas.toDataURL('image/webp', 0.84).split(',')[1]
        },
        [await readFile(png, 'base64'), FADE],
      )
      await writeFile(out, Buffer.from(webp, 'base64'))
      console.log(out)
    }
  }
} finally {
  await browser.close()
  await rm(dir, { recursive: true })
}
