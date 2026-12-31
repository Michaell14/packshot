import { TEMPLATES, createProject } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import './no-page'
import { pickedSize, setCanvas } from '@/editor/formats'
import { origin, weigh } from '@/editor/templates/actions'
import { mineOf, takenKey, takenScene, wholeKey } from '@/editor/templates/scenes'
import { useEditor } from '@/store/store'

vi.hoisted(() => vi.stubGlobal('location', { origin: 'http://localhost' }))
// Playing needs a page, and nothing plays here.
vi.mock('@/editor/overlays/motion', () => ({ measure: vi.fn(), planned: vi.fn(), queue: vi.fn() }))

const template = TEMPLATES.find((t) => t.id === 'leaf-shade')!
const own = createProject(template.project).canvas

const written = () =>
  createProject({
    canvas: { width: 1920, height: 1200 },
    shots: [{ layers: [{ id: 'h', type: 'text', text: 'Every receipt, sorted' }] }],
  } as never)

describe('the size of a whole template', () => {
  beforeEach(() => useEditor.getState().replace(written()))

  it('says what it changes the size to', () => {
    expect(pickedSize(origin())).toBeNull()
    const taken = weigh(template, origin())!
    expect(taken.size).toMatchObject({ width: own.width, height: own.height })
    expect(taken.kept).not.toContain('your size')
  })

  it('leaves a size alone that somebody chose', async () => {
    setCanvas({ width: 1080, height: 1350 })
    const taken = weigh(template, origin())!
    expect(taken.size).toBeNull()
    expect(taken.kept).toContain('your size')

    const mine = mineOf(origin())
    expect(takenKey(template, mine)).not.toBe(wholeKey(template, mine))
    const { project } = await takenScene(template, mine).scene()
    expect(project.canvas).toMatchObject({ width: 1080, height: 1350 })
    // Its own size is one click away, as it was made.
    expect(project.shots[0].compositions[0].aspect).toBeCloseTo(own.width / own.height, 3)
  })

  it('has nothing to say when the size is the same', () => {
    setCanvas(own)
    const { size, kept } = weigh(template, origin())!
    expect(size).toBeNull()
    expect(kept).not.toContain('your size')
  })

  it('forgets a choice that was undone', () => {
    setCanvas({ width: 1080, height: 1080 })
    useEditor.getState().undo()
    expect(pickedSize(origin())).toBeNull()
  })
})
