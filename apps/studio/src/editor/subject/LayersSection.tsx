import { fontTracking, fontWeights, type Layer, pictureShadow, type TextLayer } from '@packshot/core'
import {
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  GlassWater,
  Image,
  Plus,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
  Trash2,
  Type,
} from 'lucide-react'
import { type PointerEvent as ReactPointerEvent, useState } from 'react'
import { pickFiles, useThumbnail } from '@/lib/media'
import { assetById, currentLayer, currentShot, useEditor } from '@/store/store'
import { Button, IconButton, Menu, More, Section, TextArea, Toggle } from '@/ui'
import { ColorRow, NumberRow, SegmentedRow, ToggleRow } from '../controls'
import { tellWhere } from '../intake/tell'
import { removeRow } from '../keep-place'
import { editText, TEXT_FIELD } from '../viewport/layer-box'
import { addAsset, addLayer, deleteLayer, duplicateLayer, layerTitle, moveLayer } from './edit'
import { FontPicker } from './FontPicker'
import s from './subject.module.css'

const ICONS = { text: Type, glass: GlassWater, image: Image }

/** The placeholder is selected, so typing replaces it. */
const addText = () => editText(addLayer('text'))

async function addImage() {
  // The shot in view when the file is chosen, not when it has loaded.
  const { shotId } = useEditor.getState()
  const [asset] = await pickFiles('image')
  if (!asset) return
  addLayer('image', asset, {}, shotId)
  tellWhere(shotId)
}

/** Text, glass and pictures laid over or under the devices. */
export function LayersSection() {
  const layers = useEditor((x) => currentShot(x).layers)
  const selected = useEditor(currentLayer)
  return (
    <Section
      title="Layers"
      state={layers.length > 1 ? `${layers.length} layers` : layers[0] ? layerTitle(layers[0]) : 'None'}
      actions={
        <Menu
          align="end"
          trigger={
            <IconButton label="Add layer" data-adds="layer">
              <Plus size={16} />
            </IconButton>
          }
          items={[
            { label: 'Text', icon: <Type size={14} />, onSelect: addText },
            { label: 'Glass', icon: <GlassWater size={14} />, onSelect: () => addLayer('glass') },
            { label: 'Image', icon: <Image size={14} />, onSelect: () => void addImage() },
          ]}
        />
      }
    >
      {layers.length > 0 ? (
        <LayerList layers={layers} selectedId={selected?.id} />
      ) : (
        <div className={s.actions}>
          <Button wide onClick={addText}>
            Text
          </Button>
          <Button wide onClick={() => addLayer('glass')}>
            Glass
          </Button>
          <Button wide onClick={() => void addImage()}>
            Image
          </Button>
        </div>
      )}
      {selected && <LayerProperties key={selected.id} layer={selected} />}
    </Section>
  )
}

/** Front layer on top, as they stack in the picture. Drag to reorder. */
function LayerList({ layers, selectedId }: { layers: Layer[]; selectedId?: string }) {
  const [drop, setDrop] = useState<{ id: string; to: number } | null>(null)
  const rows = [...layers].reverse()

  const drag = (e: ReactPointerEvent<HTMLElement>, id: string, from: number) => {
    if (e.button !== 0) return
    const el = e.currentTarget
    const list = el.closest('ul')!
    const start = e.clientY
    let to = from
    let moving = false
    const move = (ev: PointerEvent) => {
      if (!moving && Math.abs(ev.clientY - start) < 5) return
      if (!moving) el.setPointerCapture(ev.pointerId)
      moving = true
      const r = list.getBoundingClientRect()
      to = Math.min(rows.length - 1, Math.max(0, Math.floor(((ev.clientY - r.top) / r.height) * rows.length)))
      setDrop({ id, to })
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      setDrop(null)
      if (moving) moveLayer(id, rows.length - 1 - to)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const from = drop ? rows.findIndex((l) => l.id === drop.id) : -1
  return (
    <ul className={s.list}>
      {rows.map((l, i) => (
        <LayerItem
          key={l.id}
          layer={l}
          index={rows.length - 1 - i}
          count={rows.length}
          selected={l.id === selectedId}
          drop={drop && drop.to === i && drop.to !== from ? (drop.to > from ? 'below' : 'above') : undefined}
          onDrag={(e) => drag(e, l.id, i)}
        />
      ))}
    </ul>
  )
}

function LayerItem({
  layer,
  index,
  count,
  selected,
  drop,
  onDrag,
}: {
  layer: Layer
  index: number
  count: number
  selected: boolean
  drop?: 'above' | 'below'
  onDrag(e: ReactPointerEvent<HTMLElement>): void
}) {
  const Icon = ICONS[layer.type]
  const title = layerTitle(layer)
  const { select, setValue } = useEditor.getState()
  return (
    <li
      className={s.item}
      data-selected={selected || undefined}
      data-hidden={!layer.visible || undefined}
      data-drop={drop}
    >
      <button
        type="button"
        className={s.itemMain}
        data-row="layer"
        data-id={layer.id}
        aria-current={selected || undefined}
        onPointerDown={onDrag}
        // Selected already, so the next click is about what it says.
        onClick={() => (selected && layer.type === 'text' ? editText(layer.id) : select({ layerId: layer.id }))}
      >
        <span className={s.itemGlyph}>
          <Icon size={14} />
        </span>
        <span>{title}</span>
      </button>
      <IconButton
        label={`${layer.visible ? 'Hide' : 'Show'} ${title}`}
        className={layer.visible ? s.onHover : undefined}
        onClick={() => setValue(`layers.${layer.id}.visible`, !layer.visible)}
      >
        {layer.visible ? <Eye size={14} /> : <EyeOff size={14} />}
      </IconButton>
      <Menu
        align="end"
        trigger={
          <IconButton label={`More for ${title}`} className={s.onHover}>
            <Ellipsis size={14} />
          </IconButton>
        }
        items={[
          { label: 'Bring forward', disabled: index === count - 1, onSelect: () => moveLayer(layer.id, index + 1) },
          { label: 'Send backward', disabled: index === 0, onSelect: () => moveLayer(layer.id, index - 1) },
          'rule',
          { label: 'Duplicate', shortcut: 'D', icon: <Copy size={14} />, onSelect: () => duplicateLayer(layer) },
          { label: 'Delete', icon: <Trash2 size={14} />, onSelect: () => removeRow('layer', layer.id, () => deleteLayer(layer.id)) },
        ]}
      />
    </li>
  )
}

/* ------------------------------------------------------------- properties */

function LayerProperties({ layer }: { layer: Layer }) {
  const path = `layers.${layer.id}`
  return (
    <>
      {layer.type === 'text' && <TextProperties layer={layer} path={path} />}
      {layer.type === 'glass' && <GlassProperties path={path} />}
      {layer.type === 'image' && <ImageProperties assetId={layer.assetId} path={path} />}
      <SegmentedRow
        path={`${path}.depth`}
        label="Depth"
        options={[
          { value: 'front', label: 'In front' },
          { value: 'behind', label: 'Behind devices' },
        ]}
      />
      <NumberRow path={`${path}.opacity`} label="Opacity" min={0} max={1} reset={1} />
      <More id={`layer-${layer.type}`}>
        {layer.type === 'text' && <TextDetails layer={layer} path={path} />}
        {layer.type === 'glass' && <GlassDetails path={path} />}
        <NumberRow path={`${path}.blur`} label="Blur" min={0} max={1} reset={0} />
        <NumberRow
          path={`${path}.rotation`}
          label="Rotation"
          min={-180}
          max={180}
          hardMin={-3600}
          hardMax={3600}
          step={1}
          reset={0}
        />
        <NumberRow
          path={`${path}.x`}
          label="Across"
          min={0}
          max={1}
          hardMin={-2}
          hardMax={3}
          step={0.001}
          reset={0.5}
        />
        <NumberRow
          path={`${path}.y`}
          label="Down"
          min={0}
          max={1}
          hardMin={-2}
          hardMax={3}
          step={0.001}
          reset={0.5}
        />
      </More>
    </>
  )
}

function TextProperties({ layer, path }: { layer: TextLayer; path: string }) {
  const assets = useEditor((x) => x.project.assets)
  const [lightest, boldest] = fontWeights(layer.font, assets)
  return (
    <>
      <TextArea
        id={TEXT_FIELD}
        aria-label="Text"
        rows={2}
        value={layer.text}
        onChange={(e) => useEditor.getState().setValue(`${path}.text`, e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          // The next arrow key is about where the words stand, as it is on their row.
          document.querySelector<HTMLElement>(`[data-row="layer"][data-id="${layer.id}"]`)?.focus()
        }}
      />
      <FontPicker layer={layer} />
      <NumberRow
        path={`${path}.size`}
        label="Size"
        min={0.01}
        max={0.4}
        hardMin={0.005}
        hardMax={1}
        step={0.001}
        curve={1.6}
        reset={0.08}
      />
      {boldest > lightest && (
        <NumberRow path={`${path}.weight`} label="Weight" min={lightest} max={boldest} step={10} reset={600} />
      )}
      <ColorRow path={`${path}.color`} label="Colour" along={{ [`${path}.colorChosen`]: true }} />
      <SegmentedRow
        path={`${path}.align`}
        label="Align"
        options={[
          { value: 'left', label: <TextAlignStart size={14} />, title: 'Align left' },
          { value: 'center', label: <TextAlignCenter size={14} />, title: 'Align centre' },
          { value: 'right', label: <TextAlignEnd size={14} />, title: 'Align right' },
        ]}
      />
    </>
  )
}

const TextDetails = ({ layer: { font, fit, text }, path }: { layer: TextLayer; path: string }) => (
  <>
    <Toggle
      label="Shrink to fit"
      checked={fit !== null}
      onChange={(on) => useEditor.getState().setValue(`${path}.fit`, on ? text : null)}
    />
    <NumberRow
      path={`${path}.tracking`}
      label="Letter spacing"
      min={-0.1}
      max={0.4}
      hardMin={-0.2}
      hardMax={1}
      step={0.005}
      reset={fontTracking(font)}
    />
    <NumberRow path={`${path}.leading`} label="Line height" min={0.8} max={2} hardMin={0.5} hardMax={3} reset={1.05} />
    <NumberRow
      path={`${path}.width`}
      label="Wrap at"
      min={0}
      max={1}
      hardMax={2}
      reset={0}
    />
    <NumberRow
      path={`${path}.reveal`}
      label="Reveal"
      title="Animate from 0 to 100% to bring the words in"
      min={0}
      max={1}
      reset={1}
    />
    <ToggleRow path={`${path}.italic`} label="Italic" />
  </>
)

const GlassProperties = ({ path }: { path: string }) => (
  <>
    <NumberRow
      path={`${path}.w`}
      label="Width"
      min={0.02}
      max={2}
      hardMin={0.005}
      hardMax={4}
      step={0.005}
      curve={1.5}
    />
    <NumberRow
      path={`${path}.h`}
      label="Height"
      min={0.02}
      max={1}
      hardMin={0.005}
      hardMax={4}
      step={0.005}
      curve={1.5}
    />
    <NumberRow path={`${path}.radius`} label="Roundness" min={0} max={1} reset={1} />
    <NumberRow path={`${path}.refraction`} label="Refraction" min={0} max={2} reset={0.6} />
    <NumberRow path={`${path}.frost`} label="Frost" min={0} max={1} reset={0.15} />
  </>
)

const GlassDetails = ({ path }: { path: string }) => (
  <>
    <ColorRow path={`${path}.tint`} label="Tint" />
    <NumberRow path={`${path}.tintAmount`} label="Tint strength" min={0} max={1} reset={0.06} />
    <NumberRow path={`${path}.bevel`} label="Rim" min={0} max={1} reset={0.35} />
    <NumberRow path={`${path}.dispersion`} label="Colour fringe" min={0} max={1} reset={0.2} />
    <NumberRow path={`${path}.highlight`} label="Highlight" min={0} max={2} reset={0.8} />
    <NumberRow path={`${path}.shadow`} label="Shadow" min={0} max={1} reset={0.25} />
  </>
)

function ImageProperties({ assetId, path }: { assetId: string | null; path: string }) {
  const thumbnail = useThumbnail(assetId)
  const shadow = useEditor((x) => pictureShadow(assetById(x, assetId) ?? {}))
  const replace = async () => {
    const [asset] = await pickFiles('image')
    if (!asset) return
    // One step, and in the shot the layer is in, which need not be the one on screen any more.
    useEditor.getState().commit((p) => {
      addAsset(p, asset)
      const layer = p.shots.flatMap((x) => x.layers).find((l) => path === `layers.${l.id}`)
      if (layer?.type !== 'image') return
      if (!layer.assetId) layer.shadow = pictureShadow(asset)
      layer.assetId = asset.id
    })
  }
  return (
    <>
      <Button wide onClick={() => void replace()}>
        {thumbnail && <img className={s.inlineThumb} src={thumbnail} alt="" />}
        {assetId ? 'Replace image' : 'Choose image'}
      </Button>
      <NumberRow
        path={`${path}.size`}
        label="Size"
        min={0.01}
        max={1}
        hardMin={0.005}
        hardMax={4}
        step={0.001}
        curve={1.6}
        reset={0.1}
      />
      <NumberRow path={`${path}.radius`} label="Roundness" min={0} max={1} reset={0} />
      <NumberRow path={`${path}.shadow`} label="Shadow" min={0} max={1} reset={shadow} />
    </>
  )
}
