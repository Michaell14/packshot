#!/usr/bin/env node
// Renders the single pictures of the website: the one that opens the wall and the one at the end.
//
//   node scripts/site-stills.mjs                          all of them, to public/site
//   node scripts/site-stills.mjs end/wide end/wide-sage   only these
//   node scripts/site-stills.mjs --draft --out /tmp/x     smaller and quicker, somewhere else
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: join(root, 'apps/studio/public/site') },
    draft: { type: 'boolean', default: false },
  },
})

const temp = await mkdtemp(join(tmpdir(), 'packshot-stills-'))
const load = async (entry) => {
  const outfile = join(temp, `${entry.replaceAll('/', '-')}.mjs`)
  await build({ entryPoints: [join(root, entry)], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' })
  return import(outfile)
}

try {
  const { createProject } = await load('packages/core/src/index.ts')
  const { hung, REVEAL } = await load('apps/studio/src/site/shots/reveal.ts')
  const { PAPERS: [, ...papers] } = await load('apps/studio/src/site/shots/papers.ts')
  const { CROWN } = await load('apps/studio/src/site/shots/crown.ts')

  /** The opening picture before there is anything on the phone: its screen is on and empty. */
  const empty = structuredClone(REVEAL)
  for (const { shots: [shot] } of [empty.wide, empty.tall]) {
    shot.tracks = {}
    shot.devices[0].screen = { background: '#fff2c4', glow: 0.6 }
  }

  const PICTURES = {
    'wall/crown-wide': { project: CROWN.wide, ratio: 16 / 10, widths: [1200, 1920, 2880] },
    'wall/crown-tall': { project: CROWN.tall, ratio: 1290 / 2796, widths: [780, 1290] },
    'end/wide': { project: empty.wide, ratio: 16 / 10, widths: [1200, 1920, 2880] },
    'end/tall': { project: empty.tall, ratio: 780 / 1690, widths: [780, 1290] },
  }
  // The end hangs on the sheet the visitor has chosen at the beginning.
  for (const paper of papers) {
    for (const shape of ['wide', 'tall']) {
      PICTURES[`end/${shape}-${paper.id}`] = { ...PICTURES[`end/${shape}`], project: hung(empty[shape], paper) }
    }
  }
  const names = positionals.length ? positionals : Object.keys(PICTURES)
  const jobs = names.map((name) => {
    const { project, ratio, widths } = PICTURES[name]
    const w = Math.round((widths.at(-1) * (values.draft ? 2 / 3 : 1)) / 2) * 2
    const scene = createProject(project)
    for (const a of scene.assets) a.src = `/${a.src}`
    return { out: join(temp, `${name}.png`), project: scene, w, h: Math.round(w / ratio / 2) * 2, samples: values.draft ? 16 : 48 }
  })
  const batch = join(temp, 'batch.json')
  await writeFile(batch, JSON.stringify(jobs))
  execFileSync(process.execPath, [join(root, 'scripts/shot.mjs'), batch], { stdio: 'inherit' })
  for (const [i, name] of names.entries()) {
    for (const width of PICTURES[name].widths) {
      const file = join(resolve(values.out), `${name}-${width}.webp`)
      await mkdir(dirname(file), { recursive: true })
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', jobs[i].out, '-vf', `scale=${width}:-2:flags=lanczos`, '-c:v', 'libwebp', '-quality', '82', file])
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true })
}
