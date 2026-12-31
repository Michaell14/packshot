/**
 * How a number is written for people and read back from what they type. The two
 * belong together: a field that shows 55% has to take 60 as 60%.
 */
export interface Unit {
  /** The value at rest: `55%`. The count of decimals never depends on the value. */
  (value: number): string
  /** The same while it changes. Keeps the zeros that `trim` drops, so the text holds its width. */
  moving(value: number): string
  /** The value while it is edited. Adds the decimals that rounding hides. */
  edit(value: number): string
  /** What was typed, or null when it cannot be read. Sums that start with an operator, like `*2`, start from `now`. */
  read(text: string, now: number): number | null
  /** The bare number people see, for assistive technology. */
  shown(value: number): number
  /** False for values with more decimals than a field ever shows, as between two keyframes. */
  exact(value: number): boolean
  /** The space in which a slider moves evenly and steps are counted, where that is not the stored one. */
  slide?: Curve
}

/** A way there and back. */
export interface Curve {
  to(value: number): number
  from(value: number): number
}

interface UnitOptions {
  /** What a stored 1 looks like: 100 for a fraction shown as a percentage. */
  scale?: number
  /** The same for units that are no multiple of what is stored, such as stops. Takes the place of `scale`. */
  curve?: Curve
  /** Moves the slider evenly in the unit that is shown. */
  even?: boolean
  /** Decimals. Typed values keep up to two more, which show while the field is open. */
  digits?: number
  /** Goes in front: `f/`. */
  prefix?: string
  /** Other units people may type, and how much of this one they are: `{ mm: 0.1 }` for centimetres. */
  also?: Record<string, number>
  /** `12°` instead of `12.0°`. */
  trim?: boolean
  /** Puts a plus in front of positive values. */
  signed?: boolean
  /** Only whole numbers make sense, like the blades of an aperture. */
  whole?: boolean
  /** A word for zero, and for anything below `wordBelow`. */
  word?: string
  wordBelow?: number
}

/** Removes the noise of binary fractions. */
export const tidy = (v: number) => Number(v.toPrecision(12))

export function unit(suffix = '', options: UnitOptions = {}): Unit {
  const { scale = 1, digits = 0, trim, prefix = '', also, signed, whole, word, wordBelow = Number.EPSILON } = options
  const curve = options.curve ?? { to: (v: number) => v * scale, from: (v: number) => v / scale }
  const shown = (value: number) => tidy(curve.to(value))

  const print = (v: number, decimals: number, short = trim) => {
    let text = v.toFixed(decimals)
    if (short && decimals) text = text.replace(/\.?0+$/, '')
    if (Number(text) === 0) text = text.replace('-', '')
    return `${signed && Number(text) > 0 ? '+' : ''}${prefix}${text}${suffix}`
  }

  /** Decimals needed to tell all of a value, or undefined if they are too many to show. */
  const needed = (v: number) =>
    [digits, digits + 1, digits + 2].find((d) => Math.abs(v - Number(v.toFixed(d))) < 1e-7)

  const say = (short?: boolean) => (value: number) =>
    word && Math.abs(value) < wordBelow ? word : print(shown(value), digits, short)

  const edit = (value: number) => {
    if (word && Math.abs(value) < wordBelow) return word
    const v = shown(value)
    const decimals = needed(v)
    return decimals === undefined ? print(v, digits + 2, true) : print(v, decimals)
  }

  const read = (text: string, now: number) => {
    let typed = text.trim().toLowerCase()
    if (word && typed === word.toLowerCase()) return 0
    // `f/2.8`, `f2.8` and `2.8` are all the same. A lone `/2` still halves what is there.
    if (prefix) typed = typed.replace(new RegExp(`^${escaped(prefix[0])}\\s*/?\\s*`), '')
    const v = solve(plain(typed, suffix.trim().toLowerCase(), digits === 0, also), shown(now))
    if (v === null) return null
    const stored = curve.from(v)
    if (!Number.isFinite(stored)) return null
    return whole ? Math.round(stored) : tidy(stored)
  }

  return Object.assign(say(), {
    moving: say(false),
    edit,
    read,
    shown,
    exact: (value: number) => needed(shown(value)) !== undefined,
    ...(options.even && { slide: curve }),
  })
}

const plainUnits = new Map<number, Unit>()

/** A bare number with a fixed count of decimals. */
export function bare(digits: number): Unit {
  let u = plainUnits.get(digits)
  if (!u) plainUnits.set(digits, (u = unit('', { digits })))
  return u
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Turns what people write into digits, dots and operators. */
function plain(text: string, suffix: string, large: boolean, also: Record<string, number> = {}): string {
  let t = text.replace(/[−–]/g, '-')
  for (const [name, factor] of Object.entries(also))
    t = t.replace(new RegExp(`([\\d.])\\s*${escaped(name)}\\b`, 'g'), `$1*${factor}`)
  if (suffix === 's') {
    t = t.replace(/\b(\d+):(\d{1,2}(?:[.,]\d+)?)\b/g, (_, m, s) => `(${m}*60+${s})`)
    t = t.replace(/(\d)\s*ms\b/g, '$1/1000')
  }
  // The unit of the field may follow any number. `2×3` still multiplies.
  if (suffix) t = t.replace(new RegExp(`([\\d.])\\s*${escaped(suffix)}(?!\\s*[\\d.(a-z])`, 'g'), '$1')
  t = t.replace(/[×✕]/g, '*').replace(/([\d)])\s*x\s*(?=[\d.(])/g, '$1*').replace(/÷/g, '/')
  if (suffix !== '%') t = t.replace(/%/g, '/100')
  // Any other unit is taken for a slip: `20 sec`, `12 deg`.
  t = t.replace(/([\d.])\s*[a-z°]+/g, '$1')
  // 1,920 is a large number and 1,5 a small one.
  if (large) t = t.replace(/\b([1-9]\d{0,2}),(?=\d{3}\b)/g, '$1')
  return t.replace(/,/g, '.').replace(/\s+/g, '')
}

/** Works out a sum with + - * / and brackets. Null when it is not one. */
function solve(text: string, now: number): number | null {
  const sum = /^[*/]/.test(text) ? now + text : text
  const tokens = sum.match(/\d+\.?\d*|\.\d+|[-+*/()]/g) ?? []
  if (!tokens.length || tokens.join('') !== sum) return null
  let i = 0
  const atom = (): number => {
    const t = tokens[i++]
    if (t === '-') return -atom()
    if (t === '+') return atom()
    if (t !== '(') return t === undefined ? Number.NaN : Number(t)
    const v = add()
    return tokens[i++] === ')' ? v : Number.NaN
  }
  const multiply = () => {
    let v = atom()
    while (tokens[i] === '*' || tokens[i] === '/') v = tokens[i++] === '*' ? v * atom() : v / atom()
    return v
  }
  const add = () => {
    let v = multiply()
    while (tokens[i] === '+' || tokens[i] === '-') v = tokens[i++] === '+' ? v + multiply() : v - multiply()
    return v
  }
  const v = add()
  return i === tokens.length && Number.isFinite(v) ? v : null
}
