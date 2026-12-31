import { readFileSync } from 'node:fs'
import { createProject, type ProjectInput } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { Relay } from '../src/site/formats/relay'
import { PARCEL } from '../src/site/shots/parcel'

const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../public/site/formats/${name}.json`, import.meta.url), 'utf8'))

describe('the picture that is laid out for every format', () => {
  const projects: Record<string, ProjectInput> = read('projects')
  const ratios: number[] = read('picture').formats.map(({ ratio }: { ratio: number }) => ratio)

  it('opens in the studio in the format on show', () => {
    const canvases = Object.values(projects).map((project) => createProject(project).canvas)
    expect(canvases.map(({ width, height }) => Number((width / height).toFixed(4)))).toEqual(ratios)
  })

  it('is the same scene everywhere', () => {
    const { shots: [shot], ...rest } = PARCEL as ProjectInput & { shots: object[] }
    for (const { canvas, shots, ...project } of Object.values(projects)) {
      expect(project).toEqual({ ...rest, canvas: undefined })
      expect(shots![0].lighting).toEqual((shot as { lighting: object }).lighting)
    }
  })
})

describe('words that go to other lines', () => {
  it('never show both ways at once', () => {
    const relay = new Relay('two lines')
    relay.to('three lines', 1000)
    expect(relay.at(1000)).toEqual({ seen: 'two lines', share: 1 })
    expect(relay.at(1075)).toEqual({ seen: 'two lines', share: 0.5 })
    expect(relay.at(1225)).toEqual({ seen: 'three lines', share: 0.5 })
    expect(relay.at(5000)).toEqual({ seen: 'three lines', share: 1 })
  })

  it('turn round on the way without a jump', () => {
    const relay = new Relay('two lines')
    relay.to('three lines', 1000)
    relay.to('two lines', 1060)
    expect(relay.at(1060)).toEqual({ seen: 'two lines', share: expect.closeTo(0.6) })
    expect(relay.at(1090).share).toBeCloseTo(0.8)
    expect(relay.at(1500)).toEqual({ seen: 'two lines', share: 1 })
  })
})
