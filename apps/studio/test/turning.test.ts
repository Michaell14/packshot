import { Project, cropOf, shapeOf } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import './no-page'
import { chooseCrop, inFormat, layOutAgain, setCanvas } from '@/editor/formats'
import { KIT } from '@/editor/export/plan'
import { duplicateShot } from '@/editor/shots/actions'
import { starterProject } from '@/editor/starter'
import { currentShot, useEditor } from '@/store/store'

vi.hoisted(() => vi.stubGlobal('location', { origin: 'http://localhost' }))
// Letters are not measured without a page, and nothing plays here.
vi.mock('@/editor/overlays/motion', () => ({ measure: vi.fn(), planned: vi.fn(), queue: vi.fn() }))

const state = () => useEditor.getState()
const yaw = () => currentShot(state()).camera.yaw
const [WIDE, TALL] = [{ width: 1920, height: 1200 }, { width: 1080, height: 1920 }]

describe('a laptop in a tall frame', () => {
  const crop = () => cropOf(currentShot(state()), shapeOf(TALL))
  beforeEach(() => {
    const p = starterProject()
    const [shot] = p.shots
    const { screen } = shot.devices[0]
    const devices = [{ ...shot.devices[0], model: 'macbook-pro-14' as const, screen: { ...screen, assetId: null } }]
    state().replace({ ...p, shots: [{ ...shot, devices, layers: [], motion: { ...shot.motion, areas: [] }, tracks: {} }] })
    setCanvas(TALL)
  })

  it('is closer or whole with one action, which one undo takes back and the format remembers', () => {
    expect(crop()).toBe('closer')
    const { past } = state()
    chooseCrop('whole')
    expect(crop()).toBe('whole')
    expect(state().past).toHaveLength(past.length + 1)
    state().undo()
    expect(crop()).toBe('closer')
    state().redo()
    setCanvas(WIDE)
    setCanvas(TALL)
    expect(crop()).toBe('whole')
  })

  it('is drawn for another format either way without a change to the project', async () => {
    setCanvas(WIDE)
    const { project } = state()
    for (const as of ['closer', 'whole'] as const) {
      const { shots, canvas } = await inFormat(project, TALL, as)
      expect(cropOf(shots[0], shapeOf(canvas))).toBe(as)
    }
    expect(state().project).toBe(project)
  })
})

describe('the first picture everybody sees, in a tall frame', () => {
  let home = 0
  beforeEach(() => {
    state().replace(starterProject())
    home = yaw()
    setCanvas(TALL)
  })

  it('is seen from further round, and one step leads back', () => {
    expect(yaw()).toBeGreaterThan(home)
    state().undo()
    expect(yaw()).toBe(home)
    expect(currentShot(state()).compositions).toEqual([])
    state().redo()
    expect(yaw()).toBeGreaterThan(home)
    setCanvas(WIDE)
    expect(yaw()).toBe(home)
  })

  it('is turned for this frame alone, from the panel or the plan From above', () => {
    state().setValue('camera.yaw', 10)
    setCanvas(WIDE)
    expect(yaw()).toBe(home)
    state().setValue('camera.yaw', -20)
    setCanvas(TALL)
    expect(yaw()).toBe(10)
    layOutAgain()
    expect(yaw()).toBeGreaterThan(-20)
    expect(yaw()).not.toBe(10)
  })

  it('turns with the frame it was made in as long as nobody has', () => {
    const found = yaw() - home
    state().setValue('camera.panY', 0.2)
    setCanvas(WIDE)
    state().setValue('camera.yaw', home + 5)
    setCanvas(TALL)
    expect(yaw()).toBeCloseTo(home + 5 + found, 4)
    state().undo()
    state().undo()
    setCanvas(TALL)
    expect(yaw()).toBeCloseTo(home + found, 4)
  })

  it('goes with a copy of the shot', () => {
    state().setValue('camera.yaw', 10)
    duplicateShot()
    expect(yaw()).toBe(10)
    setCanvas(WIDE)
    expect(state().project.shots.map((s) => s.camera.yaw)).toEqual([home, home])
  })

  it('comes back from a file', () => {
    state().setValue('camera.yaw', 10)
    setCanvas(WIDE)
    state().replace(Project.parse(JSON.parse(JSON.stringify(state().project))))
    setCanvas(TALL)
    expect(yaw()).toBe(10)
  })

  it('is exported from the angle each size of the kit has', async () => {
    setCanvas(WIDE)
    const { project } = state()
    for (const size of KIT) {
      const { camera } = (await inFormat(project, size)).shots[0]
      if (shapeOf(size) < 0.7) expect(camera.yaw, size.name).toBeGreaterThan(home)
      if (shapeOf(size) > 1) expect(camera.yaw, size.name).toBe(home)
    }
    expect(state().project).toBe(project)
  })
})
