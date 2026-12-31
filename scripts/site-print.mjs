#!/usr/bin/env node
// Renders what the two hands-on pieces of the website load: the live print and the camera move.
//
//   node scripts/site-print.mjs                          everything, to public/site/print
//   node scripts/site-print.mjs stills phone             only these: stills, papers, blank, phone, laptop, move, film, flat
//   node scripts/site-print.mjs --draft --out /tmp/x     smaller and quicker, somewhere else
//
// The film is hundreds of frames. They are kept in --frames, and a second run only renders those that are missing.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '..')
const studio = join(root, 'apps/studio')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: join(studio, 'public/site/print') },
    frames: { type: 'string', default: join(tmpdir(), 'packshot-film') },
    draft: { type: 'boolean', default: false },
  },
})
const wanted = (part) => !positionals.length || positionals.includes(part)
const temp = await mkdtemp(join(tmpdir(), 'packshot-print-'))
const out = resolve(values.out)

const load = async (entry) => {
  const outfile = join(temp, `${entry.replaceAll('/', '-')}.mjs`)
  await build({
    entryPoints: [join(studio, 'src/site/print', entry)],
    outfile,
    ...{ bundle: true, format: 'esm', platform: 'node', logLevel: 'error' },
    alias: { '@packshot/core': join(root, 'packages/core/src/index.ts') },
  })
  return import(outfile)
}
const even = (v) => Math.round((v * (values.draft ? 2 / 3 : 1)) / 2) * 2

/** Renders to `<dir>/<name>.png`, one after the other. */
async function render(pictures, samples, dir = temp) {
  const jobs = pictures
    .map(({ name, width, height, project, time }) => {
      return { out: join(dir, `${name}.png`), project, w: width, h: height, t: time, samples: values.draft ? 12 : samples }
    })
    .filter((job) => dir === temp || !existsSync(job.out))
  if (!jobs.length) return
  await mkdir(dir, { recursive: true })
  const batch = join(temp, 'batch.json')
  await writeFile(batch, JSON.stringify(jobs))
  execFileSync(process.execPath, [join(root, 'scripts/shot.mjs'), batch], { stdio: 'inherit' })
}
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args.map(String)], { stdio: 'inherit' })
const webp = (quality) => ['-c:v', 'libwebp', '-compression_level', 6, '-quality', quality]

/** Pictures the page shows as they are, in every width it asks for. */
async function stills(shapes) {
  await render(shapes.map((s) => s.still), 48)
  for (const { still, widths } of shapes) {
    for (const width of widths) {
      const file = join(out, `${still.name}-${width}.webp`)
      ffmpeg('-i', join(temp, `${still.name}.png`), '-vf', `scale=${width}:-2:flags=lanczos`, ...webp(84), file)
    }
  }
}

/** The devices without the glow of the floor round them, which would otherwise show as a rectangle on dark paper. */
function plates(names, matte, quality) {
  const alpha = join(temp, `${matte}.png`)
  ffmpeg('-i', alpha, '-vf', 'alphaextract', ...webp(60), join(out, `${matte}.webp`))
  const cut =
    '[0]format=gbrp,split[p][q];[q]lutrgb=r=0:g=0:b=0[k];' +
    "[1]alphaextract,lut=y='gt(val,0)*255',format=gbrp[m];[k][p][m]maskedmerge"
  for (const name of names) {
    const picture = join(temp, `${name}.png`)
    ffmpeg('-i', picture, '-i', alpha, '-filter_complex', cut, ...webp(quality), join(out, `${name}.webp`))
  }
}

/** What white paper adds to the devices: the difference between a plate on white and the same one on black, in linear light. */
function bounce(name, black, quality) {
  const every = (curve) => `lutrgb=${['r', 'g', 'b'].map((c) => `${c}='maxval*(${curve})'`).join(':')}`
  const linear = `format=gbrp16le,${every('if(lte(val/maxval,0.04045),val/maxval/12.92,pow((val/maxval+0.055)/1.055,2.4))')}`
  const encoded = every('if(lte(val/maxval,0.0031308),val/maxval*12.92,1.055*pow(val/maxval,1/2.4)-0.055)')
  // Only where a device fills the pixel. Its edge has the white of the paper in it.
  const cut =
    `[0]${linear}[w];[1]${linear}[k];[w][k]blend=all_mode=subtract,${encoded},format=gbrp,split[p][q];` +
    "[q]lutrgb=r=0:g=0:b=0[none];[2]alphaextract,lut=y='gt(val,254)*255',format=gbrp[m];[none][p][m]maskedmerge"
  const from = [`${name}-white`, black, `${name}-matte`].flatMap((n) => ['-i', join(temp, `${n}.png`)])
  ffmpeg(...from, '-filter_complex', cut, ...webp(quality), join(out, `${name}-bounce.webp`))
}

try {
  await mkdir(out, { recursive: true })
  const { BOUNCED, filmFrames, filmPlates, lightName, blankStill, printPlates, printStill } = await load('pictures.ts')
  const { OPENING, PAPERS } = await load('scenes.ts')

  if (wanted('flat')) {
    for (const [name, width] of [['plant-log', 900], ['field-mixer', 2016]]) {
      const source = join(studio, `public/samples/${name}.webp`)
      ffmpeg('-i', source, '-vf', `scale=${width}:-2:flags=lanczos`, ...webp(84), join(out, `${name}-${width}.webp`))
    }
  }

  // The photograph on the first paper, and on the others for as long as the compositor is not there to change it.
  const papers = PAPERS.filter((_, i) => wanted(i ? 'papers' : 'stills'))
  if (papers.length) {
    const screen = '/samples/plant-log.webp'
    const shapes = papers.flatMap((paper) => {
      const name = (shape) => (paper === PAPERS[0] ? shape : `${shape}-${paper.name.toLowerCase()}`)
      const look = { ...OPENING, paper: paper.color }
      return [
        { still: printStill(name('wide'), even(2400), even(1500), screen, look), widths: [1200, 1600, 2400] },
        { still: printStill(name('tall'), even(1200), even(1500), screen, look), widths: [800, 1200] },
      ]
    })
    await stills(shapes)
  }
  if (wanted('blank')) {
    await stills(
      PAPERS.flatMap((paper) => {
        const name = (shape) => ['laptop', shape, ...(paper === PAPERS[0] ? [] : [paper.name.toLowerCase()])].join('-')
        return [
          { still: blankStill(name('wide'), even(2400), even(1144), paper.color), widths: [1200, 1600, 2400] },
          { still: blankStill(name('tall'), even(1200), even(960), paper.color), widths: [800, 1200] },
        ]
      }),
    )
  }

  for (const [kind, quality] of [['phone', 84], ['laptop', 82]]) {
    if (!wanted(kind)) continue
    const pictures = printPlates(kind, even(1500), even(1200))
    await render(pictures, 32)
    const [matte, ...lights] = pictures.map((p) => p.name).filter((name) => !name.endsWith('-white'))
    plates(lights, matte, quality)
    bounce(kind, `${kind}-${lightName(BOUNCED)}`, quality)
  }

  if (wanted('move')) {
    await render(filmPlates(even(2000), even(1250)), 48)
    plates(['film-light'], 'film-matte', 88)
    bounce('film', 'film-light', 88)
  }

  if (wanted('film')) {
    const { BOXES } = await load('move.ts')
    const dir = resolve(values.frames)
    await render(filmFrames(BOXES, even(1760), '/samples/field-mixer.webp'), 16, dir)
    const film = join(out, 'film.mp4')
    // A key frame every third of a second, so the playhead can be dragged.
    const color = ['-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
    const h264 = [...color, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', 23, '-pix_fmt', 'yuv420p', '-g', 10, '-movflags', '+faststart']
    ffmpeg('-framerate', 30, '-i', join(dir, 'film-%04d.png'), ...h264, film)
    // Taken from the film, so nothing shifts when it starts.
    ffmpeg('-i', film, '-frames:v', 1, ...webp(84), join(dirname(film), 'film.webp'))
  }
} finally {
  await rm(temp, { recursive: true, force: true })
}
