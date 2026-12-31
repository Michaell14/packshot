#!/usr/bin/env node
// Turns a project from the editor into the source of a template: only what is not at its default.
//
//   node scripts/to-template.mjs ~/Downloads/launch.packshot
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { build } from 'esbuild'
import { strFromU8, unzipSync } from 'fflate'

const [file] = parseArgs({ allowPositionals: true }).positionals
if (!file) throw new Error('Say which file: node scripts/to-template.mjs launch.packshot')

/** The core package is TypeScript with bundler-style imports, so it is bundled before Node can load it. */
const { outputFiles } = await build({
  entryPoints: [join(resolve(import.meta.dirname, '..'), 'packages/core/src/schema.ts')],
  bundle: true,
  format: 'esm',
  write: false,
  logLevel: 'error',
})
const { Project } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

const bytes = await readFile(file)
const zipped = bytes.toString('latin1', 0, 2) === 'PK'
const text = zipped ? strFromU8(unzipSync(bytes, { filter: (f) => f.name === 'project.json' })['project.json']) : bytes.toString()
/** Dragging leaves long numbers behind. Nobody sees a thousandth. */
const short = (_, value) => (typeof value === 'number' ? Math.round(value * 1e3) / 1e3 : value)
const { version, id, name, ...project } = JSON.parse(text, short)
// Places for other shapes of frame are found again when somebody switches to them.
for (const shot of project.shots) for (const key of ['compositions', 'fitted', 'turned']) delete shot[key]

const whole = Project.parse(project)
const same = () => {
  const { success, data } = Project.safeParse(project)
  return success && isDeepStrictEqual(data, whole)
}

/** Takes out everything the schema puts back by itself, except which device it is: that says what the picture is of. */
function trim(node) {
  for (const [key, value] of Object.entries(node)) {
    if (!Array.isArray(node) && key !== 'model') {
      delete node[key]
      if (same()) continue
      node[key] = value
    }
    if (value && typeof value === 'object') trim(value)
  }
}
trim(project)

const quote = (s) => `'${s.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n')}'`
const label = (key) => `${/^[a-z_$][\w$]*$/i.test(key) ? key : quote(key)}: `

function line(value) {
  if (typeof value === 'string') return quote(value)
  if (Array.isArray(value)) return `[${value.map(line).join(', ')}]`
  if (!value || typeof value !== 'object') return String(value)
  return `{ ${Object.entries(value).map(([key, v]) => label(key) + line(v)).join(', ')} }`
}

/** The way the files in `packages/core/src/templates` are written: on one line where it fits. */
function print(value, indent = '', before = '') {
  const flat = before + line(value)
  if (!value || typeof value !== 'object' || indent.length + flat.length < 119) return flat
  const inner = `${indent}  `
  const rows = Array.isArray(value)
    ? value.map((v) => print(v, inner))
    : Object.entries(value).map(([key, v]) => print(v, inner, label(key)))
  const [open, close] = Array.isArray(value) ? '[]' : '{}'
  return `${before}${open}\n${rows.map((row) => `${inner}${row},\n`).join('')}${indent}${close}`
}

console.log(print(project))
const own = (project.assets ?? []).filter((a) => !a.src).map((a) => a.name || a.id)
if (own.length) console.error(`\nNot part of Packshot, so choose a sample in its place: ${own.join(', ')}`)
