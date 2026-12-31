/**
 * Opens a section of the panels by its title. In a wide window all of them are
 * there anyway. On a phone they share one sheet, which shows one at a time.
 */

type Open = (title: string) => void

const sheets = new Set<Open>()

export function showSection(title: string) {
  for (const open of sheets) open(title)
}

export function onShowSection(open: Open) {
  sheets.add(open)
  return () => void sheets.delete(open)
}
