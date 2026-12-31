import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Project, SAMPLES, totalDuration } from '../src'

const page = readFileSync(new URL('../../../docs/PROJECT-FORMAT.md', import.meta.url), 'utf8')

/** People write projects by script with nothing but this page, and the schema refuses what the page forgot. */
describe('the page about the project format', () => {
  it('has an example that is one, and as long as it says', () => {
    const example = Project.parse(JSON.parse(/```json\n([^]*?)```/.exec(page)![1]))
    expect(page).toContain(`The example lasts ${totalDuration(example)} seconds`)
  })

  it('names every field without a default', () => {
    const [rule] = /^- \*\*Almost everything has a default.*$/m.exec(page)!
    const whole = {
      assets: [{ id: 'screen', kind: 'image' }],
      soundtrack: { assetId: 'song' },
      shots: [
        {
          id: 'a',
          devices: [{ id: 'phone' }],
          layers: [{ id: 'title', type: 'text' }],
          motion: { areas: [{ id: 'area', deviceId: 'phone', x: 0, y: 0, w: 1, h: 1 }] },
        },
      ],
    }
    expect(Project.safeParse(whole).error).toBeUndefined()
    const [{ devices, layers, motion }] = whole.shots
    const needed = [whole.assets, [whole.soundtrack], devices, layers, motion.areas].flat().flatMap(Object.keys)
    for (const field of new Set(needed)) expect(rule).toContain(`\`${field}\``)
  })

  it('says what kinds of files the samples are', () => {
    const [row] = /^\| `assets\[\]\.src`.*$/m.exec(page)!
    for (const kind of new Set(SAMPLES.map(({ src }) => src.split('.').at(-1)))) expect(row).toContain(`.${kind}\``)
  })
})
