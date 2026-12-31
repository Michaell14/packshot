import { type Bezier, EASES, type Ease, type Shot, curveFrom, ease as evaluate, fitEase, limitsOf } from '@packshot/core'
import { Spline } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef } from 'react'
import { currentShot, useEditor } from '@/store/store'
import { Button, Pair, Popover, Scrub, rove } from '@/ui'
import { bare } from '@/ui/number'
import { seconds, unitOf } from '../units'
import { reducedMotion } from '../viewport/gesture'
import { easeKeys, keyId, pickedKeys, select, setKey, shiftKeys } from './keys'
import s from './timeline.module.css'
import { type Edit, followPointer, startEdit, useView } from './view'

/** Curve of the selected keyframes: a named one, or handles pulled by hand. */

const NAMED: { id: string; name: string; title?: string }[] = [
  { id: 'smooth', name: 'Smooth' },
  { id: 'flow', name: 'Flow', title: 'Runs on through this keyframe when the next one leads the same way' },
  { id: 'linear', name: 'Even' },
  { id: 'in', name: 'Speed up' },
  { id: 'out', name: 'Slow down' },
  { id: 'expo', name: 'Sharp' },
  { id: 'back', name: 'Overshoot' },
  { id: 'spring', name: 'Spring' },
  { id: 'hold', name: 'Hold' },
]

/** These two are not beziers, so they have no handles to pull. */
const FIXED = new Set(['spring', 'hold'])

const sample = (kind: Ease, n: number) => Array.from({ length: n + 1 }, (_, i) => evaluate(kind, i / n))

function curvePath(kind: Ease, n: number, x: (v: number) => number, y: (v: number) => number): string {
  if (kind === 'hold') return `M${x(0)} ${y(0)}H${x(1)}V${y(1)}`
  return sample(kind, n)
    .map((v, i) => `${i ? 'L' : 'M'}${x(i / n).toFixed(2)} ${y(v).toFixed(2)}`)
    .join('')
}

const SMALL = {
  ...Object.fromEntries(NAMED.map(({ id }) => [id, curvePath(id as Ease, 24, (v) => 4 + v * 26, (v) => 19 - v * 14)])),
  // On its own it would look like the smooth one. What tells them apart is a key in the middle that it passes.
  flow: 'M4 20C10 20 13 15.5 17 12S24 4 30 4M19.2 12a2.2 2.2 0 1 0-4.4 0a2.2 2.2 0 1 0 4.4 0',
}

/* The graph shows a little below 0 and above 1, for curves that overshoot. */
const SIZE = 220
const HEIGHT = 170
const LOW = -0.35
const HIGH = 1.35
const gx = (v: number) => 10 + v * (SIZE - 20)
const gy = (v: number) => HEIGHT - ((v - LOW) / (HIGH - LOW)) * HEIGHT
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const tidy = (v: number) => Math.round(v * 100) / 100

function Graph({ ids, ease }: { ids: ReadonlySet<string>; ease: Ease }) {
  const fixed = typeof ease === 'string' && FIXED.has(ease)
  const handles = useMemo<Bezier>(
    () => (typeof ease === 'string' ? fitEase(EASES[ease] ?? EASES.smooth) : ease),
    [ease],
  )
  const moved = (index: 0 | 1, x: number, y: number): Bezier => {
    const next = handles.map(tidy) as Bezier
    next[index * 2] = tidy(clamp(x, 0, 1))
    next[index * 2 + 1] = tidy(clamp(y, LOW, HIGH))
    return next
  }

  const drag = (e: PointerEvent<SVGCircleElement>, index: 0 | 1) => {
    if (e.button !== 0) return
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
    const edit = startEdit()
    followPointer(e, {
      move: (ev) => {
        const x = (((ev.clientX - box.left) / box.width) * SIZE - 10) / (SIZE - 20)
        const y = HIGH - ((ev.clientY - box.top) / box.height) * (HIGH - LOW)
        edit.set(easeKeys(ids, moved(index, x, y)))
      },
      end: edit.end,
      cancel: edit.cancel,
    })
  }

  const key = (e: KeyboardEvent, index: 0 | 1) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const step = e.shiftKey ? 0.1 : 0.02
    const next = moved(index, handles[index * 2] + by[0] * step, handles[index * 2 + 1] + by[1] * step)
    useEditor.getState().commit(easeKeys(ids, next), { merge: 'key-ease' })
  }

  return (
    <svg className={s.graph} viewBox={`0 0 ${SIZE} ${HEIGHT}`} role="group" aria-label="Curve">
      <path className={s.graphGrid} d={`M${gx(0)} ${gy(0)}H${gx(1)}M${gx(0)} ${gy(1)}H${gx(1)}`} />
      <path className={s.graphEven} d={`M${gx(0)} ${gy(0)}L${gx(1)} ${gy(1)}`} />
      <path className={s.graphCurve} d={curvePath(ease, 64, gx, gy)} />
      {!fixed &&
        ([0, 1] as const).map((i) => {
          const [x, y] = [handles[i * 2], handles[i * 2 + 1]]
          return (
            <g key={i}>
              <path className={s.graphArm} d={`M${gx(i)} ${gy(i)}L${gx(x)} ${gy(y)}`} />
              <circle
                className={s.graphHandle}
                cx={gx(x)}
                cy={gy(y)}
                r={5.5}
                role="slider"
                tabIndex={0}
                aria-label={i ? 'Arriving' : 'Leaving'}
                aria-valuemin={LOW * 100}
                aria-valuemax={HIGH * 100}
                aria-valuenow={Math.round(y * 100)}
                aria-valuetext={`${Math.round(x * 100)} percent of the time, ${Math.round(y * 100)} percent of the way`}
                onPointerDown={(e) => drag(e, i)}
                onKeyDown={(e) => key(e, i)}
              />
            </g>
          )
        })}
    </svg>
  )
}

/** A dot that travels the way the animation will. */
function Preview({ ease }: { ease: Ease }) {
  const dot = useRef<HTMLElement>(null)
  useEffect(() => {
    if (reducedMotion.matches) return
    const travel = sample(ease, 40).map((v) => ({ left: `${v * 100}%` }))
    const last = travel[travel.length - 1]
    const run = dot.current!.animate([...travel, ...Array.from({ length: 20 }, () => last)], {
      duration: 1600,
      iterations: Number.POSITIVE_INFINITY,
    })
    return () => run.cancel()
  }, [ease])
  return (
    <div className={s.preview} aria-hidden="true">
      <i ref={dot} />
    </div>
  )
}

const same = (a: Ease, b: Ease) => String(a) === String(b)

/** When a key is, and what the field is then. */
function KeyFields({ shot, path, t }: { shot: Shot; path: string; t: number }) {
  const { fps } = useEditor((x) => x.project.canvas)
  const work = useRef<{ edit: Edit; at: number }>(null)
  const track = shot.tracks[path]
  const { v } = track.find((k) => keyId(path, k.t) === keyId(path, t))!
  // The slider covers what the field does in this shot, and some more.
  const [least, most] = limitsOf(path)
  const range = useMemo(() => {
    const values = track.map((k) => k.v).filter((x) => typeof x === 'number')
    const [lo, hi] = [Math.min(...values), Math.max(...values)]
    const spare = Math.max((hi - lo) / 2, Math.abs(hi) / 2, 0.05)
    return { min: Math.max(least, lo - spare), max: Math.min(most, hi + spare) }
    // Not while it changes, or the slider would run away from the hand.
  }, [path, track.length])
  const begin = () => {
    const edit = startEdit()
    work.current = { edit, at: t }
    return { end: edit.end, cancel: edit.cancel }
  }
  const move = (to: number) => {
    const { edit, at } = work.current!
    select(shiftKeys(edit, [keyId(path, at)], to - at))
  }
  return (
    <Pair>
      <Scrub label="Time" value={t} min={0} max={shot.duration} step={1 / fps} format={seconds} onBegin={begin} onChange={move} />
      {typeof v === 'number' && (
        <Scrub
          label="Value"
          value={v}
          {...range}
          hardMin={least}
          hardMax={most}
          step={(range.max - range.min) / 200}
          format={unitOf(path, shot) ?? bare(2)}
          onBegin={begin}
          onChange={(to) => work.current!.edit.set(setKey(path, t, to))}
        />
      )}
    </Pair>
  )
}

function Editor() {
  const ids = useView((v) => v.selected)
  const shot = useEditor(currentShot)
  const picked = pickedKeys(shot, ids)
  const fields = picked.length === 1 && <KeyFields shot={shot} path={picked[0].path} t={picked[0].key.t} />
  // The last key of a row leads nowhere, so its curve has nothing to shape.
  const keys = picked.filter(({ path, key }) => key !== shot.tracks[path].at(-1))
  if (!keys.length)
    return (
      <div className={s.easing}>
        {fields}
        <p className={s.hint}>No keyframe follows this one. Select the one before it to change how it arrives.</p>
      </div>
    )
  const { path, key } = keys[0]
  const { ease } = key
  const mixed = keys.some((k) => !same(k.key.ease, ease))
  const choose = (i: number) => useEditor.getState().commit(easeKeys(ids, NAMED[i].id as Ease))
  const chosen = mixed ? -1 : NAMED.findIndex(({ id }) => id === ease)
  const shape = curveFrom(shot.tracks[path], shot.tracks[path].indexOf(key), path)
  return (
    <div className={s.easing}>
      {fields}
      <Graph ids={ids} ease={shape} />
      <Preview ease={shape} />
      <div className={s.eases} role="radiogroup" aria-label="Curves">
        {NAMED.map(({ id, name, title }, i) => (
          <button
            key={id}
            type="button"
            role="radio"
            title={title}
            aria-checked={i === chosen}
            tabIndex={i === Math.max(0, chosen) ? 0 : -1}
            onClick={() => choose(i)}
            onKeyDown={(e) => rove(e, i, NAMED.length, 3, choose)}
          >
            <svg viewBox="0 0 34 24" aria-hidden="true">
              <path d={SMALL[id as keyof typeof SMALL]} />
            </svg>
            {name}
          </button>
        ))}
      </div>
      {mixed && <p className={s.hint}>These keyframes have different curves. A change applies to all of them.</p>}
    </div>
  )
}

export function EaseButton() {
  const open = useView((v) => v.easing)
  return (
    <Popover
      side="top"
      align="end"
      label="Curve"
      open={open}
      onOpenChange={(easing) => useView.setState({ easing })}
      trigger={
        <Button variant="ghost">
          <Spline size={14} />
          Curve
        </Button>
      }
    >
      <Editor />
    </Popover>
  )
}
