import { create } from 'zustand'

export const useAnnouncement = create<{ text: string }>()(() => ({ text: '' }))

/** Long enough for the reader to finish the key that was pressed, and for a held key to come to rest. */
const PAUSE = 350

let timer: ReturnType<typeof setTimeout> | undefined

/**
 * Tells people who listen instead of look what a key or button did, where the
 * focus alone does not say it. There is one voice, and only the last word counts.
 */
export function announce(text: string) {
  clearTimeout(timer)
  timer = setTimeout(() => {
    // The same words twice would not be read again.
    const again = useAnnouncement.getState().text === text
    useAnnouncement.setState({ text: again ? `${text}\u00a0` : text })
  }, PAUSE)
}
