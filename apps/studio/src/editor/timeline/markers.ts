import { type EditorState, useEditor } from '@/store/store'
import { announce } from '../announce'
import { offerUndo } from '../offer-undo'
import { spokenTime } from './clock'
import { onFrameGrid } from './view'

/** Moments of the film that somebody marked, by hand or while it plays, to cut and move by where no beat does it. */

/** The markers there are apart from the one at the playhead. */
const others = ({ time, project }: EditorState) =>
  project.markers.filter((t) => Math.abs(t - onFrameGrid(time)) > 0.5 / project.canvas.fps)

export const isMarked = (state: EditorState) => others(state).length < state.project.markers.length

/** Marks the frame at the playhead, or takes the mark away that is there. */
export function toggleMarker() {
  const state = useEditor.getState()
  const { time, playing, project, commit } = state
  const at = onFrameGrid(time)
  const [there, rest] = [isMarked(state), others(state)]
  // A film that starts over comes past the same moment again, and nobody means to take a mark away then.
  if (there && playing) return
  commit((p) => {
    p.markers = there ? rest : [...rest, at].sort((a, b) => a - b)
  })
  announce(`Marker ${there ? 'removed' : 'set'} at ${spokenTime(at, project.canvas.fps)}`)
}

export function clearMarkers() {
  const { project, commit } = useEditor.getState()
  const { length } = project.markers
  if (!length) return announce('There are no markers')
  commit((p) => {
    p.markers = []
  })
  offerUndo('markers', length === 1 ? 'The marker is gone.' : `All ${length} markers are gone.`)
}
