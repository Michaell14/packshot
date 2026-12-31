import { type Asset, FONT_PRESETS, type Project, type TextLayer, fontFiles, fontTracking, fontWeights } from '@packshot/core'
import { pickFiles } from '@/lib/media'
import { notify, report } from '@/lib/notices'
import { keepFonts, useOwnFonts } from '@/lib/own-fonts'
import { currentLayer, useEditor } from '@/store/store'
import { addAsset } from './edit'

const familyOf = (asset: Asset) => asset.font?.family ?? asset.name

/** Sets a text in another family. The files it needs join the project in the same step. */
export function setFont(layerId: string, family: string) {
  const files = fontFiles(useOwnFonts.getState().fonts ?? [], family)
  useEditor.getState().commit((p: Project) => {
    const layer = p.shots.flatMap((s) => s.layers).find((l): l is TextLayer => l.id === layerId && l.type === 'text')
    if (!layer) return
    for (const asset of files) addAsset(p, asset)
    const [lightest, boldest] = fontWeights(family, p.assets)
    // Spacing nobody touched follows the font.
    if (layer.tracking === fontTracking(layer.font)) layer.tracking = fontTracking(family)
    layer.font = family
    layer.weight = Math.min(boldest, Math.max(lightest, layer.weight))
  })
}

const isBundledFont = (family: string) => FONT_PRESETS.some((f) => f.family === family)

/** Keeps font files for every project, and sets the selected text in them when there is one. */
export async function placeFonts(given: Asset[], layerId = selectedText()) {
  if (!given.length) return
  // The ones Packshot brings are variable and complete, so a file adds nothing to them.
  const files = given.filter((a) => !isBundledFont(familyOf(a)))
  try {
    if (files.length) await keepFonts(files)
  } catch (error) {
    // They still work in this tab, and the project takes them along.
    useOwnFonts.setState(({ fonts }) => ({ fonts: [...files, ...(fonts ?? [])] }))
    report(error, 'The font could not be kept for other projects.')
  }
  const family = familyOf(given[0])
  if (layerId) return setFont(layerId, family)
  const text = isBundledFont(family)
    ? `${family} is part of Packshot already.`
    : `Added ${family}. Every text can be set in it.`
  notify({ id: 'font', text })
}

const selectedText = () => {
  const layer = currentLayer(useEditor.getState())
  return layer?.type === 'text' ? layer.id : undefined
}

/** Lets people choose font files. A family can come in several. */
export async function addFontFiles(layerId?: string) {
  await placeFonts(await pickFiles('font', true), layerId)
}
