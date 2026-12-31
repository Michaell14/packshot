#!/usr/bin/env node
// Renders the small pictures in the preset pickers with the real engine.
//
//   node apps/studio/src/editor/studio/thumbs/render.mjs              every preset without a picture
//   node apps/studio/src/editor/studio/thumbs/render.mjs rigs sets    redo these kinds
//   node apps/studio/src/editor/studio/thumbs/render.mjs rigs/neon    redo one
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'

const { chromium } = createRequire(import.meta.url)('playwright')
const here = import.meta.dirname
const root = resolve(here, '../../../../../..')
const only = process.argv.slice(2)

// Twice the size they are shown at.
const SIZE = { w: 216, h: 144 }

const { outputFiles } = await build({
  entryPoints: [join(root, 'packages/core/src/index.ts')],
  bundle: true,
  format: 'esm',
  write: false,
})
const core = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`)

const phone = { model: 'iphone-17-pro', finish: 'deep-blue', screen: { background: '#0b0c0f' } }

/** One scene per kind, the same for every preset, so the only difference to see is the preset. */
const SCENES = {
  rigs: [
    core.RIG_PRESETS,
    (id) => ({
      // Black glass mirrors the shape of the lamps. Bare metal and frosted glass show their colour and direction.
      devices: [
        { ...phone, position: [-0.42, 0, 0.25], rotation: [0, 12, 0] },
        { ...phone, finish: 'silver', grounded: true, position: [0.5, 0, 0.05], rotation: [0, 170, 0] },
      ],
      camera: { yaw: -24, pitch: 12, zoom: 1.42, panX: 0.4, panY: 0.16, lens: 70 },
      background: { color: '#97989a' },
      lighting: { rig: id, sheen: 1.5 },
    }),
  ],
  sets: [
    core.SET_PRESETS,
    (id, { defaults }) => ({
      devices: [phone],
      camera: { yaw: -24, pitch: 14, zoom: 0.62, panY: -0.15, lens: 50 },
      background: { color: '#d9d9d7' },
      set: { ...defaults, id },
    }),
  ],
  surfaces: [
    core.SURFACE_PRESETS,
    (surface) => ({
      devices: [{ ...phone, visible: false }],
      // Close to an edge and with light from the side, or plaster, linen and paint all look the same.
      camera: { yaw: -32, pitch: 30, zoom: 1.5, panY: -0.78, lens: 50 },
      background: { color: '#d9d9d7' },
      lighting: { key: { azimuth: -70, elevation: 30 } },
      set: { id: 'plinth-square', surface },
    }),
  ],
  animated: [
    core.ANIMATED_PRESETS,
    (id, { colors }) => ({
      devices: [{ ...phone, visible: false }],
      background: { type: 'animated', animated: { preset: id, colors } },
    }),
  ],
}

const jobs = Object.entries(SCENES).flatMap(([kind, [presets, scene]]) =>
  presets
    .map((preset) => ({ name: `${kind}/${preset.id}`, project: { shots: [scene(preset.id, preset)] } }))
    .filter(({ name }) => (only.length ? only.includes(kind) || only.includes(name) : !existsSync(join(here, `${name}.webp`)))),
)

const dir = await mkdtemp(join(tmpdir(), 'thumbs-'))
const browser = await chromium.launch()
try {
  const batch = join(dir, 'jobs.json')
  await writeFile(
    batch,
    JSON.stringify(jobs.map(({ name, project }) => ({ out: join(dir, `${name}.png`), project, ...SIZE, samples: 24, t: 2 }))),
  )
  if (jobs.length) execFileSync('node', [join(root, 'scripts/shot.mjs'), batch], { cwd: root, stdio: 'inherit' })
  const page = await browser.newPage()
  for (const { name } of jobs) {
    const png = await readFile(join(dir, `${name}.png`), 'base64')
    const webp = await page.evaluate(async (src) => {
      const image = new Image()
      image.src = `data:image/png;base64,${src}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      canvas.getContext('2d').drawImage(image, 0, 0)
      return canvas.toDataURL('image/webp', 0.84).split(',')[1]
    }, png)
    const out = join(here, `${name}.webp`)
    await mkdir(dirname(out), { recursive: true })
    await writeFile(out, Buffer.from(webp, 'base64'))
  }
} finally {
  await browser.close()
  await rm(dir, { recursive: true })
}
