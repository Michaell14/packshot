import { createProject } from '@packshot/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import './no-page'
import { standInWith, useArriving } from '@/editor/templates/arriving'
import { emitFrame, firstPicture, pictureShown } from '@/editor/viewport/frames'
import { useEditor } from '@/store/store'

const picture = () => useArriving.getState().picture
const frame = (complete: boolean) => emitFrame({ ms: 1, samples: 1, complete })
const turnCamera = () => useEditor.getState().setValue('camera.yaw', useEditor.getState().project.shots[0].camera.yaw + 5)

describe('the picture that stands in for a scene', () => {
  const done = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    done.mockClear()
    useEditor.getState().replace(createProject())
  })
  afterEach(() => vi.useRealTimers())

  it('goes with the first complete frame', () => {
    standInWith('forest.webp', done)
    frame(false)
    expect(picture()).toBe('forest.webp')
    frame(true)
    expect([picture(), done.mock.calls.length]).toEqual([null, 1])
  })

  it('of a template goes as soon as somebody goes on', () => {
    standInWith('forest.webp', done)
    turnCamera()
    frame(true)
    expect([picture(), done.mock.calls.length]).toEqual([null, 0])
  })

  it('of a template does not wait for ever', () => {
    standInWith('forest.webp', done)
    vi.advanceTimersByTime(20_000)
    expect([picture(), done.mock.calls.length]).toEqual([null, 1])
  })

  it('from the website stays until there is a picture behind it, however long that takes', async () => {
    standInWith('forest.webp', done, { known: true })
    turnCamera()
    vi.advanceTimersByTime(60_000)
    expect(useArriving.getState()).toEqual({ picture: 'forest.webp', known: true })
    frame(true)
    pictureShown()
    await firstPicture
    expect(picture()).toBeNull()
  })

  it('from the website goes when another project opens', () => {
    standInWith('sea.webp', done, { known: true })
    useEditor.getState().replace(createProject())
    expect(picture()).toBeNull()
  })
})
