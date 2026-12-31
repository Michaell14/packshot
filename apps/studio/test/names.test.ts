import { DEVICES, createProject } from '@packshot/core'
import { expect, it } from 'vitest'
import { deviceName, deviceNote } from '@/editor/subject/names'

it('counts devices of the same model, and only those', () => {
  const [{ devices }] = createProject({
    shots: [{ devices: [{ model: 'iphone-17-pro' }, { model: 'ipad-pro-11' }, { model: 'iphone-17-pro' }] }],
  }).shots
  expect(devices.map((d) => deviceName(d, devices))).toEqual([
    'iPhone 17 Pro, 1 of 2',
    expect.not.stringContaining(' of '),
    'iPhone 17 Pro, 2 of 2',
  ])
})

it('tells every two models apart by their name or by what is written below it', () => {
  const labels = DEVICES.map((d) => `${d.name} ${deviceNote(d)}`)
  expect(new Set(labels).size).toBe(labels.length)
  expect(DEVICES.filter((d) => !deviceNote(d)).map((d) => d.id)).toEqual([])
  const note = (id: string) => deviceNote(DEVICES.find((d) => d.id === id)!)
  expect([note('iphone-17-pro'), note('iphone-17-pro-max')]).toEqual(['6.3 inch, 2025', '6.9 inch, 2025'])
})
