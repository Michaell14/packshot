#!/usr/bin/env node
// Renders project JSON to PNG through the real engine in headless Chromium.
//
//   npm run shot -- project.json out.png --w 1200 --h 800 --samples 16 --t 1.5
//   npm run shot -- --device iphone-17-pro out.png --yaw 30 --pitch 10 --zoom 1.2
//   npm run shot -- batch.json            [{ "out": "a.png", "project": {...}, "w": 900, ... }]
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { createServer } from 'vite'

const { chromium } = createRequire(import.meta.url)('playwright')
const args = process.argv.slice(2)
const flags = {}
const files = []
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[i + 1]?.startsWith('--') ? true : args[++i]
  else files.push(args[i])
}
const n = (k, d) => (flags[k] === undefined ? d : Number(flags[k]))

const jobs = []
if (flags.device) {
  jobs.push({
    out: files[0] ?? 'shot.png',
    project: {
      shots: [
        {
          devices: [
            {
              model: flags.device,
              finish: flags.finish ?? '',
              look: flags.look ?? 'real',
              orientation: flags.landscape ? 'landscape' : 'portrait',
              pose: { lid: n('lid', 108), unfold: n('unfold', 1), strap: n('strap', 1), tilt: n('tilt', 0) },
              screen: { assetId: flags.media ? 'media' : null, background: flags.fill ?? '#15161a' },
            },
          ],
          camera: { yaw: n('yaw', 0), pitch: n('pitch', 0), roll: n('roll', 0), zoom: n('zoom', 1), panX: n('panX', 0), panY: n('panY', 0), lens: n('lens', 70) },
          focus: { enabled: !!flags.blur, strength: n('blur', 0) },
          background: { color: flags.bg ?? '#e9e9e8' },
          lighting: { rig: flags.rig ?? 'softbox', rotation: n('light', 0) },
          set: { id: flags.set ?? 'none' },
        },
      ],
      assets: flags.media ? [{ id: 'media', kind: 'image', src: flags.media }] : [],
    },
  })
} else {
  const json = JSON.parse(await readFile(files[0], 'utf8'))
  if (Array.isArray(json)) jobs.push(...json)
  else jobs.push({ out: files[1] ?? 'shot.png', project: json })
}

const root = resolve(import.meta.dirname, '../apps/studio')
const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  logLevel: 'error',
  cacheDir: resolve(root, `node_modules/.vite-shot-${process.pid % 4}`),
  server: { port: 5300 + (process.pid % 600), strictPort: false, hmr: false, watch: null, fs: { strict: false } },
})
await server.listen()
const { port } = server.httpServer.address()
const browser = await chromium.launch()
let failed = false
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => { failed = true; console.error('page error:', e.message) })
  page.on('console', (m) => {
    if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|swiftshader/i.test(m.text()))) console.error(`[${m.type()}]`, m.text().slice(0, 1500))
  })
  await page.goto(`http://127.0.0.1:${port}/harness.html`)
  await page.waitForFunction(() => 'renderJob' in window, null, { timeout: 60000 })
  for (const job of jobs) {
    const { ms, png } = await page.evaluate((j) => window.renderJob(j), {
      project: job.project,
      width: job.w ?? n('w', 1200),
      height: job.h ?? n('h', 800),
      samples: job.samples ?? n('samples', 16),
      time: job.t ?? n('t', 0),
      shot: job.shot ?? (flags.shot === undefined ? undefined : n('shot', 0)),
      shutter: job.shutter ?? n('shutter', 0),
    })
    const out = resolve(job.out)
    await mkdir(dirname(out), { recursive: true })
    await writeFile(out, Buffer.from(png, 'base64'))
    console.log(`${job.out}  ${Math.round(ms)} ms`)
  }
} finally {
  await browser.close()
  await server.close()
}
process.exit(failed ? 1 : 0)
