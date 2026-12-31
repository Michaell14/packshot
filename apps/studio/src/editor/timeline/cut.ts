import { type Project, type Shot, cutMoves, fitMoves, isMotionPath, isPlanned, isTimed } from '@packshot/core'
import { useEditor } from '@/store/store'
import { offerUndo } from '../offer-undo'
import { updateMotion } from '../overlays/motion'
import { seconds, unitOf } from '../units'
import { trackName } from './names'
import { fitted, leftOut, roundCut } from './recording'

/** "The turn" at some value, "The camera move" or "Several moves", for what is cut off. */
function movesIn(shot: Shot, cut: ReturnType<typeof cutMoves>): { what: string; where: string } {
  const [{ path, at }] = cut
  const names = cut.map((c) => trackName(shot, c.path))
  if (cut.length === 1) {
    const unit = unitOf(path, shot)
    return { what: `The ${names[0].field} is`, where: typeof at === 'number' && unit ? ` at ${unit(at)}` : '' }
  }
  const one = names.every((n) => n.group === names[0].group)
  return { what: one && names[0].group === 'camera' ? 'The camera move is' : 'Several moves are', where: '' }
}

/** Says when a shot lost more of its recording or its moves than it left out `before`, and offers to make them fit. */
export function tellCut(before: Project, id: string) {
  const { project } = useEditor.getState()
  const [was, shot] = [before, project].map((p) => p.shots.find((x) => x.id === id))
  if (!was || !shot) return
  const lost = leftOut(project, shot)
  const recording = lost > leftOut(before, was) + 0.01
  const moves = cutMoves(shot)
  const moving = moves.length > cutMoves(was).length
  if (!recording && !moving) return
  const faster = recording ? fitted(project, shot) : shot
  const planned = isPlanned(shot) && moves.some((m) => isMotionPath(m.path))
  const fit = () => {
    const next = moving ? fitMoves(faster!) : faster!
    const { devices, motion, tracks, compositions } = next
    // The camera is at the areas when they have something to show, so its way there changes too.
    if (planned || isTimed(motion.areas))
      return void updateMotion((s) => void Object.assign(s, { devices, motion, tracks, compositions }), { shotId: id })
    useEditor.getState().commit((p) => {
      p.shots[p.shots.findIndex((x) => x.id === id)] = next
    })
  }
  const { what, where } = moving ? movesIn(shot, moves) : { what: '', where: '' }
  const end = `The last ${seconds(roundCut(lost))} of the recording`
  const text = !recording ? `${what} cut off${where}.` : moving ? `${end} and the end of the moves are cut off.` : `${end} are cut off.`
  offerUndo('recording-cut', text, faster ? [{ label: `Fit it into ${seconds(shot.duration)}`, onSelect: fit }] : [])
}
