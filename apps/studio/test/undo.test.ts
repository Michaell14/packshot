import './no-page'
import { type Project, createProject, totalDuration } from '@packshot/core'
import { expect, it, vi } from 'vitest'
import type { Step as Drag } from '@/store/step'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('window', { addEventListener: () => {} })
vi.stubGlobal('document', { ...document, documentElement: { addEventListener: () => {} }, addEventListener: () => {} })
vi.stubGlobal('requestAnimationFrame', () => 1)
vi.stubGlobal('cancelAnimationFrame', () => {})

const { currentShot, useEditor } = await import('@/store/store')
const { Step } = await import('@/store/step')
const { addShot, canSplit, deleteShot, duplicateShot, moveShot, splitAtPlayhead } = await import('@/editor/shots/actions')
const { allKeys, copyKeys, deleteKeys, nudgeKeys, pasteKeys, select } = await import('@/editor/timeline/keys')

/** Work in no particular order, and then all of it undone and done again. The same work in every run. */

type Random = () => number

const random = (seed: number): Random => {
  let a = Math.imul(seed + 1, 2654435761)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}
const pick = <T>(r: Random, list: readonly T[]) => list[Math.floor(r() * list.length)]

const s = () => useEditor.getState()
const FIELDS = ['camera.yaw', 'camera.zoom', 'camera.panX', 'lighting.brightness', 'effects.exposure']
let step: Drag | null = null

const WORK: Record<string, (r: Random) => void> = {
  value: (r) => s().setValue(pick(r, FIELDS), r()),
  record: () => s().setAutoKey(!s().autoKey),
  mode: (r) => s().setMode(pick(r, ['image', 'video'])),
  playhead: (r) => s().setTime(r() * totalDuration(s().project)),
  key: (r) => s().toggleKey(pick(r, FIELDS)),
  shot: (r) => s().selectShot(pick(r, s().project.shots).id),
  add: () => addShot(),
  duplicate: () => duplicateShot(),
  remove: () => deleteShot(),
  move: (r) => moveShot(pick(r, s().project.shots).id, Math.floor(r() * s().project.shots.length)),
  split: () => canSplit(s()) && splitAtPlayhead(),
  layer: () => s().shot((x) => void x.layers.pop()),
  device: () => s().shot((x) => void (x.devices.length > 1 && x.devices.shift())),
  nudge: (r) => {
    select(allKeys(currentShot(s())))
    nudgeKeys(r() - 0.5)
  },
  'delete keys': (r) => deleteKeys([...allKeys(currentShot(s()))].filter(() => r() < 0.3)),
  copy: () => copyKeys(allKeys(currentShot(s()))),
  paste: () => pasteKeys(),
  'begin a drag': () => {
    step?.end()
    step = new Step()
  },
  drag: (r) => step?.set({ [pick(r, FIELDS)]: r() }),
  'drag an edge': (r) =>
    step?.commit((p) => {
      pick(r, p.shots).duration = 0.5 + r() * 5
    }),
  'give a drag up': () => {
    step?.cancel()
    step = null
  },
  undo: () => s().undo(),
  redo: () => s().redo(),
}

const start = () =>
  createProject({
    shots: [
      { id: 'one', duration: 4, devices: [{ id: 'a' }, { id: 'b' }], layers: [{ id: 'w', type: 'text', text: 'Hi' }] },
      { id: 'two', duration: 2, devices: [{ id: 'c' }] },
    ],
  })

/** What is chosen is there, and the playhead is in the film. */
function expectWhole(said: string) {
  const { project, shotId, selection, time } = s()
  const shot = project.shots.find((x) => x.id === shotId)
  expect(shot, said).toBeDefined()
  if (selection.deviceId) expect(shot!.devices.map((d) => d.id), said).toContain(selection.deviceId)
  if (selection.layerId) expect(shot!.layers.map((l) => l.id), said).toContain(selection.layerId)
  expect(time, said).toBeLessThanOrEqual(totalDuration(project) + 1e-9)
  // Numbers that are none become null in a file.
  expect(JSON.stringify(project), said).not.toMatch(/"(t|v|yaw|zoom|panX|duration)":null/)
}

it('takes back whatever was done, step by step, and does it again', () => {
  for (let seed = 0; seed < 40; seed++) {
    const r = random(seed)
    s().replace(start(), { history: false })
    step = null
    const log: string[] = []
    for (let i = 0; i < 40; i++) {
      log.push(pick(r, Object.keys(WORK)))
      WORK[log.at(-1)!](r)
      expectWhole(`session ${seed}: ${log.join(', ')}`)
    }
    while (s().future.length) s().redo()
    const seen: Project[] = [s().project]
    while (s().past.length) {
      s().undo()
      expectWhole(`session ${seed}, undone ${seen.length} times`)
      seen.push(s().project)
    }
    for (const project of seen.reverse().slice(1)) {
      s().redo()
      expect(s().project === project, `session ${seed}, done again`).toBe(true)
    }
    expect(s().future).toHaveLength(0)
  }
})
