import { type NoticeAction, dismiss, notify, useNotices } from './notices'

/**
 * The one warning about work this browser does not keep, whether it is the
 * project or a file in it, with the way out right on it.
 */

const ID = 'save'

export const FULL = 'Browser storage is full, so your latest work is not kept. Save a project file, or delete projects you no longer need.'

/** Milliseconds a warning somebody has closed stays closed. Every change would bring it back otherwise. */
const HEARD = 120_000

let saveFile: (() => void) | undefined
let last = { text: '', at: Number.NEGATIVE_INFINITY }

/** Says how to save a project file, which is for whoever knows about dialogs and downloads. */
export const setSaveFile = (save: typeof saveFile) => void (saveFile = save)

export const saveFileAction = (): NoticeAction[] => (saveFile ? [{ label: 'Save file', onSelect: saveFile }] : [])

export function warnUnsaved(text: string) {
  const shown = useNotices.getState().notices.some((n) => n.id === ID)
  if (last.text === text && (shown || Date.now() - last.at < HEARD)) return
  last = { text, at: Date.now() }
  notify({ id: ID, text, actions: saveFileAction(), seconds: 0 })
}

/** Everything is stored again. */
export function allKept() {
  last = { text: '', at: Number.NEGATIVE_INFINITY }
  dismiss(ID)
}
