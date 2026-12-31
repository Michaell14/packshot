import type { Project } from '@packshot/core'
import { startFresh } from '@/lib/autosave'
import { report } from '@/lib/notices'
import { projectFromHash } from '@/lib/project-link'
import { useEditor } from '@/store/store'
import { standInWith } from './templates/arriving'

/** Opens projects from the address of the page: a template on the website, or a scene someone shared. */

const FAILED = 'That link could not be opened.'

function read(): Project | null {
  try {
    return projectFromHash(location.hash)
  } catch (error) {
    report(error, FAILED)
    clearAddress()
    return null
  }
}

function clearAddress() {
  history.replaceState(history.state, '', location.pathname + location.search)
}

let stopWatching = () => {}

/**
 * An untouched project is not stored, so its address stays and a reload brings it back.
 * From the first change on it lives in this browser, and the address would only undo that change.
 */
function keepUntilChanged(project: Project) {
  stopWatching = useEditor.subscribe((s) => {
    if (s.project === project) return
    stopWatching()
    clearAddress()
  })
}

async function follow() {
  const project = read()
  if (!project) return
  stopWatching()
  await startFresh(project)
  keepUntilChanged(project)
}

/** The website leaves the picture that somebody clicked. It stands in for the scene while the devices and the light load. */
function standIn() {
  try {
    const picture = JSON.parse(sessionStorage.getItem('packshot-arriving') ?? 'null')
    sessionStorage.removeItem('packshot-arriving')
    if (picture) standInWith(picture, () => {}, { known: true })
  } catch {
    // Without storage the frame stays empty for that moment.
  }
}

/** Shows the project the page was opened with, or `otherwise`, and follows the address from here on. */
export function openLinked(otherwise: () => Project): boolean {
  addEventListener('hashchange', () => follow().catch((error) => report(error, FAILED)))
  const project = read()
  useEditor.getState().replace(project ?? otherwise(), { history: false })
  if (!project) return false
  standIn()
  keepUntilChanged(project)
  return true
}
