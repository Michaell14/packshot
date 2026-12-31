import { type Crop, cropOf, layoutSource } from '@packshot/core'
import { ArrowLeftRight, ChevronDown, Laptop, LayoutTemplate } from 'lucide-react'
import { useMemo, useState } from 'react'
import { currentShot, useEditor } from '@/store/store'
import { Button, IconButton, Pair, Popover, Scrub, Segmented, useRove } from '@/ui'
import { chooseCrop, layOutAgain, setCanvas } from '../formats'
import { SIZE_GROUPS, ratioName } from './sizes'
import s from './studio.module.css'

const LIMIT = 8192

/** Counts how often the sizes were opened, so that each time is an undo step of its own. */
let visits = 0

/** A small rectangle in the right proportions. */
function Shape({ width, height }: { width: number; height: number }) {
  const k = 16 / Math.max(width, height)
  return (
    <span className={s.shape}>
      <i style={{ width: width * k, height: height * k }} />
    </span>
  )
}

/** How the wide device of the open shot stands in this format, or null where there is no choice. */
function useCrop() {
  const shot = useEditor(currentShot)
  const aspect = useEditor((x) => x.project.canvas.width / x.project.canvas.height)
  return useMemo(() => cropOf(shot, aspect), [shot, aspect])
}

const CROPS: { value: Crop['as']; label: string }[] = [
  { value: 'closer', label: 'Closer' },
  { value: 'whole', label: 'Whole device' },
]

/** Output size of the whole project, and beside it how a wide device stands in a tall one. */
export function CanvasPicker() {
  const crop = useCrop()
  return (
    <>
      <Sizes crop={crop} />
      {crop && (
        <IconButton
          label="Whole device"
          pressed={crop === 'whole'}
          onClick={() => chooseCrop(crop === 'whole' ? 'closer' : 'whole')}
        >
          <Laptop size={14} />
        </IconButton>
      )}
    </>
  )
}

function Sizes({ crop }: { crop: Crop['as'] | null }) {
  const { width, height } = useEditor((x) => x.project.canvas)
  const [open, setOpen] = useState(false)
  const sizes = useRove()
  const source = useEditor((x) => layoutSource(x.project))
  const set = (width: number, height: number) => setCanvas({ width, height })
  // A width and then a height are one size, however long the second takes to type.
  const type = (width: number, height: number) => setCanvas({ width, height }, `canvas:${visits}`)
  const size = { min: 320, max: 4096, hardMin: 16, hardMax: LIMIT, step: 1 }
  return (
    <Popover
      label="Canvas size"
      align="center"
      open={open}
      onOpenChange={(on) => {
        if (on) visits++
        setOpen(on)
      }}
      trigger={
        <Button variant="ghost" aria-label={`Canvas size: ${width} by ${height}`}>
          <Shape width={width} height={height} />
          <span className={s.dimensions}>
            {width} × {height}
          </span>
          <ChevronDown size={12} />
        </Button>
      }
    >
      <div className={s.canvasPicker}>
        <div role="listbox" aria-label="Sizes" {...sizes}>
          {SIZE_GROUPS.map(({ title, sizes }) => (
            <div key={title} role="group" aria-label={title}>
              {sizes.map(({ name, label = name, width: w, height: h }) => (
                <button
                  key={name}
                  type="button"
                  role="option"
                  aria-selected={w === width && h === height}
                  onClick={() => {
                    set(w, h)
                    setOpen(false)
                  }}
                >
                  <Shape width={w} height={h} />
                  <span>{label}</span>
                  <small>
                    {w} × {h}
                  </small>
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className={s.customSize}>
          <Pair>
            <Scrub label="W" value={width} onChange={(v) => type(v, height)} {...size} />
            <Scrub label="H" value={height} onChange={(v) => type(width, v)} {...size} />
          </Pair>
          <IconButton label="Swap sides" onClick={() => set(height, width)}>
            <ArrowLeftRight size={14} />
          </IconButton>
        </div>
        {crop && <Segmented label="Device in this format" value={crop} onChange={chooseCrop} options={CROPS} />}
        {source && (
          <Button variant="ghost" onClick={layOutAgain}>
            <LayoutTemplate size={14} />
            Lay out like {ratioName(source) ?? 'the other format'}
          </Button>
        )}
      </div>
    </Popover>
  )
}
