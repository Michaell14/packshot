import { type Shot, totalDuration } from '@packshot/core'
import { type KeyboardEvent, type PointerEvent, useEffect, useState } from 'react'
import { currentShot, useEditor } from '@/store/store'
import { AreaRow } from './AreaRow'
import { KeyTracks } from './KeyTracks'
import { LayerRows } from './LayerRows'
import { MusicRow } from './Music'
import { MarkerButton, Playhead, Ruler } from './Ruler'
import { ShotActions, ShotStrip } from './ShotStrip'
import { Transport } from './Transport'
import { select } from './keys'
import { rowsOf } from './names'
import s from './timeline.module.css'
import {
  MUSIC,
  PAD,
  ROW,
  RULER,
  STRIP,
  contentWidth,
  followPinch,
  followPointer,
  grownHeight,
  keepHeight,
  openingHeight,
  pixelAt,
  scroller,
  usePps,
  useView,
  zoomBy,
} from './view'

const SHORTEST = 136
const fitHeight = (h: number) => Math.round(Math.min(innerHeight * 0.6, Math.max(SHORTEST, h)))

/** Drag the top edge to make room for more rows. */
function Resizer({ height, onChange }: { height: number; onChange(height: number): void }) {
  const press = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    followPointer(e, {
      move: (_, __, dy) => onChange(fitHeight(height - dy)),
      end: () => {},
      cancel: () => onChange(height),
    })
  }
  const key = (e: KeyboardEvent) => {
    const by = { ArrowUp: 24, ArrowDown: -24 }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    onChange(fitHeight(height + by))
  }
  return (
    <div
      className={s.resizer}
      role="separator"
      tabIndex={0}
      aria-orientation="horizontal"
      aria-label="Timeline height"
      aria-valuenow={height}
      aria-valuemin={SHORTEST}
      aria-valuemax={fitHeight(Number.POSITIVE_INFINITY)}
      onPointerDown={press}
      onKeyDown={key}
    />
  )
}

/** Keeps the store in step with the scrolling element, and the playhead in sight. */
function useScroller() {
  const [visible, setVisible] = useState(0)
  useEffect(() => {
    const el = scroller.current!
    const measure = () => {
      // Sizes are told once more after the timeline has left the page, where it has none. What is kept here outlives it.
      if (!el.isConnected) return
      const gutter = Number.parseFloat(getComputedStyle(el).getPropertyValue('--gutter'))
      useView.setState({ lanes: Math.max(1, el.clientWidth - gutter), gutter })
      setVisible(el.clientHeight - RULER - STRIP - MUSIC)
    }
    const sizes = new ResizeObserver(measure)
    sizes.observe(el)

    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      // Without this the browser zooms the page.
      e.preventDefault()
      // A notch of a mouse wheel counts for a hundred steps of a trackpad, which would be far too much at once.
      const by = Math.min(50, Math.max(-50, e.deltaY))
      zoomBy(Math.exp(-by * 0.006), e.clientX - el.getBoundingClientRect().left - useView.getState().gutter)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    const pinch = followPinch(el)

    const follow = useEditor.subscribe((x, before) => {
      if (x.time === before.time) return
      const { lanes, scale } = useView.getState()
      if (scale === null) return
      const at = pixelAt(x.time)
      if (at >= 0 && at <= lanes) return
      // Turn the page while playing. Otherwise move no further than needed.
      el.scrollLeft += x.playing || at < 0 ? at - PAD : at - lanes + PAD
    })
    return () => {
      sizes.disconnect()
      el.removeEventListener('wheel', wheel)
      pinch()
      follow()
    }
  }, [])
  return visible
}

/** Ruler, shots, keyframes and music. */
export function Tracks() {
  const total = useEditor((x) => totalDuration(x.project))
  const shotId = useEditor((x) => x.shotId)
  const areas = useEditor((x) => currentShot(x).motion.areas.length > 0)
  const layers = useEditor((x) => currentShot(x).layers.length) * ROW
  const pps = usePps()
  const visible = useScroller()

  // Keys are picked within one shot.
  useEffect(() => () => select([]), [shotId])

  /** How far the keyframes are scrolled, which stand below the bars of the layers. */
  const scrollY = (el: HTMLElement) => Math.max(0, el.scrollTop - layers)
  useEffect(() => useView.setState({ scrollY: scrollY(scroller.current!) }), [layers])

  return (
    <div className={s.body}>
      <div
        ref={scroller}
        className={s.scroll}
        onScroll={(e) => useView.setState({ scrollX: e.currentTarget.scrollLeft, scrollY: scrollY(e.currentTarget) })}
      >
        <div className={s.content} style={{
            width: `calc(var(--gutter) + ${contentWidth(total, pps)}px)`,
            ['--above' as string]: `${RULER + STRIP + (areas ? ROW : 0)}px`,
          }}
        >
          <div className={s.rulerRow} style={{ height: RULER }}>
            <div className={s.corner}>
              <MarkerButton />
            </div>
            <Ruler />
          </div>
          <div className={s.stripRow} style={{ top: RULER, height: STRIP }}>
            <ShotActions />
            <ShotStrip />
          </div>
          {areas && <AreaRow />}
          {layers > 0 && <LayerRows />}
          <KeyTracks height={visible - (areas ? ROW : 0)} />
          <MusicRow />
        </div>
      </div>
      <Playhead />
    </div>
  )
}

function countRows() {
  const shot = currentShot(useEditor.getState())
  return rowsOf(shot, useView.getState().closed).length + shot.layers.length + (shot.motion.areas.length ? 1 : 0)
}
const opening = () => fitHeight(openingHeight(countRows()))

/** How many things have rows of their own. */
const animatedIn = ({ tracks, layers, motion }: Shot) =>
  Object.keys(tracks).length + layers.length + (motion.areas.length ? 1 : 0)

/** The bottom panel of the wide layout. Phones show its parts in the sheet instead. */
export function Timeline() {
  const [height, setHeight] = useState(opening)
  const projectId = useEditor((x) => x.project.id)
  const shotId = useEditor((x) => x.shotId)
  const animated = useEditor((x) => animatedIn(currentShot(x)))
  // Never smaller while somebody works on a film, and larger only for what they add: the picture changes its size.
  useEffect(() => setHeight(opening()), [projectId])
  const [seen, setSeen] = useState({ shotId, animated })
  // While it renders, so that new rows find their room at once and only need to be scrolled to when there is too little.
  if (seen.shotId !== shotId || seen.animated !== animated) {
    setSeen({ shotId, animated })
    if (seen.shotId === shotId && animated > seen.animated) setHeight(fitHeight(grownHeight(height, countRows())))
  }
  const resize = (to: number) => {
    setHeight(to)
    keepHeight(to)
  }
  return (
    <div className={s.timeline} style={{ height }}>
      <Resizer height={height} onChange={resize} />
      <Transport />
      <Tracks />
    </div>
  )
}
