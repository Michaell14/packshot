import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ExportResult } from '@/engine/export'
import { canDragOut, dragOut } from './drag-out'
import s from './export.module.css'
import { Painted } from './Formats'
import type { Size } from './settings'
import { hang, NARROWEST } from './sheet'
import { useFileUrl } from './use-file-url'

/** Pixels between two pictures, and those a caption takes. */
const GAP = 14
const CAPTION = 38
/** More pictures than this are too small to be written under. */
const CAPTIONED = 16

export interface Sheeted extends Size {
  name: string
  /** How it will look. */
  glance?: OffscreenCanvas
  /** The finished file. */
  print?: ExportResult
}

interface SheetProps {
  pictures: Sheeted[]
  /** The one being rendered now, which develops in the canvas `live`. */
  current?: number
  live: RefObject<HTMLCanvasElement | null>
  /** Nothing is made yet, so what is on show is not waiting for anything. */
  planned: boolean
  clear: boolean
  chosen: number | null
  onChoose(index: number): void
}

/** Every picture of an export next to the others. They fill one by one, and lie there to be taken away in the end. */
export function Sheet({ pictures, current, live, planned, clear, chosen, onChoose }: SheetProps) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = box.current!
    const measure = () => setRoom({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(el)
    return () => sizes.disconnect()
  }, [])
  const captioned = pictures.length <= CAPTIONED
  const key = pictures.map((p) => p.width / p.height).join()
  const { rows, heights } = useMemo(
    () => hang(key.split(',').map(Number), room, GAP, captioned ? CAPTION : 0),
    [key, room, captioned],
  )
  return (
    <div ref={box} className={s.sheet} style={{ gap: GAP }} role="group" aria-label="Pictures of this export">
      {rows.map((row, n) => (
        <div key={row[0]} style={{ gap: GAP }}>
          {row.map((i) => {
            const picture = pictures[i]
            const { width, height, print } = picture
            const ratio = width / height
            const size = { width: heights[n] * ratio, height: heights[n] }
            const caption = (
              <>
                <span>{picture.name}</span>
                <small>
                  {width} × {height}
                </small>
              </>
            )
            return (
              <figure
                key={i}
                style={{ width: heights[n] * Math.max(ratio, NARROWEST) }}
                data-waiting={(!planned && !print && i !== current) || undefined}
              >
                <div className={s.print} style={size} data-transparent={clear || undefined}>
                  {print ? (
                    <Print file={print} chosen={i === chosen} onChoose={() => onChoose(i)} />
                  ) : (
                    <>
                      {picture.glance && <Painted picture={picture.glance} />}
                      {i === current && <canvas ref={live} data-live={i} />}
                    </>
                  )}
                </div>
                {captioned && (
                  <figcaption>
                    {print ? (
                      <button type="button" aria-pressed={i === chosen} onClick={() => onChoose(i)}>
                        {caption}
                      </button>
                    ) : (
                      caption
                    )}
                  </figcaption>
                )}
              </figure>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/** The button under it does the same for people without a mouse. */
function Print({ file, chosen, onChoose }: { file: ExportResult; chosen: boolean; onChoose(): void }) {
  const url = useFileUrl(file.blob)
  return url && <img src={url} alt="" decoding="async" data-chosen={chosen || undefined} onClick={onChoose} {...(canDragOut() && dragOut(file))} />
}
