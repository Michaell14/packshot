import { expect, it } from 'vitest'
import { createProject, usedAssets } from '../src'

it('finds media wherever a project refers to it, shown or not', () => {
  const ids = ['screen', 'cover', 'replaced', 'backdrop', 'logo', 'music', 'old-music']
  const project = createProject({
    assets: ids.map((id) => ({ id, kind: id.includes('music') ? 'audio' : 'image' })),
    shots: [
      { devices: [{ visible: false, screen: { assetId: 'screen' }, screen2: { assetId: 'cover' } }] },
      {
        background: { type: 'color', image: { assetId: 'backdrop' } },
        layers: [
          { id: 'a', type: 'text' },
          { id: 'b', type: 'image', assetId: 'logo', visible: false },
        ],
      },
    ],
    soundtrack: { assetId: 'music' },
  })
  expect(usedAssets(project).map((a) => a.id)).toEqual(['screen', 'cover', 'backdrop', 'logo', 'music'])
})

it('takes the font files of a family along while a text is set in it', () => {
  const file = (id: string, family: string) => ({ id, kind: 'font' as const, name: id, font: { family } })
  const project = createProject({
    assets: [file('regular', 'Acme'), file('bold', 'Acme'), file('other', 'Tested once')],
    shots: [{ layers: [{ id: 'a', type: 'text', font: 'Acme' }] }],
  })
  expect(usedAssets(project).map((a) => a.id)).toEqual(['regular', 'bold'])
})
