import type { Asset } from '../schema'

export interface FontPreset {
  /** Family name, the value stored in the project. */
  family: string
  category: 'sans' | 'serif' | 'mono' | 'display'
  weights: [number, number]
  /** Has drawn italics. Other fonts are slanted by the browser. */
  italic?: boolean
  /** Letter spacing in em that suits a headline. Hairlines and joints of high-contrast serifs clash when set tight. */
  tracking: number
}

/** Bundled variable fonts, all under the SIL Open Font License. Any other family name falls back to an installed font. */
export const FONT_PRESETS: FontPreset[] = [
  { family: 'Geist', category: 'sans', weights: [100, 900], tracking: -0.03, italic: true },
  { family: 'Inter', category: 'sans', weights: [100, 900], tracking: -0.03, italic: true },
  { family: 'Instrument Sans', category: 'sans', weights: [400, 700], tracking: -0.02, italic: true },
  { family: 'Manrope', category: 'sans', weights: [200, 800], tracking: -0.03 },
  { family: 'Plus Jakarta Sans', category: 'sans', weights: [200, 800], tracking: -0.025, italic: true },
  { family: 'Outfit', category: 'sans', weights: [100, 900], tracking: -0.015 },
  { family: 'Space Grotesk', category: 'display', weights: [300, 700], tracking: -0.03 },
  { family: 'Bricolage Grotesque', category: 'display', weights: [200, 800], tracking: -0.02 },
  { family: 'Unbounded', category: 'display', weights: [200, 900], tracking: -0.01 },
  { family: 'Fraunces', category: 'serif', weights: [100, 900], tracking: -0.01, italic: true },
  { family: 'Newsreader', category: 'serif', weights: [200, 800], tracking: -0.01, italic: true },
  { family: 'Playfair Display', category: 'serif', weights: [400, 900], tracking: 0, italic: true },
  { family: 'Geist Mono', category: 'mono', weights: [100, 900], tracking: -0.03, italic: true },
  { family: 'JetBrains Mono', category: 'mono', weights: [100, 800], tracking: -0.03, italic: true },
]

/** Letter spacing for a family, also for ones that are not bundled. */
export const fontTracking = (family: string) => FONT_PRESETS.find((f) => f.family === family)?.tracking ?? -0.02

/** The files of a family that travel with a project. */
export const fontFiles = (assets: readonly Asset[], family: string) =>
  assets.filter((a) => a.kind === 'font' && a.font?.family === family)

/** Lightest and boldest weight of a family. All of them for an installed font, which nobody can look into. */
export function fontWeights(family: string, assets: readonly Asset[] = []): [number, number] {
  const preset = FONT_PRESETS.find((f) => f.family === family)
  const files = fontFiles(assets, family)
  if (preset || !files.length) return preset?.weights ?? [100, 900]
  const all = files.flatMap((a) => a.font!.weights)
  return [Math.max(100, Math.min(...all)), Math.min(900, Math.max(...all))]
}

const GENERIC = { sans: 'sans-serif', serif: 'serif', mono: 'monospace', display: 'sans-serif' } as const

/**
 * Name the browser knows the files of a family by. It is made of letters and digits only, because the family comes
 * out of the file, and it can never be a font the editor itself is set in.
 */
export const fontFace = (family: string) => `file-${[...family].map((c) => c.codePointAt(0)!.toString(36)).join('-')}`

/** CSS `font-family` value for a stored family name. */
export function fontStack(family: string): string {
  const name = family.replace(/["\\]|\p{Cc}/gu, '')
  const preset = FONT_PRESETS.find((f) => f.family === family)
  const own = preset ? '' : `"${fontFace(family)}", `
  return `${own}"${name} Variable", "${name}", ${GENERIC[preset?.category ?? 'sans']}`
}
