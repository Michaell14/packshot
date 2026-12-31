import { type LookPart, LOOK_PARTS, SHARED_LOOK, applyLook, shapeOf } from '@packshot/core'
import { create } from 'zustand'
import { notify } from '@/lib/notices'
import { currentShot, localTime, useEditor } from '@/store/store'
import { offerUndo } from '../offer-undo'

/** Giving the look of one shot to the others. */

/** Which parts go along. Kept while the editor is open, because a series is made with one idea. */
export const useLookParts = create<{ parts: readonly LookPart[] }>()(() => ({ parts: SHARED_LOOK }))

export function toggleLookPart(part: LookPart, on: boolean) {
  useLookParts.setState(({ parts }) => ({ parts: LOOK_PARTS.filter((p) => (p === part ? on : parts.includes(p))) }))
}

/** Gives every other shot the look of the current one, as it is at the playhead. */
export function shareLook() {
  const s = useEditor.getState()
  const source = currentShot(s)
  const { parts } = useLookParts.getState()
  const at = { aspect: shapeOf(s.project.canvas), time: localTime(s) }
  const shots = s.project.shots.map((x) => (x === source ? x : applyLook(source, x, parts, at)))
  const changed = shots.filter((x, i) => x !== s.project.shots[i]).length
  if (!changed) {
    notify({ id: 'look', text: 'The other shots look like this already.', seconds: 5 })
    return
  }
  s.commit((p) => {
    p.shots = shots
  })
  offerUndo('look', changed === 1 ? 'The other shot has this look now.' : `${changed} other shots have this look now.`)
}
