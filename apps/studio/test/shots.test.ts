import { createProject } from '@packshot/core'
import { beforeEach, describe, expect, it } from 'vitest'
import { addShot, deleteShot, duplicateShot, moveShot, renameShot, splitAtPlayhead } from '@/editor/shots/actions'
import { currentShot, useEditor } from '@/store/store'

const s = () => useEditor.getState()
const names = () => s().project.shots.map((x) => x.name)
const id = (name: string) => s().project.shots.find((x) => x.name === name)!.id

beforeEach(() => {
  const shots = ['A', 'B', 'C'].map((name) => ({ name, duration: 2, tracks: { 'camera.yaw': [{ t: 0, v: 5 }] } }))
  s().replace(createProject({ shots }), { history: false })
})

describe('whole shots', () => {
  it('are added in the look of the current one, without its animation', () => {
    s().selectShot(id('B'))
    addShot()
    expect(names()).toEqual(['A', 'B', 'Shot 3', 'C'])
    expect(currentShot(s())).toMatchObject({ name: 'Shot 3', tracks: {} })
  })

  it('count up in the order of the film as long as nobody names them, in one step', () => {
    s().replace(createProject({ shots: [{ duration: 4 }, { name: 'Outro' }] }), { history: false })
    s().setTime(2)
    splitAtPlayhead()
    s().setTime(3)
    splitAtPlayhead()
    expect(names()).toEqual(['Shot 1', 'Shot 2', 'Shot 3', 'Outro'])
    expect(currentShot(s()).name).toBe('Shot 3')
    duplicateShot(id('Shot 1'))
    expect(names()).toEqual(['Shot 1', 'Shot 2', 'Shot 3', 'Shot 4', 'Outro'])
    moveShot(id('Outro'), 0)
    expect(names()).toEqual(['Outro', 'Shot 2', 'Shot 3', 'Shot 4', 'Shot 5'])
    deleteShot(id('Shot 3'))
    expect(names()).toEqual(['Outro', 'Shot 2', 'Shot 3', 'Shot 4'])
    s().undo()
    expect(names()).toEqual(['Outro', 'Shot 2', 'Shot 3', 'Shot 4', 'Shot 5'])
  })

  it('are duplicated with everything', () => {
    duplicateShot(id('C'))
    expect(names()).toEqual(['A', 'B', 'C', 'C copy'])
    expect(Object.keys(currentShot(s()).tracks)).toEqual(['camera.yaw'])
  })

  it('are deleted, and the one that takes the place is next', () => {
    s().selectShot(id('B'))
    deleteShot()
    expect([names(), currentShot(s()).name]).toEqual([['A', 'C'], 'C'])
    deleteShot(id('A'))
    expect([names(), currentShot(s()).name]).toEqual([['C'], 'C'])
    deleteShot()
    expect(names()).toEqual(['C'])
    s().undo()
    s().undo()
    expect(names()).toEqual(['A', 'B', 'C'])
  })

  it('are moved within the project only', () => {
    moveShot(id('A'), 2)
    expect(names()).toEqual(['B', 'C', 'A'])
    moveShot(id('A'), 3)
    moveShot(id('B'), -1)
    expect(names()).toEqual(['B', 'C', 'A'])
  })

  it('are renamed, but never to nothing', () => {
    renameShot(id('A'), '  Hero ')
    renameShot(id('B'), '  ')
    expect(names()).toEqual(['Hero', 'B', 'C'])
  })

  it('are split at the playhead, unless that leaves a sliver', () => {
    s().setTime(0.1)
    splitAtPlayhead()
    expect(names()).toHaveLength(3)
    s().setTime(0.5)
    splitAtPlayhead()
    expect(s().project.shots.map((x) => x.duration)).toEqual([0.5, 1.5, 2, 2])
  })
})
