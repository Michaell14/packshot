import { TEMPLATES, createProject } from '@packshot/core'
import { deflateSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { privateFiles, projectFromHash, projectHash, projectLink } from '@/lib/project-link'

const link = (text: string) =>
  `#project=${Buffer.from(deflateSync(strToU8(text))).toString('base64url')}`

describe('addresses that open a project', () => {
  it('survives a round trip under a new id', () => {
    const project = createProject({ name: 'Zürich ✓', shots: [{ devices: [{ id: 'd1' }] }] })
    const opened = projectFromHash(projectHash(project))!
    expect(opened.id).not.toBe(project.id)
    expect({ ...opened, id: project.id }).toEqual(project)
  })

  it('opens every template', () => {
    for (const t of TEMPLATES)
      expect(projectFromHash(`#open=${t.id}`), t.id).toMatchObject({ name: 'Untitled', shots: Array.from(t.project.shots!, () => ({})) })
  })

  it('leaves other addresses alone', () => {
    for (const hash of ['', '#', '#connect=1234.abc', '#opens=x', 'open=x']) expect(projectFromHash(hash)).toBeNull()
  })

  it('drops media that does not ship with the app', () => {
    const assets = [
      { id: 'a', kind: 'image', name: 'a', src: 'https://example.com/pixel.png' },
      { id: 'b', kind: 'image', name: 'b', src: 'samples/tide-chart.webp' },
    ]
    const opened = projectFromHash(link(JSON.stringify({ ...createProject({}), assets })))!
    expect(opened.assets.map((a) => a.src)).toEqual([undefined, 'samples/tide-chart.webp'])
  })

  it('calls a sample by its title, whatever file the link names', () => {
    const [LETTER, title] = [{ id: 'letter', kind: 'image', src: 'samples/spending-letter.webp' }, 'Spending letter']
    const assets = [{ ...LETTER, name: 'spending-letter.webp' }, { ...LETTER, id: 'unnamed' }]
    const opened = projectFromHash(link(JSON.stringify({ ...createProject({}), assets })))!
    expect(opened.assets.map((a) => a.name)).toEqual([title, title])
  })

  it('says nothing about media that was replaced', () => {
    const hash = projectHash(createProject({ assets: [{ id: 'a', kind: 'image', name: 'customer-names.png' }] }))
    expect(projectFromHash(hash)?.assets).toEqual([])
  })

  it('names the files that would be missing, and only those', () => {
    const project = createProject({
      assets: [
        { id: 'mine', kind: 'image', name: 'home.png' },
        { id: 'sample', kind: 'image', name: 'Tide chart', src: 'samples/tide-chart.webp' },
        { id: 'gone', kind: 'image', name: 'replaced.png' },
        { id: 'font', kind: 'font', name: 'Acme.ttf', font: { family: 'Acme' } },
      ],
      shots: [
        {
          devices: [{ screen: { assetId: 'mine' } }, { screen: { assetId: 'sample' } }],
          layers: [{ id: 't', type: 'text', font: 'Acme' }],
        },
      ],
    })
    expect(privateFiles(project).map((a) => a.name)).toEqual(['home.png', 'Acme.ttf'])
  })

  it('is an address of the editor without what else was in it', () => {
    const project = createProject({ name: 'Linked' })
    const address = projectLink(project, 'https://example.org/editor/?from=mail#open=paper')
    expect(address).toBe(`https://example.org/editor/${projectHash(project)}`)
    const long = createProject({
      shots: [{ layers: [{ id: 't', type: 'text', text: Array.from({ length: 9e5 }, () => Math.random().toString(36)[4]).join('') }] }],
    })
    expect(() => projectLink(long, 'https://example.org/')).toThrow('too large for a link')
  })

  it('explains links it cannot read', () => {
    const whole = projectHash(createProject({}))
    for (const hash of ['#project=', '#project=%%%', whole.slice(0, -40), link('[]'), link('no json')])
      expect(() => projectFromHash(hash)).toThrow('damaged')
    expect(() => projectFromHash('#open=nothing')).toThrow('not in this version')
  })

  it('stops before a small link unpacks into something huge', () => {
    const bomb = link(' '.repeat(50_000_000))
    expect(bomb.length).toBeLessThan(400_000)
    expect(() => projectFromHash(bomb)).toThrow('more than Packshot can open')
  })
})
