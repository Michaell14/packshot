import { createProject, createShot, Layer } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
const body = { closest: () => null }
vi.stubGlobal('document', { addEventListener: () => {}, body, documentElement: {} })
vi.stubGlobal('window', { addEventListener: () => {} })
vi.stubGlobal('navigator', { platform: 'Win32' })

const { useEditor, currentShot } = await import('@/store/store')
const { facing, pictureInWords } = await import('@/editor/viewport/in-words')
const { isForPicture, nudge, rollBy, slide, zoomBy } = await import('@/editor/viewport/nudge')

const words = Layer.parse({ id: 'w', type: 'text', text: 'Night shifts,\nsorted' })
const press = (key: string, more = {}) => ({ key, shiftKey: false, ...more }) as KeyboardEvent
const camera = () => currentShot(useEditor.getState()).camera

beforeEach(() => {
  const devices = [{ id: 'd', model: 'iphone-17-pro' }]
  useEditor.getState().replace(createProject({ shots: [createShot({ devices, layers: [words], camera: { yaw: -38, pitch: 0 } })] }))
})

describe('the picture in words', () => {
  it('says which way the camera looks', () => {
    expect([0, -38, 32, 360, 322, -190].map(facing)).toEqual([
      'Straight on',
      'Turned 38° left',
      'Turned 32° right',
      'Straight on',
      'Turned 38° left',
      'Turned 170° right',
    ])
  })

  it('names the devices, the view and the layers that can be seen', () => {
    expect(pictureInWords(useEditor.getState())).toMatch(/^iPhone 17 Pro, .+, turned 38° left, text Night shifts, sorted$/)
    useEditor.getState().setValue('layers.w.opacity', 0)
    useEditor.getState().setValue('camera.pitch', 20)
    expect(pictureInWords(useEditor.getState())).toMatch(/turned 38° left, 20° from above$/)
  })
})

describe('keys on the picture', () => {
  it('count on the picture, on the chosen layer and where nothing has the focus, and on no other button', () => {
    const el = (has: string[], matches = false) =>
      ({ closest: () => null, hasAttribute: (a: string) => has.includes(a), matches: () => matches }) as unknown as EventTarget
    expect(isForPicture(document.body)).toBe(true)
    expect(isForPicture(el(['data-picture']))).toBe(true)
    expect(isForPicture(el([], true))).toBe(true)
    expect(isForPicture(el([]))).toBe(false)
  })

  it('turn, slide, zoom and roll the camera', () => {
    nudge(press('ArrowRight'))
    expect(camera().yaw).toBeLessThan(-38)
    nudge(press('ArrowUp', { shiftKey: true }))
    expect(camera().pitch).toBeLessThan(-5)
    const { panX, zoom } = camera()
    slide(press('ArrowRight'))
    expect(camera().panX).not.toBe(panX)
    zoomBy(1)
    expect(camera().zoom).toBeCloseTo(zoom * 1.1, 4)
    rollBy(-10)
    expect(camera().roll).toBe(-10)
  })

  it('move the chosen layer instead', () => {
    useEditor.getState().select({ layerId: 'w' })
    const before = currentShot(useEditor.getState()).layers[0]
    nudge(press('ArrowRight', { shiftKey: true }))
    const after = currentShot(useEditor.getState()).layers[0]
    expect((after.x - before.x) * useEditor.getState().project.canvas.width).toBeCloseTo(10, 1)
    expect(camera().yaw).toBe(-38)
  })
})
