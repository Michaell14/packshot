import { type Background, evaluateShot } from '@packshot/core'
import { type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, useEffect, useId, useRef, useState } from 'react'
import { getEngine } from '@/store/engine'
import { currentShot, localTime, useEditor } from '@/store/store'
import { holdPointer } from '@/ui'
import { degrees, times, unitOf } from '../../units'
import { useLooking } from '../../viewport/alone'
import { onFrame } from '../../viewport/frames'
import { Gesture } from '../../viewport/gesture'
import { type Hold, PAPER, type Point, coneOf, depthAfter, freeSpot, holdAt, planOf, planeAt, steps } from './geometry'
import { type Lamp, lampsOf } from './lamps'
import s from './plan.module.css'

const HEIGHT = 194
/** Where the camera aims, from the top. */
const MIDDLE = 84
/** The circle the lamps stand on, flattened, and the part of it at floor level that the key light moves on. */
const DEEP = 66
const FLOOR = 0.78
/** The view from the side, in the corner the circle leaves: how far in it is, how far down, and what goes around it. */
const SIDE = { x: 17, y: 94, device: 9, camera: 46, light: 31 }
/** The camera can go below the floor. There it is shown at the end of its arc. */
const LOWEST = -14
const RAD = Math.PI / 180
/** Pictures of the plan in a second while a film plays. */
const PACE = 15

const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180
const between = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const line = (points: readonly (readonly [number, number])[]) =>
  points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

/** Hands and keys go by whole steps, by ten of them with Shift, and by a tenth of one with Alt, as in the number fields. */
const isFine = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean }) => e.altKey || e.ctrlKey || e.metaKey
const onGrid = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(4))

/** What a hand takes hold of, and the rows that say the same in numbers. */
const GRIPS = {
  camera: ['camera.yaw', 'camera.zoom', 'camera.lens'],
  key: ['lighting.key.azimuth', 'lighting.key.elevation', 'lighting.key.intensity'],
  cameraHeight: ['camera.pitch'],
  keyHeight: ['lighting.key.elevation'],
  focus: ['focus.distance', 'focus.range', 'focus.strength'],
  rig: ['lighting.rotation'],
}
type Grip = keyof typeof GRIPS

const NAMES: Record<Grip, string> = {
  camera: 'Camera',
  key: 'Key light',
  cameraHeight: 'Camera height',
  keyHeight: 'Key light height',
  focus: 'Focus',
  rig: 'Turn the lights',
}

function light(grip: Grip | null) {
  for (const row of document.querySelectorAll('[data-path][data-lit]')) row.removeAttribute('data-lit')
  for (const path of grip ? GRIPS[grip] : [])
    for (const row of document.querySelectorAll(`[data-path="${path}"]`)) row.setAttribute('data-lit', '')
}

/** Changes made with a key are a step of their own. */
function change(values: Record<string, unknown>) {
  const gesture = new Gesture()
  gesture.set(values)
  gesture.end()
}

/** Distance of the focus from the lens in sizes of the device, wherever the engine has found it. */
function useFocusDistance(): number | null {
  const [distance, setDistance] = useState(() => getEngine()?.framing()?.focusDistance ?? null)
  useEffect(
    () =>
      onFrame(() => {
        const now = getEngine()?.framing()?.focusDistance
        if (now) setDistance((was) => (was && Math.abs(now / was - 1) < 0.002 ? was : now))
      }),
    [],
  )
  return distance
}

function paperPath(width: number) {
  const [left, right, back] = [-width / 2 + 7, width / 2 - 7, -MIDDLE + 7]
  return `M${left} ${PAPER.y} Q${left} ${back} ${left + 56} ${back} H${right - 56} Q${right} ${back} ${right} ${PAPER.y}`
}

/** The paper behind the set, as a stroke of its own colours. */
function Paper({ background, width }: { background: Background; width: number }) {
  const id = useId()
  const { type, gradient, animated } = background
  const stops =
    type === 'gradient'
      ? gradient.stops
      : type === 'animated'
        ? animated.colors.map((color, i, all) => ({ color, pos: i / (all.length - 1) }))
        : null
  const path = paperPath(width)
  const right = width / 2 - 7
  const colour = type === 'color' ? background.color : type === 'image' ? 'var(--text-3)' : 'none'
  return (
    <g className={s.paper}>
      {stops && (
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={-right} x2={right} y1={0} y2={0}>
          {stops.map((stop, i) => (
            <stop key={i} offset={stop.pos} stopColor={stop.color} />
          ))}
        </linearGradient>
      )}
      <path d={path} data-none={type === 'transparent' || undefined} />
      <path d={path} style={{ stroke: stops ? `url(#${id})` : colour }} />
    </g>
  )
}

/** A hand on the way: how far it has come, slower with Alt, and where that is on the plan. */
interface Hand {
  dx: number
  dy: number
  at: Point
  /** Rounds to steps, or to tenths of them. */
  grid(v: number, step: number): number
}

/**
 * The studio from above, and all of it can be moved: the camera towards the
 * device and around it, the plane of focus, the key light and the whole rig.
 * How high the camera and the key light are is in the corner, from the side.
 * It plays along with a film, and with whatever is tried out on the picture.
 * The numbers are in the sections below.
 */
export function StudioPlan() {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(259)
  useEffect(() => {
    // While the panels are put away it has no width, and keeps the one it had.
    const sizes = new ResizeObserver(([entry]) => setWidth((last) => Math.round(entry.contentRect.width) || last))
    sizes.observe(box.current!)
    return () => sizes.disconnect()
  }, [])
  /** What the pointer is on or holds, where its tag goes, and whether it is being moved. */
  const [hand, setHand] = useState<{ grip: Grip; at: Point; held: boolean } | null>(null)
  const paper = useId()

  const trial = useLooking((x) => x.trial)
  const mine = useEditor(currentShot)
  const playhead = useEditor((x) => (x.playing ? Math.floor(localTime(x) * PACE) / PACE : localTime(x)))
  const aspect = useEditor((x) => x.project.canvas.width / x.project.canvas.height)
  const found = useFocusDistance()
  const shot = trial?.shot ?? mine
  const now = evaluateShot(shot, trial?.time ?? playhead)
  const { yaw, pitch, zoom, lens } = now.camera
  const { rotation, key } = now.lighting
  const { focus, background, set } = now

  const plan = planOf(shot, now, aspect)
  const wide = width / 2 - 22
  /** A direction around the set, `out` of the way to the lamps. */
  const at = (deg: number, out = 1): Point => [Math.sin(deg * RAD) * wide * out, Math.cos(deg * RAD) * DEEP * out]

  const sharp = focus.target === 'distance' ? focus.distance : found
  const plane =
    focus.enabled && focus.mode === 'lens' && sharp
      ? { depth: sharp * plan.radius, ...planeAt(plan, sharp * plan.radius, DEEP) }
      : null
  const written = unitOf('focus.distance', shot)!
  const depth = Math.min(40, (focus.range * plan.radius * plan.scale) / Math.max(0.4, Math.cos(pitch * RAD)))
  const lamps = lampsOf(now.lighting.rig).map((lamp) => ({ lamp, points: lampLine(lamp, plan.turn, at) }))
  const lamp = at(key.azimuth + plan.turn, FLOOR * Math.cos(between(key.elevation, 0, 90) * RAD))
  const ring = Array.from({ length: 49 }, (_, i) => at(i * 7.5))

  const side: Point = [-width / 2 + SIDE.x, SIDE.y]
  const raised = (deg: number, out: number): Point => [
    side[0] + Math.cos(deg * RAD) * out,
    side[1] - Math.sin(deg * RAD) * out,
  ]
  const cameraDot = raised(Math.max(LOWEST, pitch), SIDE.camera)
  const lampDot = raised(between(key.elevation, 0, 90), SIDE.light)
  const floor = side[1] + SIDE.device * Math.max(0.2, ...(plan.side?.parts.flat().map(([, y]) => y) ?? []))

  const holds: Hold<Grip>[] = [
    { name: 'camera', lines: [[[0, plan.camera + 5]]], size: 10, reach: 20 },
    { name: 'cameraHeight', lines: [[cameraDot]], size: 5, reach: 12 },
    { name: 'rig', lines: [ring, ...lamps.map((l) => l.points)], size: 0, reach: 9 },
  ]
  if (key.enabled) {
    holds.push({ name: 'key', lines: [[lamp]], size: 8, reach: 16 })
    holds.push({ name: 'keyHeight', lines: [[lampDot]], size: 5, reach: 12 })
  }
  const across: Point[] = plane ? [-1, 1].map((end) => [end * (plane.half + 8), plane.y]) : []
  if (plane) holds.push({ name: 'focus', lines: [across], size: 0, reach: 9 })

  const zoomed = (by: number, grid: Hand['grid']) => ({ 'camera.zoom': between(grid(zoom * by, 0.01), 0.1, 12) })
  const focused = (pixels: number, grid: Hand['grid']) => ({
    'focus.target': 'distance',
    'focus.distance': grid(depthAfter(plan, plane!.depth, pixels) / plan.radius, 0.005),
  })
  /** What a hand does to each, from how things were when it took hold. */
  const pull: Record<Grip, (hand: Hand, from: Point) => Record<string, unknown>> = {
    camera: ({ dx, dy, grid }) => ({ 'camera.yaw': grid(yaw + dx * 0.6, 0.5), ...zoomed(1 / steps(dy), grid) }),
    key: ({ dx, dy, grid }) => {
      const [x, y] = [(lamp[0] + dx) / wide, (lamp[1] + dy) / DEEP]
      return {
        'lighting.key.azimuth': grid(wrap(Math.atan2(x, y) / RAD - plan.turn), 1),
        'lighting.key.elevation': grid(Math.acos(Math.min(1, Math.hypot(x, y) / FLOOR)) / RAD, 1),
      }
    },
    cameraHeight: ({ dx, dy, grid }) => {
      const by = heightAt(cameraDot, dx, dy) - Math.max(LOWEST, pitch)
      return { 'camera.pitch': between(grid(pitch + by, 0.5), -89.9, 89.9) }
    },
    keyHeight: ({ dx, dy, grid }) => ({ 'lighting.key.elevation': between(grid(heightAt(lampDot, dx, dy), 1), 0, 90) }),
    focus: ({ dy, grid }) => focused(dy, grid),
    rig: ({ at: [x, y], grid }, from) => {
      const by = Math.atan2(x / wide, y / DEEP) - Math.atan2(from[0] / wide, from[1] / DEEP)
      return { 'lighting.rotation': grid(wrap(rotation + by / RAD), 1) }
    },
  }
  /** Degrees above the floor of a dot that was moved. Behind the device it stays overhead. */
  const heightAt = ([x, y]: Point, dx: number, dy: number) =>
    Math.atan2(side[1] - y - dy, Math.max(0, x + dx - side[0])) / RAD

  /** Where the tag of a grip goes: over a spot, and over the place on a line where the pointer is. */
  const tagAt = (grip: Grip, [x, y]: Point): Point => {
    const spots = { camera: [0, plan.camera] as Point, key: lamp, cameraHeight: cameraDot, keyHeight: lampDot }
    if (grip === 'focus') return [between(x, across[0]?.[0] ?? x, across[1]?.[0] ?? x), plane?.y ?? y]
    return grip === 'rig' ? at(Math.atan2(x / wide, y / DEEP) / RAD) : spots[grip]
  }
  const live: Record<Grip, () => string> = {
    camera: () => `${times(zoom)}, ${degrees(yaw)}`,
    key: () => `${degrees(key.azimuth)}, ${degrees(key.elevation)} high`,
    cameraHeight: () => `${degrees(pitch)} high`,
    keyHeight: () => `${degrees(key.elevation)} high`,
    focus: () => (sharp ? written(sharp) : ''),
    rig: () => degrees(rotation),
  }

  const placeOf = (e: { clientX: number; clientY: number }): Point => {
    const r = box.current!.getBoundingClientRect()
    return [e.clientX - r.left - width / 2, e.clientY - r.top - MIDDLE]
  }
  const under = (e: ReactPointerEvent | MouseEvent) =>
    holdAt(placeOf(e), holds, 'pointerType' in e && e.pointerType === 'touch')

  const hover = (e: ReactPointerEvent) => {
    if (hand?.held || e.pointerType === 'touch') return
    const grip = under(e)
    if (grip === (hand?.grip ?? null)) return
    light(grip)
    setHand(grip && { grip, at: placeOf(e), held: false })
  }
  const leave = () => {
    if (hand?.held) return
    light(null)
    setHand(null)
  }
  const take = (e: ReactPointerEvent<SVGSVGElement>) => {
    const grip = under(e)
    if (e.button !== 0 || !grip) return
    // The keys go on where the hand left off.
    e.currentTarget.querySelector<SVGElement>(`[data-grip="${grip}"]`)?.focus({ preventScroll: true })
    light(grip)
    const from = placeOf(e)
    const gesture = new Gesture()
    let [x, y, dx, dy] = [e.clientX, e.clientY, 0, 0]
    const move = (ev: PointerEvent) => {
      const pace = isFine(ev) ? 0.1 : 1
      dx += (ev.clientX - x) * pace
      dy += (ev.clientY - y) * pace
      ;[x, y] = [ev.clientX, ev.clientY]
      const to: Point = [from[0] + dx, from[1] + dy]
      gesture.set(pull[grip]({ dx, dy, at: to, grid: gridFor(ev) }, from))
      setHand({ grip, at: to, held: true })
    }
    setHand({ grip, at: from, held: true })
    holdPointer(e.currentTarget, e.pointerId, move, (cancelled) => {
      if (cancelled) gesture.cancel()
      else gesture.end()
      light(null)
      setHand(null)
    })
  }

  /** What every grip says about itself. `onKey` gets steps to the right and up. */
  const slider = (grip: Grip, onKey: (across: number, up: number, grid: Hand['grid']) => Record<string, unknown>) => ({
    role: 'slider',
    tabIndex: 0,
    'data-grip': grip,
    'data-on': hand?.grip === grip || undefined,
    onFocus: () => light(grip),
    onBlur: () => light(null),
    onKeyDown: (e: KeyboardEvent) => {
      const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
      if (!way || e.ctrlKey || e.metaKey) return
      e.preventDefault()
      const k = e.shiftKey ? 5 : e.altKey ? 0.1 : 1
      change(onKey(way[0] * k, way[1] * k, (v, step) => onGrid(v, step / (e.altKey ? 10 : 1))))
    },
  })
  const angle = (value: number, [min, max]: [number, number], text = degrees(value)) => ({
    'aria-valuenow': Math.round(value),
    'aria-valuemin': min,
    'aria-valuemax': max,
    'aria-valuetext': text,
  })

  // The labels, where nothing covers them and they cover nothing.
  const taken: Point[] = lamps.flatMap((l) => l.points)
  if (key.enabled) taken.push(lamp, ...[-9, 9].flatMap((d): Point[] => [[lamp[0] + d, lamp[1]], [lamp[0], lamp[1] + d]]))
  taken.push(cameraDot, [0, plan.camera], [-9, plan.camera + 8], [9, plan.camera + 8])
  if (plane) taken.push(...Array.from({ length: 13 }, (_, i): Point => [across[0][0] * (1 - i / 6), plane.y]))
  const sides = [-1, 1].map((d) => (width / 2 - 7) * d)
  taken.push(...sides.flatMap((x): Point[] => [[x, PAPER.y], [x, PAPER.y - 12]]))
  const label = (text: string, places: (w: number) => [x: number, middle: number][]) => {
    const w = text.length * 5.9
    const boxes = places(w).map(([x, middle]) => ({ x: between(x, 2 - width / 2, width / 2 - w - 2), y: middle - 6, w, h: 12 }))
    const spot = freeSpot(boxes, taken)
    taken.push([spot.x, spot.y + 6], [spot.x + w / 2, spot.y + 6], [spot.x + w, spot.y + 6])
    return { text, x: spot.x, y: spot.y + 10 }
  }
  const lensLabel = label(unitOf('camera.lens', shot)!(lens), (w) => [
    [20, plan.camera + 8],
    [-20 - w, plan.camera + 8],
    [-w / 2, plan.camera + 24],
    [-w / 2, plan.camera - 12],
  ])
  const focusLabel =
    plane &&
    // The tag says it already.
    !(hand?.held && hand.grip === 'focus') &&
    label(written(sharp!), (w) => [
      [plane.half + 17, plane.y],
      [-plane.half - 17 - w, plane.y],
      [plane.half + 8 - w, plane.y - 10],
      [-plane.half - 8, plane.y - 10],
    ])

  const said = hand && (hand.held ? live[hand.grip]() : NAMES[hand.grip])
  const [tagX, tagY] = hand ? tagAt(hand.grip, hand.at) : [0, 0]
  /** Nearer to an edge than this, a tag would be cut. */
  const room = (said?.length ?? 0) * 3.5 + 9

  return (
    <div ref={box} className={s.plan}>
      <svg
        width={width}
        height={HEIGHT}
        viewBox={`${-width / 2} ${-MIDDLE} ${width} ${HEIGHT}`}
        role="group"
        aria-label="The studio from above"
        data-over={hand?.grip}
        onPointerMove={hover}
        onPointerLeave={leave}
        onPointerDown={take}
        // Or the focus would leave the grip again.
        onMouseDown={(e) => e.preventDefault()}
        onDoubleClick={(e) => under(e) === 'rig' && change({ 'lighting.rotation': 0 })}
      >
        <clipPath id={paper}>
          <path d={`${paperPath(width)} V${HEIGHT} H${-width / 2 + 7} Z`} />
        </clipPath>
        {set.id !== 'none' && <ellipse rx={46} ry={34} fill={set.color} className={s.set} />}
        <g clipPath={`url(#${paper})`}>
          <polygon points={line(coneOf(plan, aspect, MIDDLE))} className={s.cone} />
        </g>
        <Paper background={background} width={width} />

        <g
          className={s.rig}
          {...slider('rig', (x, y, grid) => ({ 'lighting.rotation': grid(wrap(rotation + (x + y) * 3), 1) }))}
          aria-label="Lights"
          aria-description="Arrows or drag to turn the lights"
          {...angle(rotation, [-180, 180])}
        >
          <ellipse rx={wide + 6} ry={DEEP + 6} className={s.halo} />
          <ellipse rx={wide} ry={DEEP} className={s.ring} />
          {lamps.map(({ lamp: { color, level }, points }, i) => (
            <LampShape key={i} color={color} points={points} strength={between((level * now.lighting.brightness) / 100, 0, 1.4)} />
          ))}
        </g>

        {plan.devices.map(({ id, color, parts }) =>
          parts.map((points, i) => <polygon key={`${id}${i}`} points={line(points)} fill={color} className={s.device} />),
        )}

        {plane && (
          <g
            className={s.focus}
            {...slider('focus', (x, y, grid) => focused(-(x + y), grid))}
            aria-label="Focus"
            aria-description="Arrows or drag to move the focus, up is further away"
            aria-orientation="vertical"
            aria-valuenow={Math.round(plane.depth * 10)}
            aria-valuemin={0}
            aria-valuemax={Math.round(plan.distance * 40)}
            aria-valuetext={`${written(sharp!)} from the lens`}
          >
            {depth > 1 && (
              <rect x={-plane.half} y={plane.y - depth / 2} width={plane.half * 2} height={depth} className={s.depth} />
            )}
            <rect x={across[0][0] - 5} y={plane.y - 5} width={plane.half * 2 + 26} height={10} rx={3} className={s.halo} />
            <line x1={across[0][0]} x2={across[1][0]} y1={plane.y} y2={plane.y} />
          </g>
        )}

        <g
          className={s.camera}
          {...slider('camera', (x, y, grid) => (x ? { 'camera.yaw': grid(yaw + x * 3, 0.5) } : zoomed(1.04 ** y, grid)))}
          aria-label="Camera"
          aria-description="Arrows or drag, sideways to walk around, up and down for the distance"
          {...angle(yaw, [-180, 180], `Turned ${degrees(yaw)}, zoom ${times(zoom)}`)}
          transform={`translate(0 ${plan.camera.toFixed(1)})`}
        >
          <rect x={-15} y={-5} width={30} height={23} rx={5} className={s.halo} />
          <path d={CAMERA} />
        </g>

        {key.enabled && (
          <g
            className={s.key}
            {...slider('key', (x, y, grid) => ({
              ...(x && { 'lighting.key.azimuth': grid(wrap(key.azimuth + x * 3), 1) }),
              ...(y && { 'lighting.key.elevation': between(grid(key.elevation + y * 3, 1), 0, 90) }),
            }))}
            aria-label="Key light"
            aria-description="Arrows or drag, around the device and towards it to raise the light"
            {...angle(
              key.azimuth,
              [-180, 180],
              `Direction ${degrees(key.azimuth)}, height ${degrees(key.elevation)}`,
            )}
          >
            <line x1={lamp[0]} y1={lamp[1]} x2={0} y2={0} />
            <circle cx={lamp[0]} cy={lamp[1]} r={12} className={s.halo} />
            <circle cx={lamp[0]} cy={lamp[1]} r={7} style={{ fill: key.color }} className={s.bulb} />
          </g>
        )}

        <g className={s.side}>
          <path d={arc(raised, SIDE.camera, LOWEST)} />
          {key.enabled && <path d={arc(raised, SIDE.light, 0)} />}
          <path d={`M${side[0] - 12} ${floor.toFixed(1)} H${side[0] + SIDE.camera + 6}`} />
          {plan.side?.parts.map((points, i) => (
            <polygon
              key={i}
              points={line(points.map(([x, y]) => [side[0] + x * SIDE.device, side[1] + y * SIDE.device]))}
              fill={plan.side!.color}
              className={s.device}
            />
          ))}
        </g>
        <g
          className={s.camera}
          {...slider('cameraHeight', (x, y, grid) => ({ 'camera.pitch': between(grid(pitch + (x + y) * 3, 0.5), -89.9, 89.9) }))}
          aria-label="Camera height"
          aria-description="Arrows or drag, up to look down on the device"
          aria-orientation="vertical"
          {...angle(pitch, [-90, 90])}
          transform={`translate(${cameraDot.map((v) => v.toFixed(1)).join(' ')})`}
        >
          <circle r={9} className={s.halo} />
          {/* The same camera, smaller, and looking at the device from where it is. */}
          <path d={CAMERA} transform={`rotate(${(-90 - Math.max(LOWEST, pitch)).toFixed(1)}) scale(0.55) translate(0 -7)`} />
        </g>
        {key.enabled && (
          <g
            className={s.key}
            {...slider('keyHeight', (x, y, grid) => ({
              'lighting.key.elevation': between(grid(key.elevation + (x + y) * 3, 1), 0, 90),
            }))}
            aria-label="Key light height"
            aria-description="Arrows or drag"
            aria-orientation="vertical"
            {...angle(key.elevation, [0, 90])}
          >
            <circle cx={lampDot[0]} cy={lampDot[1]} r={9} className={s.halo} />
            <circle cx={lampDot[0]} cy={lampDot[1]} r={4.5} style={{ fill: key.color }} className={s.bulb} />
          </g>
        )}

        <g className={s.labels} aria-hidden>
          <text x={lensLabel.x} y={lensLabel.y} data-on={hand?.grip === 'camera' || undefined}>
            {lensLabel.text}
          </text>
          {focusLabel && (
            <text x={focusLabel.x} y={focusLabel.y} data-on={hand?.grip === 'focus' || undefined}>
              {focusLabel.text}
            </text>
          )}
        </g>
      </svg>
      {said && (
        <div
          className={s.tag}
          aria-hidden
          // Above what it is about, or below it at the top.
          data-below={tagY < 44 - MIDDLE || undefined}
          style={{ left: between(tagX + width / 2, room, width - room), top: tagY + MIDDLE }}
        >
          {said}
        </div>
      )}
    </div>
  )
}

/** A camera that looks up. */
const CAMERA = 'M-4 0 h8 v4 h4 a2 2 0 0 1 2 2 v7 a2 2 0 0 1 -2 2 h-16 a2 2 0 0 1 -2 -2 v-7 a2 2 0 0 1 2 -2 h4z'

const gridFor =
  (e: PointerEvent): Hand['grid'] =>
  (v, step) =>
    onGrid(v, step * (e.shiftKey ? 10 : isFine(e) ? 0.1 : 1))

const arc = (raised: (deg: number, out: number) => Point, out: number, from: number) => {
  const [[x0, y0], [x1, y1]] = [raised(from, out), raised(90, out)]
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${out} ${out} 0 0 0 ${x1.toFixed(1)} ${y1.toFixed(1)}`
}

/** A lamp as a piece of the circle. Those that hang higher are closer to the middle from above. */
function lampLine({ azimuth, elevation, width }: Lamp, turn: number, at: (deg: number, out: number) => Point): Point[] {
  const out = Math.max(0.45, Math.cos(elevation * RAD))
  const span = between(width, 5, 120)
  return Array.from({ length: 13 }, (_, i) => at(azimuth + turn - span / 2 + (span * i) / 12, out))
}

function LampShape({ color, points, strength }: { color: string; points: Point[]; strength: number }) {
  return (
    <>
      <polygon
        points={line([...points, [0, 0]])}
        // White light on a white panel needs some of its own shade.
        style={{ fill: `color-mix(in srgb, ${color} 75%, var(--text-3))` }}
        opacity={0.06 + 0.14 * strength}
      />
      <polyline points={line(points)} className={`${s.lamp} ${s.edge}`} />
      <polyline points={line(points)} className={s.lamp} stroke={color} opacity={0.35 + 0.65 * Math.min(1, strength)} />
    </>
  )
}
