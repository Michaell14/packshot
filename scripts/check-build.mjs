#!/usr/bin/env node
// Makes sure that every file the pages and styles of a build name is there, so no page goes out with a hole in it.
//
//   node scripts/check-build.mjs [folder]      default apps/studio/dist
//
// Vite turns the address of a file it finds into a relative one. An address that still starts with a slash has no file,
// and would point outside the project on GitHub Pages.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const dist = resolve(process.argv[2] ?? join(import.meta.dirname, '../apps/studio/dist'))
/** Shown for any address, so its links have to start with a slash. pages.yml puts the folder in front of them. */
const ANYWHERE = '404.html'

/** Everything a page or a style sheet names, as written. */
function* named(path, text) {
  if (path.endsWith('.css')) for (const [, address] of text.matchAll(/url\(["']?([^"')]+)/g)) yield address
  else {
    for (const [, address] of text.matchAll(/\s(?:src|poster)="([^"]*)"/g)) yield address
    for (const [, address] of text.matchAll(/\s(?:href|data-[\w-]+)="([^"]*\.[a-z]\w+|\.[^"]*)"/g)) yield address
    for (const [, set] of text.matchAll(/srcset="([^"]+)"/g)) for (const one of set.split(',')) yield one.trim().split(/\s/)[0]
  }
}

const missing = []
const pages = readdirSync(dist, { recursive: true }).map((path) => path.replaceAll('\\', '/'))
for (const path of pages.filter((path) => /\.(html|css)$/.test(path) && path !== ANYWHERE)) {
  for (const address of new Set(named(path, readFileSync(join(dist, path), 'utf8')))) {
    if (/^([a-z]+:|#)/i.test(address)) continue
    const [file] = address.split(/[?#]/)
    // Some data attributes hold an address from the top of the build.
    const places = [new URL(file, `file:///${path}`), new URL(file, 'file:///')].map(({ pathname }) => decodeURI(pathname))
    if (file.startsWith('/') || !places.some((place) => existsSync(join(dist, place)))) missing.push(`${path} names ${address}`)
  }
}
if (missing.length) {
  console.error(`These files are missing from the build:\n  ${missing.join('\n  ')}`)
  process.exit(1)
}
console.log('All files that the pages name are there.')
