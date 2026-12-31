import { fontEpoch, retryFonts } from '@/engine/layers/fonts'
import { fontNotes, missingFonts } from '@/lib/missing-fonts'
import { mediaNotes, missingMedia } from '@/lib/missing-media'
import { dismiss, notify } from '@/lib/notices'
import { getEngine } from '@/store/engine'
import { useEditor } from '@/store/store'
import { onFrame } from '../viewport/frames'

interface Watched {
  id: string
  /** Names of what did not download. Null while nothing can have changed. */
  failed(): string[] | null
  say(names: string[]): string[]
  again(): unknown
}

/** Says when something did not download, and asks for it again once the computer is back online. */
function watch({ id, failed, say, again }: Watched): () => void {
  let told = ''
  const retry = () => {
    told = ''
    dismiss(id)
    void again()
  }
  const stop = onFrame(() => {
    const names = failed()
    // Once is enough while nothing changed. Somebody may have closed the notice.
    if (!names || String(names) === told) return
    told = String(names)
    if (!names.length) return dismiss(id)
    notify({ id, text: say(names).join(' '), seconds: 0, actions: [{ label: 'Try again', onSelect: retry }] })
  })
  addEventListener('online', retry)
  return () => {
    stop()
    removeEventListener('online', retry)
  }
}

const shots = () => useEditor.getState().project.shots

export function watchFonts(): () => void {
  let seen = fontEpoch()
  return watch({
    id: 'fonts',
    failed() {
      if (seen === fontEpoch()) return null
      seen = fontEpoch()
      return missingFonts(shots()).failed
    },
    say: (failed) => fontNotes({ failed, absent: [] }),
    again: retryFonts,
  })
}

/** Files that were never stored in this browser are named when the project opens, see `tellMissing`. */
export const watchMedia = () =>
  watch({
    id: 'media',
    failed: () => missingMedia(shots()).flatMap((a) => (a.src ? [a.name] : [])),
    say: mediaNotes,
    again: () => getEngine()?.retryMedia(),
  })
