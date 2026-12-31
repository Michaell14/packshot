#!/usr/bin/env node
// Renders templates through the real engine.
//
//   node scripts/templates.mjs paper-one paper-two --out /tmp/x --w 900 --samples 12
//   node scripts/templates.mjs harbour --out /tmp/x --t 0,1.5,3      several moments of a film
//   node scripts/templates.mjs                                       every gallery picture, to public/templates
//   node scripts/templates.mjs --films                               every film of the gallery, next to its picture
//   node scripts/templates.mjs --films --since packages/core/src     goes on where it stopped: skips what is newer
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { rmSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    w: { type: 'string' },
    samples: { type: 'string' },
    t: { type: 'string' },
    films: { type: 'boolean', default: false },
    /** A date, or a file or folder: its last change counts. */
    since: { type: 'string' },
  },
})

const root = resolve(import.meta.dirname, '..')
const out = resolve(values.out ?? join(root, 'apps/studio/public/templates'))
const temp = await mkdtemp(join(tmpdir(), 'packshot-templates-'))
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    rmSync(temp, { recursive: true, force: true })
    process.exit(1)
  })

/** The core package is TypeScript with bundler-style imports, so it is bundled before Node can load it. */
async function loadCore() {
  const file = join(temp, 'core.mjs')
  await build({
    entryPoints: [join(root, 'packages/core/src/index.ts')],
    outfile: file,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'error',
  })
  return import(file)
}

const changedAt = (path) => stat(path).then((s) => s.mtimeMs, () => 0)

/** The moment `--since` stands for. */
async function sinceWhen(text) {
  if (!text) return Number.POSITIVE_INFINITY
  const files = await readdir(text, { recursive: true }).then((names) => names.map((n) => join(text, n)), () => [])
  const changed = Math.max(await changedAt(text), ...(await Promise.all(files.map(changedAt))))
  const at = changed || Date.parse(text)
  if (!at) throw new Error(`--since takes a date, a file or a folder, not ${text}`)
  return at
}

/* ------------------------------------------------------------------ films */

const FILM = { side: 640, fps: 24, samples: 4, bytes: 900e3 }
/** Sharp enough for a tile, and the last resort for a film that will not fit. */
const [FINEST, COARSEST] = [22, 36]

const even = (v) => Math.max(2, Math.round(v / 2) * 2)

/** Encodes the frames in a folder, in the best quality that stays within the size of a page that plays many. */
async function encodeFilm(frames, target) {
  const part = `${target}.part.mp4`
  for (let crf = FINEST; ; crf += 2) {
    execFileSync('ffmpeg', [
      ...['-v', 'error', '-y', '-framerate', String(FILM.fps), '-i', join(frames, '%05d.png'), '-an'],
      ...['-vf', 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p'],
      ...['-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-g', '48', '-profile:v', 'high'],
      ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', part],
    ])
    const { size } = await stat(part)
    if (size > FILM.bytes && crf < COARSEST) continue
    // Under its own name only once it is whole, so a run that is stopped leaves nothing half done.
    await rename(part, target)
    console.log(`${target}  ${Math.round(size / 1000)} KB, quality ${crf}`)
    return
  }
}

/** Whether a frame was written to its end. A run may be stopped at any moment. */
const isWhole = (path) => readFile(path).then((png) => png.subarray(-8, -4).toString() === 'IEND', () => false)

/**
 * Every frame of every film in one browser. A film is encoded as soon as its
 * last frame is there. Frames are kept until then, under a name that changes
 * with the template, so a run that was stopped goes on where it was.
 */
async function renderFilms(films, { totalDuration }) {
  const jobs = []
  const lasts = new Map()
  const samples = Number(values.samples ?? FILM.samples)
  const finish = async ({ id, frames }) => {
    await encodeFilm(frames, join(out, `${id}.mp4`))
    await rm(frames, { recursive: true })
  }
  await mkdir(out, { recursive: true })
  for (const { id, template, project, scale } of films) {
    const w = even(project.canvas.width * scale)
    const h = even(project.canvas.height * scale)
    // What the template says, because the ids in a project are new every time.
    const version = createHash('sha256').update(JSON.stringify([template.project, w, h, samples])).digest('hex').slice(0, 12)
    const film = { id, frames: join(tmpdir(), 'packshot-films', `${id}-${version}`) }
    const count = Math.max(1, Math.round(totalDuration(project) * FILM.fps))
    let last
    for (let i = 0; i < count; i++) {
      const frame = join(film.frames, `${String(i).padStart(5, '0')}.png`)
      if (await isWhole(frame)) continue
      jobs.push({ out: frame, project, w, h, samples, t: i / FILM.fps, shutter: 0.5 / FILM.fps })
      last = frame
    }
    if (last) lasts.set(last, film)
    else await finish(film)
  }
  if (!jobs.length) return
  const batch = join(temp, 'batch.json')
  await writeFile(batch, JSON.stringify(jobs))
  console.log(`${jobs.length} frames to go`)
  const shots = spawn(process.execPath, [join(root, 'scripts/shot.mjs'), batch], { stdio: ['ignore', 'pipe', 'inherit'] })
  const ended = new Promise((done) => shots.on('close', done))
  for await (const line of createInterface({ input: shots.stdout })) {
    const film = lasts.get(line.split('  ')[0])
    if (film) await finish(film)
  }
  process.exitCode = await ended
}

try {
  const { TEMPLATES, createProject, totalDuration } = await loadCore()
  const unknown = positionals.filter((id) => !TEMPLATES.some((t) => t.id === id))
  if (unknown.length) throw new Error(`No template called ${unknown.join(', ')}`)
  const chosen = positionals.length ? TEMPLATES.filter((t) => positionals.includes(t.id)) : TEMPLATES

  const since = await sinceWhen(values.since)
  const side = Number(values.w ?? (values.films ? FILM.side : 960))
  const scenes = []
  for (const template of chosen) {
    if (values.films && template.kind !== 'video') continue
    if ((await changedAt(join(out, `${template.id}.${values.films ? 'mp4' : 'webp'}`))) > since) continue
    const project = createProject(template.project)
    // Pages are served from the site root in the harness, relative to it in the app.
    for (const a of project.assets) if (a.src) a.src = `/${a.src}`
    scenes.push({ id: template.id, template, project, scale: side / Math.max(project.canvas.width, project.canvas.height) })
  }
  if (!scenes.length) console.log('Nothing to do')
  else if (values.films) await renderFilms(scenes, { totalDuration })
  else await renderPictures(scenes)
} finally {
  await rm(temp, { recursive: true, force: true })
}

/* --------------------------------------------------------------- pictures */

async function renderPictures(scenes) {
  const jobs = scenes.flatMap(({ template, project, scale }) => {
    const { width, height } = project.canvas
    const times = values.t ? values.t.split(',').map(Number) : [template.poster ?? 0]
    return times.map((t) => ({
      name: values.t ? `${template.id}-${t}` : template.id,
      project,
      w: Math.round(width * scale),
      h: Math.round(height * scale),
      samples: Number(values.samples ?? 32),
      t,
    }))
  })
  for (const job of jobs) job.out = join(temp, `${job.name}.png`)
  const batch = join(temp, 'batch.json')
  await writeFile(batch, JSON.stringify(jobs))
  const { status } = spawnSync(process.execPath, [join(root, 'scripts/shot.mjs'), batch], { stdio: 'inherit' })
  if (status) process.exitCode = status
  else {
    await mkdir(out, { recursive: true })
    for (const job of jobs) {
      const target = join(out, `${job.name}.webp`)
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', job.out, '-c:v', 'libwebp', '-quality', '86', target])
      console.log(target)
    }
  }
}
