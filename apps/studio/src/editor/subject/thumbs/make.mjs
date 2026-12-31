#!/usr/bin/env node
// Makes the small pictures of the sample screens. Needs ffmpeg. Run it after a sample was added or redrawn.
//
//   node apps/studio/src/editor/subject/thumbs/make.mjs
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, parse, resolve } from 'node:path'

const samples = resolve(import.meta.dirname, '../../../../public/samples')
// Twice the size they are shown at. Tall screens keep their top.
const filter = "scale=240:-1,crop=240:'min(ih,240)':0:0"

for (const file of readdirSync(samples)) {
  const { name, ext } = parse(file)
  const seek = ext === '.mp4' ? ['-ss', '1.5'] : []
  const out = join(import.meta.dirname, `${name}.webp`)
  const encode = ['-frames:v', '1', '-c:v', 'libwebp', '-quality', '78', '-y', out]
  execFileSync('ffmpeg', ['-v', 'error', ...seek, '-i', join(samples, file), '-vf', filter, ...encode])
}
