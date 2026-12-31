#!/usr/bin/env node
// Packs what a release consists of into the folder release: the studio and the browser extension as zip files, and the
// MCP server as npm would publish it. Run it after `npm run build`. It publishes nothing.
//
//   npm run pack              for a look
//   npm run pack -- v0.2.0    also makes sure that the tag and every version number agree
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { strToU8, zipSync } from 'fflate'

const root = resolve(import.meta.dirname, '..')
const release = join(root, 'release')
const read = (path) => readFileSync(join(root, path))
const { version } = JSON.parse(read('package.json'))

const PARTS = ['apps/studio/package.json', 'packages/core/package.json', 'packages/mcp/package.json', 'apps/extension/manifest.json']
const others = PARTS.filter((path) => JSON.parse(read(path)).version !== version)
if (others.length) throw new Error(`package.json says ${version}. These files say something else: ${others.join(', ')}`)
const tag = process.argv[2]
if (tag && tag !== `v${version}`) throw new Error(`The tag is ${tag}, but package.json says ${version}.`)
if (!existsSync(join(root, 'apps/studio/dist/editor/index.html'))) throw new Error('Run npm run build first.')

const README = `Packshot ${version}

This folder is all of Packshot. It is a website without a backend.

On your own computer
  Open a terminal in this folder and type one of these:
    python3 -m http.server
    npx serve                 (npm downloads it the first time)
  Then open the address it shows. A double click on index.html is not enough, because browsers do not run an app from a file.

On the web
  Put the content of this folder on any host for static files, at the top of a domain or in a folder of it.
  The address has to start with https. Without it browsers do not write films. In a folder it ends in a slash.

With an AI tool
  Connect AI in the editor asks for a server. It is in packshot-mcp-${version}.tgz, which comes with this release.
  Install it, and then give your tool the command packshot-mcp in place of node and the path. For Claude Code:
    npm install -g ./packshot-mcp-${version}.tgz
    claude mcp add --scope user packshot -e PACKSHOT_EDITOR=http://localhost:3000/editor/ -- packshot-mcp
  Put the address of your editor in place of http://localhost:3000/editor/.
`

/** Compressing pictures, films and fonts again only takes time. */
const packed = /\.(webp|jpg|png|mp4|woff2)$/

function zip(name, folder, inside, more = {}) {
  const files = { [`${inside}LICENSE`]: read('LICENSE'), ...more }
  for (const path of readdirSync(join(root, folder), { recursive: true }).sort()) {
    const file = join(root, folder, path)
    if (statSync(file).isFile()) files[inside + path.replaceAll('\\', '/')] = [readFileSync(file), { level: packed.test(path) ? 0 : 9 }]
  }
  writeFileSync(join(release, name), zipSync(files))
}

rmSync(release, { recursive: true, force: true })
mkdirSync(release)
const folder = `packshot-${version}/`
zip(`packshot-${version}.zip`, 'apps/studio/dist', folder, { [`${folder}READ ME.txt`]: strToU8(README) })
// The manifest has to be at the top.
zip(`packshot-extension-${version}.zip`, 'apps/extension', '')
execFileSync('npm', ['pack', '-w', 'packshot-mcp', '--pack-destination', release, '--silent'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] })

for (const name of readdirSync(release)) console.log(`release/${name}  ${Math.ceil(statSync(join(release, name)).size / 1000)} kB`)
