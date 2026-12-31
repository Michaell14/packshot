#!/usr/bin/env node
// Writes the service worker that lets the editor open without a connection, with a list of everything it needs.
//
//   node scripts/offline.mjs [folder]      default apps/studio/dist
//
// The list holds the fingerprint of every file, so this runs after everything that changes one.
// How it works, and what it must never do, is in apps/studio/offline/worker.js.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const studio = resolve(import.meta.dirname, '../apps/studio')
const dist = resolve(process.argv[2] ?? join(studio, 'dist'))
/** An address that ends with a slash means the page in that folder. Some hosts redirect to it from index.html. */
const read = (path) => readFileSync(join(dist, path.endsWith('/') ? `${path}index.html` : path))

const PAGE = 'editor/'
/** What the page names without a fingerprint in the name: textures, and the sample a first visit opens with. */
const PLAIN = [...readdirSync(join(dist, 'textures')).map((name) => `textures/${name}`), 'samples/tide-chart.webp']

/** Files in `assets` that a page needs, those that they need, and so on. The website has files there too. */
function follow(page) {
  const assets = readdirSync(join(dist, 'assets'))
  const found = new Set()
  const look = (text) => {
    for (const name of assets) {
      if (found.has(name) || !text.includes(name)) continue
      found.add(name)
      if (/\.(js|css)$/.test(name)) look(read(`assets/${name}`).toString())
    }
  }
  look(read(page).toString())
  return [...found].map((name) => `assets/${name}`)
}

const files = [...follow(PAGE), ...PLAIN, PAGE].sort()
const list = Object.fromEntries(files.map((path) => [path, createHash('sha256').update(read(path)).digest('base64')]))
const worker = readFileSync(join(studio, 'offline/worker.js'), 'utf8')
const EMPTY = 'const FILES = {}\n'
if (!worker.includes(EMPTY) || !worker.includes(`const PAGE = '${PAGE}'`)) throw new Error('worker.js has no place for the list.')
writeFileSync(join(dist, 'sw.js'), worker.replace(EMPTY, () => `const FILES = ${JSON.stringify(list)}\n`))

const size = files.reduce((sum, path) => sum + read(path).length, 0)
console.log(`The editor works offline with ${files.length} files, ${(size / 1e6).toFixed(1)} MB before compression.`)
