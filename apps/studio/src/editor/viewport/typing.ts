import { create } from 'zustand'
import { useEditor } from '@/store/store'

interface Typing {
  /** The text that has a caret on the picture. */
  id: string | null
  /** Where in the picture the caret goes, in fractions of it. Without a place all of the words are selected. */
  at?: { x: number; y: number }
}

export const useTyping = create<Typing>()(() => ({ id: null }))

/** Puts a caret into a text right where it stands. The field in the panel follows along. */
export function typeOnPicture(id: string, at?: Typing['at']) {
  const s = useEditor.getState()
  s.setPlaying(false)
  s.select({ layerId: id })
  useTyping.setState({ id, at }, true)
}

/** Whether a layer is being dragged. What floats beside it would only be in the way. */
export const useDragging = create<{ on: boolean }>()(() => ({ on: false }))

export const stopTyping = () => useTyping.setState({ id: null }, true)
