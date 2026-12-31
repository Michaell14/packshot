import { create } from 'zustand'
import { useEditor } from '@/store/store'
import { whenShown } from '../intake/shown'
import { firstPicture } from '../viewport/frames'

interface Arriving {
  /** The picture that stands in for a scene while its devices and light load, or null. */
  picture: string | null
  /** Somebody has just seen it on the website, so here it has to look the same. */
  known: boolean
}

export const useArriving = create<Arriving>()(() => ({ picture: null, known: false }))

let callOff = () => {}

/** Shows `picture` until the project that is open now is on screen, then calls back, unless there is another one by then. */
export function standInWith(picture: string, done: () => void, { known = false } = {}) {
  callOff()
  const { project } = useEditor.getState()
  const stops: (() => void)[] = []
  const end = () => {
    for (const stop of stops.splice(0)) stop()
    callOff = () => {}
    useArriving.setState({ picture: null })
  }
  callOff = end
  useArriving.setState({ picture, known })
  // Whoever goes on before a template is there has seen enough of its stand-in. A page that has only just opened has no
  // other picture to show, so there it stays until the change is on screen too.
  const other = (now: typeof project) => (known ? now.id !== project.id : now !== project)
  stops.push(useEditor.subscribe((s) => other(s.project) && end()))
  const wait = () => {
    if (callOff !== end) return
    stops.push(
      whenShown(() => {
        end()
        done()
      }),
    )
  }
  // The patience of whoever waits is for a picture that is late, and must not end in an empty frame.
  if (known) void firstPicture.then(wait)
  else wait()
}
