import { type Shot, setPath } from '@packshot/core'
import { getEngine } from '@/store/engine'
import { localTime, projectWith, useEditor } from '@/store/store'
import { useLooking } from './alone'

/**
 * Shows the shot with a change nobody has decided on yet, until the returned
 * function is called. Only the engine and the plan get to see it. The project,
 * its undo steps and what is saved know nothing of it.
 */
export function tryOut(change: (shot: Shot) => Shot | void): () => void {
  const state = useEditor.getState()
  const project = projectWith(change)
  const shot = project.shots.find((x) => x.id === state.shotId)
  if (project === state.project || !shot) return () => {}
  getEngine()?.setProject(project)
  useLooking.setState({ trial: { shot, time: localTime(state) } })
  return () => {
    useLooking.setState({ trial: null })
    getEngine()?.setProject(useEditor.getState().project)
  }
}

/** The same for one field, the way `setValue` would leave it. */
export const tryValue = (path: string, value: unknown) => tryOut((shot) => setPath(shot, path, value))
