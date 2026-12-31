#!/usr/bin/env node
// Writes a content security policy into the pages of a finished build.
//
//   node scripts/policy.mjs [folder]      default apps/studio/dist
//
// It is a tag in each page and not a header, so it holds on any host. Scripts run only from the site itself. Scripts
// written into a page count as well, by their fingerprint. That is why this comes last in a build.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const dist = resolve(process.argv[2] ?? join(import.meta.dirname, '../apps/studio/dist'))

const policy = (scripts) =>
  Object.entries({
    'default-src': "'self'",
    'script-src': ["'self'", ...scripts].join(' '),
    // mediabunny starts its workers from memory.
    'worker-src': "'self' blob:",
    // React writes sizes and positions into style attributes.
    'style-src': "'self' 'unsafe-inline'",
    'img-src': "'self' blob: data:",
    'media-src': "'self' blob: data:",
    'font-src': "'self' blob: data:",
    // The MCP server on this computer, and pictures from an address that somebody enters.
    'connect-src': "'self' blob: data: ws://127.0.0.1:* https: http:",
    'object-src': "'none'",
    'base-uri': "'none'",
    'form-action': "'none'",
  })
    .map(([name, value]) => `${name} ${value}`)
    .join('; ')

/** Scripts written into the page itself. Blocks of data have a type of their own and never run. */
const INLINE = /<script(?: type="module")?>([\s\S]*?)<\/script>/g
const fingerprint = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`

const START = '<meta charset="utf-8" />'

for (const file of readdirSync(dist, { recursive: true }).filter((path) => path.endsWith('.html'))) {
  const path = join(dist, file)
  const html = readFileSync(path, 'utf8')
  if (html.includes('Content-Security-Policy')) continue
  if (!html.includes(START)) throw new Error(`${file} does not start with ${START}, so it has no place for the policy.`)
  const scripts = [...html.matchAll(INLINE)].map(([, text]) => fingerprint(text))
  const tag = `<meta http-equiv="Content-Security-Policy" content="${policy(scripts)}" />`
  writeFileSync(path, html.replace(START, `${START}\n    ${tag}`))
}
