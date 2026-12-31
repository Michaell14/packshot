import type { Project, Shot } from '@packshot/core'
import { keepPicture } from '@/lib/autosave'
import { currentShot, useEditor } from '@/store/store'
import { onFrame } from '../viewport/frames'
import { copyLive } from './small'

/** Samples that make a picture of this size look finished. */
const ENOUGH = 8
/** Milliseconds for a picture to be the last of several before the list of projects gets it. */
const SETTLE = 1500

/** The start of a film is often still empty. */
const isEmptyYet = (shot: Shot, time: number) => Object.keys(shot.tracks).length > 0 && time < shot.duration / 4

/** Gives the list of projects the first shot as it is seen on the canvas. Returns a function that stops it. */
export function watchProjectPicture(): () => void {
  let timer = 0
  let last: { project: string; of?: Shot; canvas?: Project['canvas'] } = { project: '' }
  const stop = onFrame(({ samples, complete }) => {
    // Without its screenshot it would be the picture of a dark screen.
    if (!complete) return
    const state = useEditor.getState()
    const { project, playing, time } = state
    const shot = currentShot(state)
    // The first picture is taken as it comes, because somebody may leave before there is a better one.
    const first = last.project !== project.id
    const good = !playing && shot === project.shots[0] && samples >= ENOUGH && !isEmptyYet(shot, time)
    if (!first && (!good || (last.of === shot && last.canvas === project.canvas))) return
    const canvas = copyLive(project)
    if (!canvas) return
    // The picture of a project that was left meanwhile is still wanted.
    if (!first) clearTimeout(timer)
    last = { project: project.id, of: good ? shot : undefined, canvas: project.canvas }
    timer = window.setTimeout(
      () => canvas.toBlob((blob) => blob && void keepPicture(project.id, blob, !good), 'image/webp', 0.86),
      SETTLE,
    )
  })
  return () => {
    clearTimeout(timer)
    stop()
  }
}
