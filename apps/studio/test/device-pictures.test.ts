import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DEVICES } from '@packshot/core'
import { expect, it } from 'vitest'

const FOLDER = join(import.meta.dirname, '../src/editor/subject/devices')

it('has a picture of every device in every finish', () => {
  const missing = DEVICES.flatMap((d) => d.finishes.map((f) => `${d.id}.${f.id}.webp`)).filter((f) => !existsSync(join(FOLDER, f)))
  // `node apps/studio/src/editor/subject/devices/render.mjs` makes them.
  expect(missing).toEqual([])
})
