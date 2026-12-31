import { dismiss, type Notice, type NoticeAction, notify, useNotices } from '@/lib/notices'
import { useEditor } from '@/store/store'

/**
 * Says what just happened and offers to undo it, or to take the next step, for as long as nothing else happens. While
 * `holds` still says yes after a change, such as a letter typed into new words, the next step stays on offer.
 */
export function offerUndo(id: string, text: string, next: NoticeAction[] = [], holds = () => false) {
  const { project } = useEditor.getState()
  const undo = { label: 'Undo', onSelect: () => useEditor.getState().undo() }
  let shown: Notice = { id, text, actions: [...next, undo], seconds: 10 }
  notify(shown)
  const stop = useEditor.subscribe((s) => {
    if (s.project === project) return
    const there = useNotices.getState().notices.includes(shown)
    if (!there || !holds()) {
      stop()
      if (there) dismiss(id, { used: true })
      return
    }
    // An undo would take back the change after it by now.
    if (shown.actions !== next) notify((shown = { ...shown, actions: next }))
  })
}
