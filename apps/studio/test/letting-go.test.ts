import { createProject } from '@packshot/core'
import { expect, it, vi } from 'vitest'
import type { Engine } from '@/engine'
import { unlessAborted } from '@/engine/export/pacing'
import { takeOver } from '@/engine/export/session'
import './no-page'

vi.stubGlobal('location', { origin: 'http://localhost' })
const { Engine: Real } = await import('@/engine/engine')
const { glowSize } = await import('@/engine/pipeline/pipeline')

const { shots } = createProject({ shots: [{ devices: [] }, { devices: [] }] })

/** An engine that is waiting for a file which never comes. */
function stuck() {
  const end = vi.fn()
  const cue = vi.fn()
  const engine = {
    offline: true,
    beginOffline: () => end,
    media: { retry() {}, cue, settled: () => new Promise(() => {}) },
    layers: { prepare: async () => {} },
    pipeline: { expect() {} },
    renderer: {},
    prepareStage: (shot: unknown) => ({ stage: { shaders: () => ({ finished: async () => {} }) }, frame: { shot } }),
    prepare: Real.prototype.prepare,
  }
  return { engine: engine as unknown as Engine, end, cue }
}

it('hands the engine to the next in line when an export is cancelled while it prepares', async () => {
  const { engine, end, cue } = stuck()
  const stop = new AbortController()
  const size = { width: 10, height: 10 }
  const first = takeOver(engine, size, stop.signal, () => engine.prepare(shots, true, stop.signal))
  const next = takeOver(engine, size, undefined, async () => 'made')
  await vi.waitFor(() => expect(cue).toHaveBeenCalledTimes(2))
  expect(end).not.toHaveBeenCalled()
  stop.abort()
  await expect(first).rejects.toThrow('abort')
  expect(await next).toBe('made')
  expect(end).toHaveBeenCalledTimes(2)
})

it('sets nothing up any more after that', async () => {
  const { engine, cue } = stuck()
  const stop = new AbortController()
  cue.mockImplementation(() => stop.abort())
  await expect(engine.prepare(shots, true, stop.signal)).rejects.toThrow('abort')
  await new Promise((ok) => setTimeout(ok, 20))
  expect(cue).toHaveBeenCalledOnce()
})

it('hears of what fails after nobody waits any more', async () => {
  const unheard = vi.fn()
  process.once('unhandledRejection', unheard)
  await expect(unlessAborted(Promise.reject(new Error('late')), AbortSignal.abort())).rejects.toThrow('abort')
  await new Promise((ok) => setTimeout(ok))
  expect(unheard).not.toHaveBeenCalled()
  process.off('unhandledRejection', unheard)
})

it('keeps the glow of a ribbon of a frame within what the graphics card can hold', () => {
  expect(glowSize({ width: 1920, height: 1080 }, 540, 8192)).toEqual([960, 540])
  expect(glowSize({ width: 1080, height: 1920 }, 270, 8192)).toEqual([152, 270])
  expect(glowSize({ width: 3000, height: 30 }, 540, 8192)).toEqual([8192, 82])
  expect(glowSize({ width: 8192, height: 1 }, 540, 4096)).toEqual([4096, 1])
})
