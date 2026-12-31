import { type ShotInput, createProject, segments, totalDuration } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('window', { addEventListener: () => {} })
vi.stubGlobal('document', { documentElement: { addEventListener: () => {} }, addEventListener: () => {} })
vi.stubGlobal('requestAnimationFrame', () => 1)
vi.stubGlobal('cancelAnimationFrame', () => {})

const { useEditor } = await import('@/store/store')
const { useNotices } = await import('@/lib/notices')
const { describeStep } = await import('@/editor/describe')
const { isEverywhere, putCutsOnBeat, shareWithAllCuts } = await import('@/editor/timeline/cuts')
const { landmarks } = await import('@/editor/timeline/keys')
const { magnets } = await import('@/editor/timeline/magnets')
const { clearMarkers, isMarked, toggleMarker } = await import('@/editor/timeline/markers')
const { lengthAt } = await import('@/editor/timeline/ShotStrip')
const { useView } = await import('@/editor/timeline/view')

const s = () => useEditor.getState()
const said = () => useNotices.getState().notices.at(-1)?.text
const undone = () => describeStep(s().past.at(-1)!.project, s().project)

function film(shots: ShotInput[], song = true) {
  const assets = [{ id: 'song', kind: 'audio' as const, name: 'Song', duration: 60 }]
  const soundtrack = song ? { assetId: 'song', beat: { tempo: 120, at: 0, bar: 4 } } : null
  s().replace(createProject({ assets, shots, soundtrack }), { history: false })
}

beforeEach(() => {
  useNotices.setState({ notices: [] })
  // A hundred pixels a second, so a magnet reaches 0.07 seconds.
  useView.setState({ scale: 100 })
})

describe('all cuts at once', () => {
  it('get one transition in one step, and it says so', () => {
    film([{ id: 'a', duration: 3, transition: { type: 'fade', duration: 0.5 } }, { duration: 3 }, { duration: 3 }, { duration: 3 }])
    const before = totalDuration(s().project)
    expect(isEverywhere(s().project, s().project.shots[0])).toBe(false)
    shareWithAllCuts('a')
    expect(isEverywhere(s().project, s().project.shots[0])).toBe(true)
    expect(totalDuration(s().project)).toBeCloseTo(before)
    expect(said()).toBe('All 3 cuts have this transition now.')
    expect(s().past).toHaveLength(1)
    s().undo()
    expect(s().project.shots.map((x) => x.transition.type)).toEqual(['fade', 'cut', 'cut', 'cut'])
  })

  it('go to the beat in one step, and it says so', async () => {
    film([{ duration: 2.3 }, { duration: 2.6 }, { duration: 3.1 }])
    await putCutsOnBeat()
    expect(segments(s().project.shots).map((x) => x.start)).toEqual([0, 2, 5])
    expect(said()).toBe('Both cuts are on the beat now. The farthest one moved 0.3 s.')
    expect(s().past).toHaveLength(1)
    await putCutsOnBeat()
    expect(said()).toBe('Both cuts are on the beat already.')
    expect(s().past).toHaveLength(1)
  })
})

describe('markers', () => {
  beforeEach(() => film([{ duration: 2.4 }, { duration: 3 }], false))

  it('are set on the frame at the playhead, and taken away there', () => {
    s().setTime(1.3)
    toggleMarker()
    s().setTime(0.707)
    toggleMarker()
    expect(s().project.markers).toEqual([42 / 60, 1.3])
    expect(undone()).toBe('markers')
    s().setTime(1.3)
    expect(isMarked(s())).toBe(true)
    toggleMarker()
    expect(isMarked(s())).toBe(false)
    expect(s().project.markers).toEqual([42 / 60])
  })

  it('stay when the film passes them again', () => {
    s().setTime(1.3)
    toggleMarker()
    useEditor.setState({ playing: true })
    toggleMarker()
    useEditor.setState({ playing: false })
    expect(s().project.markers).toEqual([1.3])
  })

  it('go all at once, in one step', () => {
    s().commit((p) => void (p.markers = [1, 2, 3]))
    clearMarkers()
    expect(s().project.markers).toEqual([])
    expect(said()).toBe('All 3 markers are gone.')
    s().undo()
    expect(s().project.markers).toEqual([1, 2, 3])
  })

  it('pull the ends of shots, keyframes and the playhead', () => {
    s().commit((p) => void (p.markers = [2.77, 3.15]))
    const [first, second] = s().project.shots
    expect(lengthAt(first, 0, 'end', 0.35, { playhead: 0, recording: null, free: false }).length).toBe(2.77)
    // In the second shot, which starts at 2.4, next to its own whole seconds.
    const near = (t: number) => magnets(second, 2.4).some((m) => Math.abs(m - t) < 1e-6)
    expect([0.37, 0.75, 1, 2].every(near)).toBe(true)
    expect(near(0.6)).toBe(false)
    expect(landmarks()).toEqual(expect.arrayContaining([2.77, 3.15]))
  })
})
