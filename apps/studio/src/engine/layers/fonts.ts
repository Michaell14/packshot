import { type Asset, type TextLayer, fontFace } from '@packshot/core'
import { type MeasureText, fontOf } from './layout'

type Sheet = () => Promise<unknown>

/**
 * Stylesheets that declare each family, split by script so the browser only
 * downloads the glyphs a text uses. Families with an optical size axis use it:
 * headlines get the display cut.
 */
const SHEETS: Record<string, [normal: Sheet, italic?: Sheet]> = {
  Geist: [() => import('@fontsource-variable/geist/wght.css'), () => import('@fontsource-variable/geist/wght-italic.css')],
  'Geist Mono': [
    () => import('@fontsource-variable/geist-mono/wght.css'),
    () => import('@fontsource-variable/geist-mono/wght-italic.css'),
  ],
  Inter: [() => import('@fontsource-variable/inter/opsz.css'), () => import('@fontsource-variable/inter/opsz-italic.css')],
  'Instrument Sans': [
    () => import('@fontsource-variable/instrument-sans/wght.css'),
    () => import('@fontsource-variable/instrument-sans/wght-italic.css'),
  ],
  Manrope: [() => import('@fontsource-variable/manrope/wght.css')],
  'Plus Jakarta Sans': [
    () => import('@fontsource-variable/plus-jakarta-sans/wght.css'),
    () => import('@fontsource-variable/plus-jakarta-sans/wght-italic.css'),
  ],
  Outfit: [() => import('@fontsource-variable/outfit/wght.css')],
  'Space Grotesk': [() => import('@fontsource-variable/space-grotesk/wght.css')],
  'Bricolage Grotesque': [() => import('@fontsource-variable/bricolage-grotesque/opsz.css')],
  Unbounded: [() => import('@fontsource-variable/unbounded/wght.css')],
  Fraunces: [
    () => import('@fontsource-variable/fraunces/opsz.css'),
    () => import('@fontsource-variable/fraunces/opsz-italic.css'),
  ],
  Newsreader: [
    () => import('@fontsource-variable/newsreader/opsz.css'),
    () => import('@fontsource-variable/newsreader/opsz-italic.css'),
  ],
  'Playfair Display': [
    () => import('@fontsource-variable/playfair-display/wght.css'),
    () => import('@fontsource-variable/playfair-display/wght-italic.css'),
  ],
  'JetBrains Mono': [
    () => import('@fontsource-variable/jetbrains-mono/wght.css'),
    () => import('@fontsource-variable/jetbrains-mono/wght-italic.css'),
  ],
}

type FontFile = Asset & { font: NonNullable<Asset['font']> }
const isFontFile = (asset: Asset): asset is FontFile => asset.kind === 'font' && !!asset.font

/** Font files of the open project, by family. */
let files = new Map<string, FontFile[]>()
let resolve: (asset: Asset) => Promise<Blob | string>
/** Fonts made from files, by asset id. A font that is gone stays out until the file is added again. */
const faces = new Map<string, Promise<FontFace | undefined>>()

async function makeFace(asset: FontFile, read = resolve): Promise<FontFace | undefined> {
  const source = await read(asset)
  const bytes = await (typeof source === 'string' ? await fetch(source) : source).arrayBuffer()
  const { family, weights, italic } = asset.font
  const face = new FontFace(fontFace(family), bytes, {
    weight: weights.join(' '),
    style: italic ? 'italic' : 'normal',
  })
  document.fonts.add(await face.load())
  return face
}

/** Makes a font from a file available to the page, for texts and for its name in a list. */
export function loadFontFile(asset: Asset, read?: typeof resolve): Promise<FontFace | undefined> {
  if (!isFontFile(asset)) return Promise.resolve(undefined)
  let face = faces.get(asset.id)
  if (!face) {
    face = makeFace(asset, read).catch(() => void faces.delete(asset.id))
    faces.set(asset.id, face)
  }
  return face
}

const idsOf = (list: readonly FontFile[] = []) => list.map((a) => a.id).join(' ')

/** Says which font files the project brings along, and where to read them. */
export function setFontFiles(assets: readonly Asset[], read: typeof resolve) {
  resolve = read
  const next = Map.groupBy(assets.filter(isFontFile), (a) => a.font.family)
  for (const family of new Set([...files.keys(), ...next.keys()])) {
    const own = next.get(family)
    if (idsOf(own) === idsOf(files.get(family))) continue
    // Another project may bring a different file of the same name. Only the ones of this project may be used.
    for (const [id, face] of faces) {
      if (!own || own.some((a) => a.id === id)) continue
      face.then((f) => {
        if (f?.family.replace(/"/g, '') === fontFace(family) && files === next) {
          document.fonts.delete(f)
          faces.delete(id)
        }
      })
    }
    for (const italic of [false, true]) usable.delete(`${family}|${italic}`)
    for (const list of [jobs, failures]) for (const key of list.keys()) if (key.startsWith(`${family}|`)) list.delete(key)
  }
  files = next
}

/** One download per style and text. Kept once it worked, so a missing glyph is only ever requested once. */
const jobs = new Map<string, Promise<void>>()
/** Styles to draw with. Those that failed count for the moment, so their text shows in a fallback font. */
const usable = new Set<string>()
const widths = new Map<string, number>()
let epoch = 0
/** Told when text may look different, for as long as downloads run. */
const watchers = new Set<() => void>()
let running = 0

/** A download that was given up on. */
interface Failure {
  family: string
  at: number
  again(): Promise<void>
}
const failures = new Map<string, Failure>()

/** Milliseconds between one attempt and the next. */
const PAUSES = [400, 1500]
/** A download that takes longer than this has got stuck. */
const STUCK = 20_000
/** Milliseconds before a picture on stage asks again for what failed. An export always asks. */
const REST = 15_000

/** Changes whenever newly loaded glyphs may alter how a text looks. */
export const fontEpoch = () => epoch

function changed() {
  widths.clear()
  epoch++
  for (const redraw of [...watchers]) redraw()
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

const inTime = <T>(work: Promise<T>) =>
  Promise.race([work, pause(STUCK).then(() => Promise.reject(new Error('The font took too long')))])

/** Whether a sheet declares fonts of a family. */
function declares(sheet: CSSStyleSheet, family: string) {
  try {
    return [...sheet.cssRules].some(
      (rule) => rule instanceof CSSFontFaceRule && rule.style.getPropertyValue('font-family').includes(family),
    )
  } catch {
    return false
  }
}

/** Browsers never ask again for a sheet or font that failed, unless what names it comes to the page anew. */
async function renewSheets(family: string) {
  const lost = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter((link) => !link.sheet)
  const declaring = [...document.styleSheets].filter((sheet) => declares(sheet, family)).map((sheet) => sheet.ownerNode)
  await Promise.all(
    [...lost, ...declaring].map((old) => {
      const fresh = old?.cloneNode(true)
      if (!(old instanceof Element) || !fresh) return
      const settled = new Promise((done) => {
        if (!(fresh instanceof HTMLLinkElement)) return done(null)
        fresh.onload = fresh.onerror = done
      })
      old.replaceWith(fresh)
      return settled
    }),
  )
}

const declared = (family: string) => [...document.fonts].some((face) => face.family.replace(/["']/g, '') === family)

/** Tries a few times. `onStumble` hears of the first failure, `onGiveUp` of the last. */
async function insist(attempt: () => Promise<unknown>, renew: () => Promise<unknown>, onStumble: () => void) {
  for (let turn = 0; ; turn++) {
    try {
      return await inTime(attempt())
    } catch (err) {
      if (!turn) onStumble()
      if (turn === PAUSES.length) throw err
      await pause(PAUSES[turn])
      await inTime(renew()).catch(() => {})
    }
  }
}

/**
 * Loads one style of a family with the glyphs in `text`. Also useful for
 * previews in a font menu. Never rejects: `failedFonts` knows what did not come.
 */
export function loadFont(family: string, text = 'Aa', italic = false, css = `16px "${family} Variable"`): Promise<void> {
  const sheets = SHEETS[family]
  const own = files.get(family)
  if (!sheets && !own) return Promise.resolve()
  const style = `${family}|${italic}`
  const key = `${style}|${text}`
  const before = jobs.get(key)
  if (before) return before

  const sheet = sheets && ((italic && sheets[1]) || sheets[0])
  const attempt = async () => {
    if (sheet) {
      await sheet()
      if (!declared(`${family} Variable`)) throw new Error('The sheet of the font did not load')
    } else if ((await Promise.all(own!.map((a) => loadFontFile(a)))).includes(undefined)) {
      throw new Error('The file of the font cannot be read')
    }
    await document.fonts.load(css, text)
  }
  const stumble = () => {
    usable.add(style)
    changed()
  }
  const renew = sheets ? () => renewSheets(`${family} Variable`) : () => Promise.resolve()
  const job = insist(attempt, renew, stumble).then(
    () => {
      failures.delete(key)
      usable.add(style)
    },
    () => {
      failures.set(key, { family, at: performance.now(), again: () => loadFont(family, text, italic, css) })
      jobs.delete(key)
    },
  )
  running++
  const settled = job.then(() => {
    changed()
    if (!--running) watchers.clear()
  })
  jobs.set(key, settled)
  return settled
}

export const loadLayerFont = (l: TextLayer) => loadFont(l.font, l.text, l.italic, fontOf(l))

const keyOf = (l: TextLayer) => `${l.font}|${l.italic}|${l.text}`

/** Families that did not arrive for some of these texts, which show in a fallback font until they do. */
export const failedFonts = (texts: readonly TextLayer[]): string[] => [
  ...new Set(texts.filter((l) => failures.has(keyOf(l))).map((l) => l.font)),
]

/** Whether a family comes with the studio or with a file of the project. All others have to be on the computer. */
export const bringsFont = (family: string) => !!SHEETS[family] || files.has(family)

/** Asks once more for everything that failed. */
export const retryFonts = () => Promise.all([...failures.values()].map((f) => f.again()))

/**
 * True when the layer can be drawn now. Starts loading whatever is missing and
 * calls `ready` when it arrives.
 */
export function fontReady(l: TextLayer, ready: () => void): boolean {
  if (!bringsFont(l.font)) return true
  const key = keyOf(l)
  if (!jobs.has(key)) {
    const failure = failures.get(key)
    const due = failure ? performance.now() - failure.at > REST : !document.fonts.check(fontOf(l), l.text)
    if (due || !usable.has(`${l.font}|${l.italic}`)) void loadLayerFont(l)
  }
  if (running) watchers.add(ready)
  return usable.has(`${l.font}|${l.italic}`)
}

let ruler: CanvasRenderingContext2D | undefined

function makeRuler() {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.textRendering = 'geometricPrecision'
  return ctx
}

/** Browser implementation of `MeasureText` for `layerBounds`. */
export const measureText: MeasureText = (text, font) => {
  const key = `${font}|${text}`
  let w = widths.get(key)
  if (w === undefined) {
    ruler ??= makeRuler()
    // Workers remember what a font measured before its glyphs came, by the words that name it. A family nobody has
    // makes them other words.
    ruler.font = `${font}, epoch-${epoch}`
    w = ruler.measureText(text).width
    if (widths.size > 4000) widths.clear()
    widths.set(key, w)
  }
  return w
}
