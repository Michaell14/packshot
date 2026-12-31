import type { Project } from '@packshot/core'
import { useEffect } from 'react'
import { type EditorState, type Tool, currentShot, useEditor } from '@/store/store'
import { announce, useAnnouncement } from './announce'
import { describeAction, describeStep } from './describe'
import { usePanels } from './side-panels'
import { useLooking } from './viewport/alone'

const countKeys = (s: EditorState) => Object.values(currentShot(s).tracks).reduce((n, keys) => n + keys.length, 0)

const TOOLS: Record<Tool, string> = {
  orbit: 'Orbit. Arrows walk around the device.',
  focus: 'Set focus. Arrows move it.',
  areas: 'Focus areas. Add one with the button, then move it with the arrows.',
}

/** What changes somewhere else than where the focus is. */
function watch(now: EditorState, before: EditorState) {
  if (now.tool !== before.tool) announce(TOOLS[now.tool])
  if (now.mode !== before.mode) announce(now.mode === 'video' ? 'Video. The timeline is open.' : 'Image.')
  if (now.project === before.project) return
  if (now.project.id !== before.project.id) return announce(`${now.project.name || 'Untitled'} opened`)
  // An undo goes back to the last moment there was, a redo on to the next one.
  if (now.project === before.past.at(-1)?.project && now.past.length < before.past.length)
    return announce(`Undone: ${describeStep(now.project, before.project)}`)
  if (now.project === before.future[0]?.project && now.future.length < before.future.length)
    return announce(`Redone: ${describeStep(before.project, now.project)}`)
  const here = { shotId: before.shotId, layerId: before.selection.layerId }
  const did = describeAction(before.project, now.project, here)
  if (did) return announce(did)
  if (now.shotId !== before.shotId) return
  const by = countKeys(now) - countKeys(before)
  if (!by) return
  // Keyframes that a step writes after something else are part of that, as the way of the camera to a new area is.
  const start = now.past.at(-1)?.project ?? before.project
  // A film in another format has its moves planned anew, and the button with the focus says which format that is.
  if (!sameSize(start, now.project)) return
  const whole = describeAction(start, now.project, here)
  if (whole) return announce(whole)
  const [was, is] = [start, now.project].map((p) => p.shots.find((shot) => shot.id === now.shotId)?.motion.areas)
  // An area that only moved has its way there written again, with a keyframe more or less.
  if (was === is) announce(`${count(by)} ${by > 0 ? 'added' : 'removed'}`)
}

const sameSize = ({ canvas: a }: Project, { canvas: b }: Project) => a.width === b.width && a.height === b.height

const count = (by: number) => `${Math.abs(by)} ${Math.abs(by) === 1 ? 'keyframe' : 'keyframes'}`

const ALONE = 'Only the picture. Escape brings the rest back.'

/** Speaks what `announce` was given. It has to be on the page before there is something to say. */
export function Announcer() {
  const text = useAnnouncement((x) => x.text)
  useEffect(() => useEditor.subscribe(watch), [])
  // That they are gone is said by the notice that brings them back.
  useEffect(() => usePanels.subscribe(({ hidden }) => hidden || announce('The panels are back.')), [])
  useEffect(
    () =>
      useLooking.subscribe(({ alone }, before) => {
        if (alone !== before.alone) announce(alone ? ALONE : 'Everything is back.')
      }),
    [],
  )
  return (
    // Said twice, because an open dialog silences every region that does not have the attribute.
    <div className="sr-only" role="status" aria-live="polite">
      {text}
    </div>
  )
}
