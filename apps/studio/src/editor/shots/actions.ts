import { SHORTEST, type Shot, cloneShot, copyName, splitIn, withEndCard, withShots } from '@packshot/core'
import { currentShot, localTime, useEditor } from '@/store/store'
import { editText } from '../viewport/layer-box'

/** What people do with whole shots. The timeline and the strip under a still picture share it. */

const state = () => useEditor.getState()

/** Shots nobody named are called by their place, so all of them are looked at whenever one comes, goes or moves. */
const rearrange = (shots: Shot[]) => state().commit(() => withShots(state().project, shots))

function insertAfter(id: string, make: (shot: Shot, shots: Shot[]) => Shot) {
  const { shots } = state().project
  const index = shots.findIndex((x) => x.id === id)
  if (index < 0) return
  const next = make(shots[index], shots)
  rearrange(shots.toSpliced(index + 1, 0, next))
  state().selectShot(next.id)
}

/** A new shot starts from the look of this one, without its animation. */
export const addShot = () =>
  insertAfter(state().shotId, (shot, { length }) => {
    const compositions = shot.compositions.map((c) => ({ ...c, tracks: {} }))
    const copy = cloneShot({ ...shot, tracks: {}, compositions, motion: { ...shot.motion, areas: [] } })
    return { ...copy, name: `Shot ${length + 1}`, transition: { ...copy.transition, type: 'cut' } }
  })

/** Seconds after which an end card stands still. */
const SETTLED = 1.6

/** Ends the film with its name, ready to be typed over. */
export function addEndCard() {
  state().commit(() => withEndCard(state().project))
  const card = state().project.shots.at(-1)!
  state().selectShot(card.id)
  state().setTime(state().time - localTime(state()) + SETTLED, card.id)
  editText(card.layers.at(-1)!.id)
}

export const duplicateShot = (id = state().shotId) =>
  insertAfter(id, (shot, shots) => ({ ...cloneShot(shot), name: copyName(shot.name, shots) }))

export function deleteShot(id = state().shotId) {
  const { project, shotId, selectShot } = state()
  const index = project.shots.findIndex((x) => x.id === id)
  if (project.shots.length < 2 || index < 0) return
  rearrange(project.shots.toSpliced(index, 1))
  const { shots } = state().project
  selectShot(shots.some((x) => x.id === shotId) ? shotId : shots[Math.min(index, shots.length - 1)].id)
}

export function moveShot(id: string, to: number) {
  const { shots } = state().project
  const from = shots.findIndex((x) => x.id === id)
  if (from < 0 || from === to || to < 0 || to >= shots.length) return
  rearrange(shots.toSpliced(from, 1).toSpliced(to, 0, shots[from]))
  state().selectShot(id)
}

export function renameShot(id: string, name: string) {
  const next = name.trim()
  if (!next || next === state().project.shots.find((x) => x.id === id)?.name) return
  state().commit((p) => {
    const shot = p.shots.find((x) => x.id === id)
    if (shot) shot.name = next
  })
}

/** Whether both halves of the current shot would be long enough. */
export function canSplit(s: ReturnType<typeof state>): boolean {
  const t = localTime(s)
  return t >= SHORTEST && t <= currentShot(s).duration - SHORTEST
}

export function splitAtPlayhead() {
  const s = state()
  if (!canSplit(s)) return
  const { shots } = s.project
  const shot = currentShot(s)
  rearrange(splitIn(shots, shot, localTime(s)))
  state().selectShot(state().project.shots[shots.indexOf(shot) + 1].id)
}
