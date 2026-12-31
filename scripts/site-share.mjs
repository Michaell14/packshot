#!/usr/bin/env node
// Takes the picture that stands next to a link to the website: its first screen without the things one can press. Next
// to it goes the icon for the home screen of a phone.
//
//   node scripts/site-share.mjs                  builds, then writes apps/studio/public/site/share.jpg and icon-180.png
//   node scripts/site-share.mjs --out /tmp/x.jpg
//
// Run `node scripts/site.mjs wide-first` before.
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

const root = resolve(import.meta.dirname, '../apps/studio')
const { values } = parseArgs({ options: { out: { type: 'string', default: join(root, 'public/site/share.jpg') } } })

const temp = await mkdtemp(join(tmpdir(), 'packshot-share-'))
const configFile = join(root, 'vite.config.ts')
const outDir = join(temp, 'dist')
let server
let browser
try {
  await build({ root, configFile, logLevel: 'error', build: { outDir, emptyOutDir: true } })
  server = await preview({ root, configFile, logLevel: 'error', build: { outDir }, preview: { port: 0 } })
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' })
  await page.goto(server.resolvedUrls.local[0], { waitUntil: 'networkidle' })
  // Nothing in the picture answers to a click.
  await page.addStyleTag({ content: '.bar nav, .bar .button, .scene-picture .act { display: none !important }' })
  await page.screenshot({ path: resolve(values.out), type: 'jpeg', quality: 90 })
  // A phone rounds the corners itself.
  const mark = (await readFile(join(root, 'public/site/mark.svg'), 'utf8')).replace(' rx="7"', '')
  await page.setViewportSize({ width: 180, height: 180 })
  await page.setContent(`<style>body { margin: 0 }</style>${mark}`)
  await page.screenshot({ path: join(dirname(resolve(values.out)), 'icon-180.png') })
} finally {
  await browser?.close()
  await server?.close()
  await rm(temp, { recursive: true, force: true })
}
