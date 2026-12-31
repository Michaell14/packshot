/** How a moment is written and read, in the editor and on the website. */

/** Whole seconds, and the frames left over. */
function split(time: number, fps: number) {
  const frames = Math.round(time * fps)
  const whole = Math.round(fps)
  return { s: Math.floor(frames / whole), f: frames % whole, whole }
}

/**
 * `2` and `.14`: seconds and frames, or `1:02` and `.14` from a minute on. The second part is written smaller, so that
 * nobody takes frames for hundredths.
 */
export function clockParts(time: number, fps: number): [seconds: string, frames: string] {
  const { s, f, whole } = split(time, fps)
  const seconds = s < 60 ? String(s) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  return [seconds, `.${String(f).padStart(whole > 100 ? 3 : 2, '0')}`]
}

/** The same for the ear. */
export function spokenTime(time: number, fps: number): string {
  const { s, f } = split(time, fps)
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
  return f ? `${count(s, 'second')}, ${count(f, 'frame')}` : count(s, 'second')
}

/** What a field for a moment holds: seconds, to the hundredth. `readClock` finds the same frame in it. */
export const typedClock = (time: number) => String(Number(time.toFixed(2)))

/** Seconds in what somebody typed: `2`, `2.5`, `1:30`, `00:02:14` or `14f`. Null when it is none of these. */
export function readClock(text: string, fps: number): number | null {
  const t = text.trim().toLowerCase().replace(',', '.')
  const frames = /^(\d+)\s*f(rames?)?$/.exec(t)
  if (frames) return Number(frames[1]) / fps
  if (!/^\d*\.?\d+\s*s?$|^\d+(:\d+){1,2}$|^\d+:\d+\.\d+$/.test(t)) return null
  const parts = t.replace(/\s*s$/, '').split(':').map(Number)
  if (parts.length === 3) return parts[0] * 60 + parts[1] + parts[2] / Math.round(fps)
  return parts.reduce((all, part) => all * 60 + part, 0)
}
