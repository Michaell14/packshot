import { createProject } from '@packshot/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Engine } from '@/engine'
import type { FrameStats } from '@/editor/viewport/frames'

const capture = vi.hoisted(() => vi.fn())
vi.mock('@/engine/export/pixels', () => ({ capture }))
vi.mock('@/engine/export/session', () => ({ takeOver: (...args: unknown[]) => (args[3] as () => Promise<void>)() }))
vi.mock('@/editor/shots/small', () => ({ sheet: () => ({ canvas: {}, ctx: { putImageData() {} } }) }))
vi.stubGlobal('ImageData', class {})
vi.stubGlobal('document', { hidden: false })
vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout: (...a: Parameters<typeof setTimeout>) => setTimeout(...a) }))

const { whileIdle } = await import('@/editor/shots/idle')
const { emitFrame, REFINE } = await import('@/editor/viewport/frames')
const { setEngine } = await import('@/store/engine')
const { useEditor } = await import('@/store/store')

const prepare = vi.fn(async () => {})
const engineOf = (gl = { isContextLost: () => false }) =>
  ({ busy: false, prepare, renderer: { getContext: () => gl } }) as unknown as Engine
const settle = () => emitFrame({ samples: REFINE } as FrameStats)

let kept: string[]
let idle: ReturnType<typeof whileIdle>
beforeEach(() => {
  vi.useFakeTimers()
  capture.mockReset().mockResolvedValue({ data: [] })
  prepare.mockClear()
  kept = []
  useEditor.getState().replace(createProject({ shots: [{ id: 'a' }, { id: 'b' }] }))
  const next = ({ shots }: ReturnType<typeof createProject>) => {
    const shot = shots.find((s) => !kept.includes(s.id))
    return shot ? { shot, time: 0, keep: () => void kept.push(shot.id) } : null
  }
  idle = whileIdle(() => [10, 10], next)
})
afterEach(() => {
  idle.stop()
  setEngine(null)
  vi.useRealTimers()
})

it('draws every shot again after the graphics card was interrupted', async () => {
  let lost = false
  setEngine(engineOf({ isContextLost: () => lost }))
  settle()
  capture.mockImplementationOnce(async () => {
    lost = true
    throw new Error('The graphics card was interrupted')
  })
  idle.plan()
  await vi.advanceTimersByTimeAsync(5000)
  expect(capture).toHaveBeenCalledOnce()
  expect(kept).toEqual([])

  setEngine(engineOf())
  await vi.advanceTimersByTimeAsync(5000)
  // The new engine has not finished its own picture yet.
  expect(capture).toHaveBeenCalledOnce()
  settle()
  await vi.advanceTimersByTimeAsync(5000)
  expect(kept).toEqual(['a', 'b'])
})

it('leaves files alone that could not be loaded', async () => {
  setEngine(engineOf())
  settle()
  idle.plan()
  await vi.advanceTimersByTimeAsync(5000)
  const { shots } = useEditor.getState().project
  expect(prepare.mock.calls).toEqual(shots.map((shot) => [[shot], false, expect.any(AbortSignal)]))
})

it('does not try a shot again that cannot be drawn', async () => {
  setEngine(engineOf())
  settle()
  capture.mockRejectedValue(new Error('Its media is gone'))
  idle.plan()
  await vi.advanceTimersByTimeAsync(5000)
  expect(capture).toHaveBeenCalledOnce()
  expect(kept).toEqual([])
})
