// Bundles the server into one file without runtime dependencies, so `npx packshot-mcp` starts at once.
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { joined, noticesFor } from '../../scripts/notices.mjs'

const root = import.meta.dirname
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))

const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  minifySyntax: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  legalComments: 'none',
  metafile: true,
  define: { PACKAGE_VERSION: JSON.stringify(version) },
  banner: {
    // Some bundled packages are CommonJS and call require for Node's own modules.
    js: "#!/usr/bin/env node\nimport { createRequire } from 'node:module'\nconst require = createRequire(import.meta.url)",
  },
})

/** The licences of everything that ended up in the bundle travel with it. */
const packages = new Set(
  Object.keys(metafile.inputs)
    .map((path) => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(path)?.[1])
    .filter(Boolean)
    .map((path) => resolve(root, path)),
)
await writeFile(join(root, 'dist/THIRD-PARTY-NOTICES.txt'), joined(noticesFor(packages)))
