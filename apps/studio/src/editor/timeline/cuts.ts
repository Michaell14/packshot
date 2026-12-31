import {
  type Project,
  type Shot,
  cutsOnBeat,
  endOnBar,
  everyCut,
  isPlanned,
  onBeatWords,
  shareTransition,
  totalDuration,
} from '@packshot/core'
import { notify } from '@/lib/notices'
import { useEditor } from '@/store/store'
import { offerUndo } from '../offer-undo'
import { handworkIn, measure, planned, queue } from '../overlays/motion'
import { seconds } from '../units'

/** What is done to all cuts of a film at once. */

/** Gives every cut the transition of one shot. */
export function shareWithAllCuts(shotId: string) {
  const { project, commit } = useEditor.getState()
  const next = shareTransition(project, shotId)
  commit((p) => {
    p.shots = next.shots
  })
  // A recording that has nothing left to show cannot last until the end of a transition.
  const lost = totalDuration(project) - totalDuration(next)
  const film = Math.abs(lost) < 0.05 ? '' : ` The film is ${seconds(Math.abs(lost))} ${lost > 0 ? 'shorter' : 'longer'}.`
  // Its middle comes later than the cut did.
  const off = !!cutsOnBeat(useEditor.getState().project)?.moved
  offerUndo(
    'cuts',
    `${everyCut(project.shots.length - 1, 'has', 'have')} this transition now.${film}`,
    off ? [{ label: 'Put them on the beat', onSelect: () => void putCutsOnBeat() }] : [],
  )
}

/** Whether every cut has the transition of one shot already. */
export function isEverywhere({ shots }: Pick<Project, 'shots'>, { transition }: Shot): boolean {
  const says = ({ type, duration, color }: Shot['transition']) => (type === 'cut' ? type : [type, duration, type === 'dip' && color].join())
  return shots.slice(0, -1).every((s) => says(s.transition) === says(transition))
}

/** Moves every cut to a beat of the music and says what came of it. */
export const putCutsOnBeat = () => queue(place)

async function place(): Promise<void> {
  const { project } = useEditor.getState()
  const placed = cutsOnBeat(project)
  if (!placed) return
  const shots: Shot[] = []
  for (const [i, shot] of placed.project.shots.entries()) shots.push(await plannedAgain(project.shots[i], shot))
  // Somebody may have gone on working meanwhile.
  if (useEditor.getState().project !== project) return place()
  const text = onBeatWords(placed)
  if (!placed.moved) return notify({ id: 'cuts', text })
  useEditor.getState().commit((p) => {
    p.shots = shots
  })
  offerUndo('cuts', text)
}

/** Gives the last shot a length with which the music can run on from the end of the film into its beginning. */
export const putEndOnBar = () => queue(placeEnd)

async function placeEnd(): Promise<void> {
  const { project } = useEditor.getState()
  const next = endOnBar(project)
  if (!next) return
  const last = await plannedAgain(project.shots.at(-1)!, next.shots.at(-1)!)
  if (useEditor.getState().project !== project) return placeEnd()
  useEditor.getState().commit((p) => {
    p.shots[p.shots.length - 1] = last
  })
  const by = totalDuration(next) - totalDuration(project)
  offerUndo('cuts', `The film is ${seconds(Math.abs(by))} ${by > 0 ? 'longer' : 'shorter'}, and its music runs on into the beginning.`)
}

/** A shot with its camera move planned for the length it has now. Where that cannot be done it is a little faster or slower. */
async function plannedAgain(before: Shot, shot: Shot): Promise<Shot> {
  if (shot === before || !isPlanned(shot)) return shot
  const handwork = await handworkIn(before)
  if (handwork === 'lost') return shot
  const measured = await measure(shot)
  return measured ? planned(shot, measured, undefined, handwork ?? undefined) : shot
}
