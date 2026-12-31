#!/usr/bin/env node
// Renders the pictures of the templates for the walls of the website and for the gallery in the editor. Each is rendered
// once, as large as it is ever shown, and becomes up to three files: 640 px in public/templates, 1600 px in 1600/, and
// 2400 px in 2400/ if it hangs large.
//
//   node scripts/site-wall.mjs                       every picture that is missing or still a draft
//   node scripts/site-wall.mjs neon-canal crown      only these
//   node scripts/site-wall.mjs --draft               900 px and few samples, for what has no picture at all
//
// Stop it at any time: every picture is saved as soon as it is finished, and the next run goes on with the others.
// --force renders again what is there, after a change to a template or the engine.
// A film that hangs on the landing page with another moment than in the gallery is called moments/<id> here and goes to
// public/site/wall/moments.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: join(root, 'apps/studio/public/templates') },
    draft: { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    samples: { type: 'string' },
  },
})
/** Where the files go and how long their longer side is. */
const SMALL = { folder: '.', side: 640 }
const LARGE = { folder: '1600', side: 1600 }
const LARGEST = { folder: '2400', side: 2400 }
const DRAFT = 900
/** A picture this wide or wider needs the largest, as a share of its wall. */
const WIDE = 0.4

const temp = await mkdtemp(join(tmpdir(), 'packshot-wall-'))
const load = async (entry) => {
  const outfile = join(temp, `${entry.replaceAll('/', '-')}.mjs`)
  const entryPoints = [join(root, entry)]
  await build({ entryPoints, outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' })
  return import(outfile)
}
const even = (v) => Math.round(v / 2) * 2

try {
  const { createProject, templateById, COLLECTIONS, TEMPLATES } = await load('packages/core/src/index.ts')
  const { named } = await load('apps/studio/src/site/wall/hang.ts')
  const { LANDING, MOMENTS } = await load('apps/studio/src/site/wall/landing.ts')
  const { FRONT } = await load('apps/studio/src/site/wall/front.ts')
  const { byHand, byTaste } = await load('apps/studio/src/site/wall/views.ts')
  const { widthOf } = await load('apps/studio/src/site/build/webp.ts')

  const pictures = [
    ...TEMPLATES.map(({ id, poster = 0 }) => ({ name: id, id, time: poster, dir: resolve(values.out) })),
    ...Object.entries(MOMENTS).map(([id, time]) => {
      return { name: `moments/${id}`, id, time, dir: join(resolve(values.out), '../site/wall/moments') }
    }),
  ]
  const unknown = positionals.filter((name) => !pictures.some((p) => p.name === name))
  if (unknown.length) throw new Error(`No template called ${unknown.join(', ')}`)

  const shapeOf = (id) => {
    const { width, height } = createProject(templateById(id).project).canvas
    return width / height
  }
  /** Words hang there too. Their shape does not matter much for the pictures around them. */
  const ratio = (id) => (templateById(id) ? shapeOf(id) : 1.5)
  const walls = [
    byHand(LANDING, ratio),
    byHand(FRONT, ratio),
    ...COLLECTIONS.map(({ id }) => {
      const ids = TEMPLATES.filter((t) => t.collection === id).map((t) => t.id)
      return byTaste(ids, ratio, (id) => templateById(id).category === 'multi')
    }),
  ]
  const wide = new Set(walls.flatMap(({ wide }) => [...wide.places].filter(([, at]) => at.w >= WIDE).map(([id]) => id)))

  const sizeOf = (id, side) => [even(side * Math.min(1, ratio(id))), even(side * Math.min(1, 1 / ratio(id)))]
  const fileOf = ({ id, dir }, { folder }) => join(dir, folder, `${id}.webp`)
  const filesOf = (id) => (values.draft || !wide.has(id) ? [SMALL, LARGE] : [SMALL, LARGE, LARGEST])
  /** A draft has the name of the real one and fewer pixels. */
  const isDone = (picture, file) => {
    const path = fileOf(picture, file)
    return existsSync(path) && (values.draft || widthOf(pathToFileURL(path)) >= sizeOf(picture.id, file.side)[0] - 2)
  }
  const asked = pictures.filter(({ name }) => !positionals.length || positionals.includes(name))
  const missing = asked.filter((p) => values.force || !filesOf(p.id).every((file) => isDone(p, file)))

  const jobs = missing.map((picture) => {
    const { id, time, name } = picture
    const project = createProject(templateById(id).project)
    for (const asset of project.assets) if (asset.src) asset.src = `/${asset.src}`
    const [w, h] = sizeOf(id, values.draft ? DRAFT : filesOf(id).at(-1).side)
    const samples = Number(values.samples ?? (values.draft ? 12 : 48))
    return { id, picture, out: join(temp, `${name.replace('/', '-')}.png`), project, w, h, t: time, samples }
  })
  console.log(jobs.length ? `${jobs.length} pictures to go` : 'Nothing to do')
  if (jobs.length) {
    const batch = join(temp, 'batch.json')
    await writeFile(batch, JSON.stringify(jobs))
    const shots = spawn(process.execPath, [join(root, 'scripts/shot.mjs'), batch], { stdio: ['ignore', 'pipe', 'inherit'] })
    const ended = new Promise((done) => shots.on('close', done))
    for await (const line of createInterface({ input: shots.stdout })) {
      const job = jobs.find(({ out }) => out === line.split('  ')[0])
      if (!job) continue
      for (const file of filesOf(job.id)) {
        const target = fileOf(job.picture, file)
        const size = `scale=${Math.min(job.w, sizeOf(job.id, file.side)[0])}:-2:flags=lanczos`
        const part = join(temp, 'part.webp')
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', job.out, '-vf', size, '-c:v', 'libwebp', '-quality', '84', part])
        // Whole or not at all.
        await mkdir(dirname(target), { recursive: true })
        await copyFile(part, `${target}.part`)
        await rename(`${target}.part`, target)
      }
      await rm(job.out)
      console.log(line)
    }
    process.exitCode = await ended
  }
} finally {
  await rm(temp, { recursive: true, force: true })
}
