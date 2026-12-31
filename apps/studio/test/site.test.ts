import { readFileSync } from 'node:fs'
import { DEVICES, LINKS, type ProjectInput, SAMPLES, templateById } from '@packshot/core'
import { afterEach, describe, expect, it } from 'vitest'
import { fpsOptions, largestWidth, sizeLabel } from '@/editor/export/settings'
import { MIME } from '@/engine/export/image'
import { PARTS } from '../src/site/build/parts'
import { outlineOf, panelOf, rimOf } from '../src/site/reveal/phone'
import { type Camera, type Place, type Point, projection, through } from '../src/site/reveal/view'
import { SCREENSHOT } from '../src/site/shots/ask'
import { LINE_UP } from '../src/site/shots/line-up'
import { PARCEL } from '../src/site/shots/parcel'
import { REVEAL } from '../src/site/shots/reveal'
import { named } from '../src/site/wall/hang'
import { ALL, LANDING } from '../src/site/wall/landing'

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

describe('the front page of the website', () => {
  const wall = LANDING.wide.flatMap(({ block }) => named(block)).filter((id) => id !== ALL)
  const screensOf = ({ assets = [] }: ProjectInput) => assets.map(({ src }) => src!)
  /** The screens in each section that has a scene of its own. The first is there again at the end, without a screen. */
  const sections = [
    screensOf(REVEAL.wide),
    ['samples/plant-log.webp'],
    ['samples/field-mixer.webp'],
    screensOf(PARCEL),
    screensOf(templateById('crown')!.project),
    [SCREENSHOT.src],
  ]
  /** The long sheet of paper is several pictures, but one section. */
  const sheet = LINE_UP.wide.flatMap(({ project }) => screensOf(project))
  const onWall = wall.map((id) => screensOf(templateById(id)!.project))

  it('shows no screen in more than two pictures', () => {
    const times = new Map<string, number>()
    for (const src of [...sections, sheet, ...onWall].flatMap((screens) => [...new Set(screens)])) {
      const { id, of = id } = SAMPLES.find((s) => s.src === src)!
      times.set(of, (times.get(of) ?? 0) + 1)
    }
    expect([...times].filter(([, n]) => n > 2)).toEqual([])
  })

  it('does not hang on the wall what has a section of its own', () => {
    expect(onWall.flat().filter((src) => sections.flat().includes(src))).toEqual([])
  })

  it('has every device on the long sheet of paper, once', () => {
    const all = DEVICES.filter(({ id, family }) => family !== 'flat' || id === 'tv').map(({ id }) => id)
    for (const stretches of Object.values(LINE_UP)) {
      const there = stretches.flatMap(({ project }) => project.shots![0].devices!.map(({ model }) => model))
      expect(there.toSorted()).toEqual(all.toSorted())
    }
  })

  it('says of files what the editor can write', () => {
    const words = page.match(/<p class="formats-files">([^<]+)/)![1]
    for (const format of Object.keys(MIME)) expect(words).toMatch(new RegExp(`\\b${format}\\b`, 'i'))
    expect(words).toContain(`${largestWidth({ width: 1, height: 1 }).toLocaleString('en')} pixels a side`)
    expect(words).toContain(`${sizeLabel({ width: 1920, height: 1080 }, '2160')} at ${fpsOptions('mp4').at(-1)} frames a second`)
  })
})

describe('the way to an AI tool', () => {
  const { mcpPublished } = LINKS
  afterEach(() => {
    LINKS.mcpPublished = mcpPublished
  })
  const ask = () => PARTS.ask({ root: './', name: 'landing', title: '', description: '' })

  it('is a button in the studio until there is a command to copy', () => {
    LINKS.mcpPublished = false
    expect(ask()).toContain('press Connect AI')
    LINKS.mcpPublished = true
    expect(ask()).toContain('claude mcp add packshot')
  })
})

describe('the phone in the opening, as the camera sees it', () => {
  /** In metres, turned a little to the side, two metres away from a lens in the middle of the picture. */
  const turn = 0.3
  const corner = (x: number, y: number): Place => [x * Math.cos(turn), y, x * Math.sin(turn)]
  const [w, h] = [0.07185 / 2, 0.15001 / 2]
  const body = [corner(-w, h), corner(w, h), corner(w, -h), corner(-w, -h)]
  const camera: Camera = [10, 0, 0.5, 1, 0, -10, 0.5, 1, 0, 0, 1, 2]
  const seen = body.map(through(camera))
  const inside = ([x, y]: Point, outline: Point[]) =>
    outline.every(([ax, ay], i) => {
      const [bx, by] = outline[(i + 1) % outline.length]
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= -1e-9
    })

  it('has a picture spread from corner to corner', () => {
    const [across, down, away] = projection(seen)
    const at = (u: number, v: number) => {
      const [x, y, z] = [across, down, away].map(([a, b, c]) => a * u + b * v + c)
      return [x / z, y / z]
    }
    ;[at(0, 0), at(1, 0), at(1, 1), at(0, 1)].forEach(([x, y], i) => {
      expect(x).toBeCloseTo(seen[i][0], 9)
      expect(y).toBeCloseTo(seen[i][1], 9)
    })
    // The middle of the picture lies on the middle of the phone, and that is not the middle of what is seen of it.
    const [x, y] = through(camera)([0, 0, 0])
    expect(at(0.5, 0.5)[0]).toBeCloseTo(x, 9)
    expect(at(0.5, 0.5)[1]).toBeCloseTo(y, 9)
  })

  it('has an outline with all of the phone inside, and a line further out around that', () => {
    const track = { cameras: [camera], body }
    const [metal, line] = [outlineOf(track, 0), outlineOf(track, 1.2)]
    for (const p of [...rimOf(seen), ...metal]) expect(inside(p, line)).toBe(true)
    // The corners of the panel are square here, those of the phone are round.
    const [[left, top], [right], [, foot]] = panelOf(seen)
    for (const p of [[(left + right) / 2, top], [left, (top + foot) / 2]] as Point[]) expect(inside(p, metal)).toBe(true)
  })
})

describe('links from the website to the repository', () => {
  const { repository } = LINKS
  afterEach(() => {
    LINKS.repository = repository
  })
  const page = { root: './', name: 'landing', title: '', description: '' } as const
  const linksOf = (html: string) => [...html.matchAll(/<a[^>]* href="([^"]*)"[^>]*>/g)].map(([, href]) => href)
  const links = () => ['header', 'footer', 'ask'].flatMap((part) => linksOf(PARTS[part](page)))

  it('has none before the repository has an address', () => {
    LINKS.repository = ''
    expect(links().filter((href) => !/^(#|\.\/)/.test(href))).toEqual([])
  })

  it('has the source, the guide, the way to connect an AI tool and the issues', () => {
    LINKS.repository = 'https://code.example/packshot'
    const files = `${LINKS.repository}/blob/main`
    expect(new Set(links().filter((href) => href.startsWith(LINKS.repository)))).toEqual(
      new Set([
        LINKS.repository,
        `${files}/docs/GUIDE.md`,
        `${files}/packages/mcp/README.md`,
        `${LINKS.repository}/issues`,
        `${files}/packages/mcp/README.md#set-up`,
      ]),
    )
  })
})
