import { storage } from './storage'

/** Fonts on this computer. Chromium can list them once the person agrees. Everywhere else they are used by name. */

const SAMPLE = 'mmmwwwiiil10OQ@&'
const known = new Map<string, boolean>()

/** Whether a font of this name is installed. Browsers do not say so, but text set in it has another width then. */
export function isInstalled(family: string): boolean {
  const name = family.trim().replace(/["\\]|\p{Cc}/gu, '')
  if (!name) return false
  let found = known.get(name)
  if (found === undefined) {
    const ctx = document.createElement('canvas').getContext('2d')!
    const width = (stack: string) => {
      ctx.font = `72px ${stack}`
      return ctx.measureText(SAMPLE).width
    }
    found = ['monospace', 'serif', 'sans-serif'].some((other) => width(`"${name}", ${other}`) !== width(other))
    known.set(name, found)
  }
  return found
}

interface FontData {
  family: string
}
const query = (globalThis as { queryLocalFonts?: () => Promise<FontData[]> }).queryLocalFonts

/** Whether this browser has a list to ask for. */
export const canListInstalled = !!query

const LISTED = 'installed-fonts'
let list: Promise<string[]> | undefined

/** Families on this computer by name. The first time the browser asks the person, and it is empty when they refuse. */
export function installedFamilies(): Promise<string[]> {
  list ??= query!.call(globalThis)
    .then((fonts) => [...new Set(fonts.map((f) => f.family))].sort((a, b) => a.localeCompare(b)))
    .catch(() => [])
    .then((families) => {
      if (families.length) storage.set(LISTED, '1')
      else list = undefined
      return families
    })
  return list
}

/** Whether they were listed before, so doing it again asks nobody anything. */
export const wereListed = () => canListInstalled && storage.get(LISTED) !== null
