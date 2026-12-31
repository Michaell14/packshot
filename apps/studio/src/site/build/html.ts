/** Markup as strings, with everything that is put into it escaped. */

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

export const text = (value: string) => value.replace(/[&<>"]/g, (c) => ENTITIES[c])

/** Attributes in a row. `true` writes the bare name, `false` and `undefined` leave it out. */
export const attrs = (values: Record<string, string | number | boolean | undefined>) =>
  Object.entries(values)
    .filter(([, v]) => v !== false && v !== undefined)
    .map(([name, v]) => (v === true ? ` ${name}` : ` ${name}="${text(String(v))}"`))
    .join('')

export const style = (values: [name: string, value: string][]) => values.map(([k, v]) => `${k}:${v}`).join(';')
