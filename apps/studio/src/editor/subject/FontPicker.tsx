import { FONT_PRESETS, type TextLayer, fontFiles, fontStack } from '@packshot/core'
import { Monitor, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { loadFont } from '@/engine/layers'
import { loadFontFile } from '@/engine/layers/fonts'
import { canListInstalled, installedFamilies, isInstalled, wereListed } from '@/lib/installed-fonts'
import { resolveAsset } from '@/lib/media'
import { dismiss, notify, report } from '@/lib/notices'
import { loadOwnFonts, removeFont, useOwnFonts } from '@/lib/own-fonts'
import { useEditor } from '@/store/store'
import { Button, Field } from '@/ui'
import { type SearchOption, SearchSelect } from '@/ui/SearchSelect'
import { addFontFiles, setFont } from './fonts'
import s from './subject.module.css'

const CATEGORIES = { sans: 'Sans', serif: 'Serif', mono: 'Mono', display: 'Display' }

const inItself = (family: string) => ({ fontFamily: fontStack(family), fontSize: 13 })

const BUNDLED: SearchOption<string>[] = Object.keys(CATEGORIES).flatMap((category) =>
  FONT_PRESETS.filter((f) => f.category === category).map((f) => ({
    value: f.family,
    label: f.family,
    group: CATEGORIES[f.category],
    style: inItself(f.family),
  })),
)
const isBundled = (family: string) => BUNDLED.some((f) => f.value === family)

async function remove(family: string) {
  // One for each, or the way back to the first would go with the second.
  const id = `font-removed:${family}`
  try {
    const gone = await removeFont(family)
    const restore = () => gone.restore().catch((e) => report(e, 'The font could not be brought back.'))
    notify({
      id,
      text: `Deleted ${family}. Projects that use it keep it.`,
      actions: [{ label: 'Undo', onSelect: () => void restore() }],
      seconds: 10,
      onExpire: gone.release,
    })
  } catch (error) {
    dismiss(id)
    report(error, 'The font could not be deleted.')
  }
}

export function FontPicker({ layer }: { layer: TextLayer }) {
  const assets = useEditor((x) => x.project.assets)
  return (
    <>
      <Field label="Font">
        <FontSelect layer={layer} />
      </Field>
      {!isBundled(layer.font) && !fontFiles(assets, layer.font).length && <Loose layer={layer} />}
    </>
  )
}

/** Every font a text can be set in: the person's, the ones Packshot brings, and the ones on this computer. */
export function FontSelect({ layer }: { layer: TextLayer }) {
  const assets = useEditor((x) => x.project.assets)
  const own = useOwnFonts((x) => x.fonts)
  const [installed, setInstalled] = useState<string[]>([])
  const families = useMemo(() => {
    const kept = new Set((own ?? []).flatMap((a) => a.font?.family ?? []))
    const all = new Set([...kept, ...assets.flatMap((a) => a.font?.family ?? [])])
    return [...all].map((family) => ({ family, kept: kept.has(family) }))
  }, [assets, own])

  const options = useMemo(() => {
    const yours = families.map(
      ({ family, kept }): SearchOption<string> => ({
        value: family,
        label: family,
        group: 'Yours',
        style: inItself(family),
        ...(kept && { onRemove: () => void remove(family) }),
      }),
    )
    const taken = new Set([...yours, ...BUNDLED].map((o) => o.value))
    const here = installed
      .filter((family) => !taken.has(family))
      .map((family) => ({ value: family, label: family, group: 'On this computer', style: inItself(family) }))
    return [...yours, ...BUNDLED, ...here]
  }, [families, installed])

  const list = () => void installedFamilies().then(setInstalled)
  const onOpen = () => {
    for (const f of FONT_PRESETS) void loadFont(f.family, f.family)
    void loadOwnFonts()
      .catch(() => useOwnFonts.getState().fonts ?? [])
      .then((fonts) => {
        // A family the project has files for is shown with those.
        const mine = fonts.filter((a) => !fontFiles(useEditor.getState().project.assets, a.font!.family).length)
        for (const asset of mine) void loadFontFile(asset, resolveAsset)
      })
    if (wereListed()) list()
  }

  return (
    <SearchSelect
      label="Font"
      value={layer.font}
      options={options}
      onChange={(family) => setFont(layer.id, family)}
      onOpen={onOpen}
      placeholder={canListInstalled ? 'Search' : 'Search or type an installed font'}
      other={(name) =>
        isInstalled(name)
          ? { value: name, label: name, group: 'On this computer', style: inItself(name) }
          : null
      }
      empty="No font of that name is here or on this computer. Add its file to use it."
      footer={(close) => (
        <>
          <Button
            wide
            onClick={() => {
              close()
              void addFontFiles(layer.id)
            }}
          >
            <Plus size={14} />
            Add file
          </Button>
          {canListInstalled && !installed.length && (
            <Button wide onClick={list}>
              <Monitor size={14} />
              Installed
            </Button>
          )}
        </>
      )}
    />
  )
}

/** Says what becomes of a font that is not part of the project. */
function Loose({ layer }: { layer: TextLayer }) {
  const here = isInstalled(layer.font)
  return (
    <p className={s.quiet}>
      {here
        ? `Computers without ${layer.font} show another font. `
        : `${layer.font} is not on this computer, so another font stands in. `}
      <button type="button" className={s.link} onClick={() => void addFontFiles(layer.id)}>
        Add its file
      </button>
      {here ? ' to take it along.' : '.'}
    </p>
  )
}
