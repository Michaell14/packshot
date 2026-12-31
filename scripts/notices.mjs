#!/usr/bin/env node
// Writes the licences of everything third-party that ships with the website and the editor.
//
//   node scripts/notices.mjs      writes apps/studio/public/THIRD-PARTY-NOTICES.txt
//
// Every build of the studio runs it first, so the file follows the packages that are installed. The MCP server bundles
// packages of its own and lists those with the same `noticesFor`.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const studio = join(root, 'apps/studio')
const read = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n').trim()
const manifest = (dir) => JSON.parse(read(join(dir, 'package.json')))

/** Licences that let a built copy travel with an MIT project, as long as their text comes along. */
const KNOWN = ['MIT', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'MPL-2.0', 'OFL-1.1']
const LICENCE_FILE = /^(licen[cs]e|copying|copyright|notice)/i
/** Packages of our own, and ones that hold only types and leave nothing in a build. */
const LEFT_OUT = /^(@packshot\/|@types\/|csstype$)/

/** Where Node finds `name` when `from` asks for it. */
function locate(name, from) {
  const dir = join(from, 'node_modules', name)
  if (existsSync(join(dir, 'package.json'))) return dir
  if (from === dirname(from)) throw new Error(`${name} is not installed. Run npm install.`)
  return locate(name, dirname(from))
}

/** Folders of all packages that `dir` needs to run, and of those that they need. */
function dependencies(dir, found = new Set()) {
  for (const name of Object.keys(manifest(dir).dependencies ?? {})) {
    const at = locate(name, dir)
    if (found.has(at)) continue
    found.add(at)
    dependencies(at, found)
  }
  return found
}

/** Address of the source code. Packages write it in half a dozen ways. */
const sourceOf = ({ repository }) =>
  (repository?.url ?? repository ?? '')
    .replace(/^git\+|\.git$/g, '')
    .replace(/^(ssh:\/\/|git:\/\/)?(git@)?github\.com[:/]/, 'https://github.com/')
    .replace(/^[\w-]+\/[\w.-]+$/, 'https://github.com/$&')

/** The licences of the packages in `dirs`, each text once below the names of all packages that use it. */
export function noticesFor(dirs) {
  const names = new Map()
  for (const dir of dirs) {
    const about = manifest(dir)
    const { name, version, license } = about
    if (LEFT_OUT.test(name)) continue
    if (!KNOWN.includes(license))
      throw new Error(`${name} has the licence ${license}. See whether it may ship, then add it to scripts/notices.mjs.`)
    const files = readdirSync(dir).filter((file) => LICENCE_FILE.test(file))
    if (!files.length) throw new Error(`${name} comes without the text of its licence.`)
    const text = files.map((file) => read(join(dir, file))).join('\n\n')
    names.set(text, [...(names.get(text) ?? []), `${name} ${version} (${license}) ${sourceOf(about)}`.trim()])
  }
  return [...names]
    .map(([text, list]) => `${list.sort().join('\n')}\n\n${text}`)
    .sort((a, b) => (a < b ? -1 : 1))
}

/** Fonts kept in this repository have their licence next to them. */
const ownFonts = () =>
  readdirSync(join(studio, 'src'), { recursive: true })
    .filter((path) => path.endsWith('OFL.txt'))
    .sort()
    .map((path) => read(join(studio, 'src', path)))

const PACKAGES = `Packages

The packages below are built into Packshot as they were published, without changes. The source code of each is at the
address next to its name.`

/** The mark in front tells browsers that names with accents are UTF-8, which many servers do not say of a text file. */
export const joined = (parts) => `\uFEFF${parts.join(`\n\n${'-'.repeat(100)}\n\n`)}\n`

export const studioNotices = () =>
  joined([
    `Packshot\n\n${read(join(root, 'LICENSE'))}`,
    read(join(root, 'docs/CREDITS.md')).replace(/^# /, ''),
    ...ownFonts(),
    PACKAGES,
    ...noticesFor(dependencies(studio)),
  ])

if (process.argv[1] === import.meta.filename)
  writeFileSync(join(studio, 'public/THIRD-PARTY-NOTICES.txt'), studioNotices())
