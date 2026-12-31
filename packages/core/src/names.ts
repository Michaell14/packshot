import type { Shot } from './schema'

/** What projects and shots are called. Shots nobody gave a name count up in the order of the film. */

/** What a project is called until it has a file of somebody's, or somebody types a name. */
export const UNNAMED = 'Untitled'

/** What the last shot is called when it is a card with the name and one line. */
export const END_CARD = 'End card'

/** Longest name taken from a file, so it still fits the places names are shown in. */
const LONGEST = 60

/** A file name as a name for what was made from it. */
export const titleOf = (file: string) => file.replace(/\.[a-z0-9]{2,5}$/i, '').trim().slice(0, LONGEST).trim()

/** A project nobody named is called after the first file that somebody brings. */
export const projectName = (name: string, file: string | undefined) =>
  (name === UNNAMED || !name) && file ? titleOf(file) || UNNAMED : name

/** Earlier versions called parts and copies "Shot 1 2" and "Shot 1 copy". */
const COUNTED = /^Shot \d+( \d+| copy)*$/

/** Whether a name only says which shot it is. */
export const isCounted = (name: string) => COUNTED.test(name)

/** The shots after one came, went or moved: those nobody named are called by their place again. */
export function renumbered(shots: Shot[]): Shot[] {
  const names = shots.map((s, i) => (isCounted(s.name) ? `Shot ${i + 1}` : s.name))
  return shots.some((s, i) => s.name !== names[i])
    ? shots.map((s, i) => (s.name === names[i] ? s : { ...s, name: names[i] }))
    : shots
}

/** Name for something made from a named shot: "Macro 2" after "Macro", and "Macro 3" after that. */
export function nameAfter(name: string, shots: readonly Shot[]): string {
  const taken = new Set(shots.map((s) => s.name))
  const [, stem] = name.match(/^(.+) \d+$/) ?? []
  // The number in "iPhone 17" is part of the name.
  const base = stem && taken.has(stem) ? stem : name
  let n = 2
  while (taken.has(`${base} ${n}`)) n++
  return `${base} ${n}`
}

/** The name itself, or one after it when another shot has it already. */
export const freeName = (name: string, shots: readonly Shot[]) =>
  shots.some((s) => s.name === name) ? nameAfter(name, shots) : name

/** Name for a copy of a shot. A copy of one nobody named counts like the others. */
export function copyName(name: string, shots: readonly Shot[]): string {
  if (isCounted(name)) return name
  const copy = name.replace(/ copy( \d+)?$/, '') + ' copy'
  return shots.some((s) => s.name === copy) ? nameAfter(copy, shots) : copy
}
