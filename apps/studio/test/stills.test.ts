import { createProject } from '@packshot/core'
import { expect, it, vi } from 'vitest'
import type { Engine } from '@/engine'

vi.mock('@/engine/export/pixels', () => ({ capture: async () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }) }))
vi.mock('@/engine/export/image', () => ({ encodeImage: async () => new Blob(['x']), EXTENSION: { png: 'png' }, MIME: { png: 'image/png' } }))
vi.mock('@/engine/export/session', async (load) => ({
  ...(await load<object>()),
  takeOver: (...args: unknown[]) => (args[3] as () => Promise<void>)(),
}))
vi.mock('@/engine/export/pacing', async (load) => ({
  ...(await load<object>()),
  stayAwake: (work: () => Promise<unknown>) => work(),
}))

const { exportStills, shotStills } = await import('@/engine/export/still')

it('asks for missing files once, so that the end still knows what the first pictures lack', async () => {
  const project = createProject({ shots: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] })
  const prepare = vi.fn(async () => {})
  const jobs = shotStills(project, { width: 1, height: 1 })
  await exportStills({ prepare, maxFrame: 8192 } as unknown as Engine, jobs, { format: 'png', name: 'All' })
  expect(prepare.mock.calls).toEqual(project.shots.map((shot, i) => [[shot], i === 0, undefined]))
})
