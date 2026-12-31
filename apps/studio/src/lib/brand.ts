import { create } from 'zustand'
import { storage } from './storage'

/** What a person uses again and again, whatever project is open. Kept in this browser. */

const COLOURS = 'colours'
/** Four rows in the picker. */
export const MOST_COLOURS = 32

function read(): string[] {
  try {
    const list: unknown = JSON.parse(storage.get(COLOURS) ?? '[]')
    if (!Array.isArray(list)) return []
    return [...new Set(list.filter((c) => /^#[0-9a-f]{6}$/.test(c)))].slice(0, MOST_COLOURS)
  } catch {
    return []
  }
}

/** Colours the person saved, in the order they did. */
export const useSavedColours = create<{ colours: string[] }>()(() => ({ colours: read() }))

const sync = () => useSavedColours.setState({ colours: read() })

/** Puts a colour with the saved ones, or takes it away when it is there. */
export function toggleColour(hex: string) {
  // Another tab may have changed them since.
  const colours = read()
  const next = colours.includes(hex) ? colours.filter((c) => c !== hex) : [...colours, hex]
  storage.set(COLOURS, JSON.stringify(next.slice(0, MOST_COLOURS)))
  useSavedColours.setState({ colours: next })
}

globalThis.addEventListener?.('storage', (e) => {
  if (e.key === `packshot:${COLOURS}`) sync()
})
