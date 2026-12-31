#!/usr/bin/env node
// Renders the opening of the website from apps/studio/src/site/shots/reveal.ts to apps/studio/public/site/pull.
//
//   node scripts/site.mjs                       everything that is not there yet
//   node scripts/site.mjs wide wide-first       only the wide move and its first picture
//   node scripts/site.mjs --draft               fewer and smaller frames, fewer samples
//   node scripts/site.mjs tall --force          again, even if nothing about the project has changed
//   node scripts/site.mjs --list                names, sizes and what is missing
//
// Stop it at any time: every picture is saved as soon as it is finished and the next run goes on from there.
// Pictures are made again when their project or their settings change. After a change to the engine use --force.
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs, promisify } from 'node:util'
import { build } from 'esbuild'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    draft: { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    list: { type: 'boolean', default: false },
  },
})

const root = resolve(import.meta.dirname, '..')
const site = join(root, 'apps/studio/src/site')
const out = resolve(values.out ?? join(root, 'apps/studio/public/site/pull'))

/**
 * The page picks a still by the width of the window. The largest is for screens with two pixels per point. The first
 * frames are larger than the rest: the phone fills them, and they follow a still that is sharper than any frame.
 */
const SHAPES = {
  wide: { stills: [1200, 1920, 2880], frames: 84, width: 1600, close: 2240 },
  tall: { stills: [780, 1290], frames: 56, width: 780, close: 1080 },
}
/** The part of the move that counts as close. */
const CLOSE = 1 / 8
/** The first picture is one long gradient, which breaks into steps at any quality lower than this. */
const FIRST = { quality: 96 }
/** So does the sheet in the last one. A fine grain hides that, and costs less than quality that would do the same. */
const LAST = { quality: 90, grain: 5 }
const FULL = { still: 48, frame: 16, scale: 1, some: 1, files: { first: FIRST, last: LAST, frame: { quality: 80 } } }
/** Drafts have the same names and the stills the same sizes, so a page can be built with them. */
const DRAFT = { still: 24, frame: 10, scale: 0.75, some: 4 / 7, files: { first: FIRST, last: LAST, frame: { quality: 82 } } }
const setting = values.draft ? DRAFT : FULL

const SIGNALS = ['SIGINT', 'SIGTERM']

const run = promisify(execFile)
const temp = await mkdtemp(join(tmpdir(), 'packshot-site-'))
const even = (v) => Math.round(v / 2) * 2
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)

/** Projects and core are TypeScript with bundler-style imports, so they are bundled before Node can load them. */
async function load(entry) {
  const file = join(temp, `${hash(entry)}.mjs`)
  await build({ entryPoints: [entry], outfile: file, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' })
  return import(file)
}

/**
 * Moments of the move at which the phone is smaller than in the frame before by
 * the same factor. Equal steps of the scroll then look like equal steps.
 */
function moments({ evaluateShot, projector, shotFraming, deviceInfo }, project, count) {
  const shot = project.shots[0]
  const framing = shotFraming(shot, project.canvas.width / project.canvas.height)
  const half = deviceInfo(shot.devices[0].model).size[1] / 200
  const [x, y, z] = framing.anchor
  const height = (t) => {
    const view = projector(evaluateShot(shot, t).camera, framing)
    return view([x, y + half, z]).y - view([x, y - half, z]).y
  }
  const keys = shot.tracks['camera.zoom']
  const [start, end] = [keys[0].t, keys.at(-1).t]
  const [first, last] = [height(start), height(end)]
  return Array.from({ length: count }, (_, i) => {
    if (i === 0) return start
    if (i === count - 1) return end
    const goal = first * (last / first) ** (i / (count - 1))
    let [lo, hi] = [start, end]
    for (let n = 0; n < 40; n++) {
      const mid = (lo + hi) / 2
      if (height(mid) > goal) lo = mid
      else hi = mid
    }
    return Number(((lo + hi) / 2).toFixed(5))
  })
}

/** Everything the site needs: a name, the pictures in it and the files each of them becomes. */
async function plan() {
  const [core, { REVEAL, hung }, { PAPERS }] = await Promise.all([
    load(join(root, 'packages/core/src/index.ts')),
    load(join(site, 'shots/reveal.ts')),
    load(join(site, 'shots/papers.ts')),
  ])
  return Object.entries(SHAPES).flatMap(([shape, { stills, frames, width, close }]) => {
    const source = REVEAL[shape]
    const create = (input) => {
      // Without an id it would get a new one every time and never look the same.
      const project = core.createProject({ id: shape, ...input })
      // Pages are served from the site root in the harness, relative to it in the app.
      for (const a of project.assets) a.src = `/${a.src}`
      return project
    }
    const project = create(source)
    const ratio = project.canvas.width / project.canvas.height
    const times = moments(core, project, Math.round(frames * setting.some))
    const size = (w) => ({ w: even(w), h: even(w / ratio) })
    const { first, last, frame: moving } = setting.files

    const still = (name, t, kind, scene = project) => {
      const largest = size(stills.at(-1) * (values.draft ? 2 / 3 : 1))
      const files = stills.map((w) => ({ file: `${name}-${w}.webp`, ...size(w) }))
      const picture = { project: scene, t, samples: setting.still, ...largest, files }
      return { name, kind, pictures: [picture] }
    }
    const paper = (p) => still(`${shape}-last-${p.id}`, times.at(-1), last, create(hung(source, p)))
    const frame = size(width * setting.scale)
    const near = size(close * setting.scale)
    const pictures = times.map((t, i) => {
      const file = `${shape}/${String(i).padStart(3, '0')}.webp`
      const own = i < times.length * CLOSE ? near : frame
      return { project, t, samples: setting.frame, ...own, files: [{ file, ...own }] }
    })
    return [
      still(`${shape}-first`, times[0], first),
      still(`${shape}-last`, times.at(-1), last),
      // The first paper is the one in the opening picture.
      ...PAPERS.slice(1).map(paper),
      { name: shape, kind: moving, pictures, move: { ...frame, times }, source },
    ]
  })
}

/** Renders pictures one after the other and hands over each one as soon as it is on disk. */
async function render(pictures, done) {
  const jobs = pictures.map(({ files, ...job }, i) => ({ ...job, out: join(temp, `${i}.png`) }))
  const batch = join(temp, 'batch.json')
  await writeFile(batch, JSON.stringify(jobs))
  const args = [join(root, 'scripts/shot.mjs'), batch]
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] })
  // A renderer that nobody listens to any more would go on for an hour.
  const stop = () => child.kill()
  for (const signal of SIGNALS) process.once(signal, stop)
  const closed = new Promise((ok) => child.once('close', ok))
  let next = 0
  for await (const line of createInterface({ input: child.stdout })) {
    const ms = line.match(/ {2}(\d+) ms$/)?.[1]
    if (ms === undefined) console.log(line)
    else await done(pictures[next], jobs[next++].out, Number(ms))
  }
  // Null when it was stopped from outside.
  if ((await closed) !== 0) throw new Error('Rendering stopped. Run the same command again to go on.')
  for (const signal of SIGNALS) process.off(signal, stop)
}

async function save(png, { file, w, h }, { quality, grain }) {
  const target = join(out, file)
  const encode = ['-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6']
  const filter = [`scale=${w}:${h}:flags=lanczos`, ...(grain ? [`noise=alls=${grain}:allf=u`] : [])].join()
  await run('ffmpeg', ['-v', 'error', '-y', '-i', png, '-vf', filter, ...encode, target])
  return (await stat(target)).size
}

const kB = (bytes) => `${(bytes / 1000).toFixed(0)} kB`

try {
  const all = await plan()
  const unknown = positionals.filter((name) => !all.some((g) => g.name === name))
  const names = all.map((g) => g.name).join(', ')
  if (unknown.length) throw new Error(`Nothing called ${unknown.join(', ')}. There is: ${names}`)
  const chosen = positionals.length ? all.filter((g) => positionals.includes(g.name)) : all

  const record = join(out, 'made.json')
  const made = JSON.parse(await readFile(record, 'utf8').catch(() => '{}'))
  for (const group of chosen) {
    const { name, pictures, kind, move, source } = group
    const print = hash([pictures, kind])
    const fresh = made[name]?.print === print && !values.force
    const open = pictures.filter(({ files }) => !fresh || files.some(({ file }) => !existsSync(join(out, file))))
    const { w, h, samples } = pictures[0]
    console.log(`${name}: ${pictures.length} at ${w} × ${h}, ${samples} samples, ${open.length} to do`)
    if (values.list || !open.length) continue

    // Out of date pictures go first, so a run that is stopped cannot leave a mix behind.
    if (!fresh && move) await rm(join(out, name), { recursive: true, force: true })
    else if (!fresh) for (const { file } of pictures[0].files) await rm(join(out, file), { force: true })
    await mkdir(move ? join(out, name) : out, { recursive: true })
    made[name] = { print, draft: values.draft, ...move }
    await writeFile(record, JSON.stringify(made))
    if (source) await writeFile(join(site, `shots/reveal-${name}.json`), `${JSON.stringify(source, null, 2)}\n`)

    let [time, weight] = [0, 0]
    await render(open, async ({ files }, png, ms) => {
      const sizes = []
      for (const f of files) sizes.push(await save(png, f, kind))
      await rm(png)
      time += ms
      weight += sizes.reduce((a, b) => a + b)
      console.log(`  ${files.map(({ file }, i) => `${file} ${kB(sizes[i])}`).join(', ')}  ${(ms / 1000).toFixed(1)} s`)
    })
    const count = open.length
    console.log(`  ${(time / 1000 / count).toFixed(1)} s and ${kB(weight / count)} for each of ${count}`)
  }
} finally {
  await rm(temp, { recursive: true, force: true })
}
