/** What to call a copy, so that no two projects have the same name. */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  const base = `${(name || 'Untitled').replace(/ copy( \d+)?$/, '')} copy`
  let out = base
  for (let n = 2; taken.has(out); n++) out = `${base} ${n}`
  return out
}
