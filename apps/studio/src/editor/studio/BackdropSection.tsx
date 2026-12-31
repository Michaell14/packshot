import {
  ANIMATED_PRESETS,
  type Background,
  type Shot,
  type TextLayer,
  hardToRead,
  legible,
  setLength,
  shapeOf,
} from '@packshot/core'
import { Dices, ImagePlus, Plus, Repeat } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ADD_MEDIA, pickFiles, useThumbnail } from '@/lib/media'
import { type EditorState, currentShot, useEditor, valueAt } from '@/store/store'
import { Button, colourName, IconButton, More, Section, Segmented, Swatches, TilePicker, Tooltip, useRove, useTrial } from '@/ui'
import { announce } from '../announce'
import { ColorRow, NumberRow, PathColor, SegmentedRow, useValue, withTwin } from '../controls'
import { addAsset, layerTitle } from '../subject/edit'
import { seconds, times } from '../units'
import { tryOut } from '../viewport/trial'
import { choosePaper, choosePattern, tryPattern } from './choose'
import { addColour, pickColours, relist, rewriteShot } from './colours'
import { GradientEditor } from './GradientEditor'
import { TOP_SPEED, loopsFor } from './loop'
import { GRADIENTS, type GradientPreset, useScreenColours } from './palette'
import { PAPERS, paperName } from './papers'
import s from './studio.module.css'
import { presetTiles } from './Thumb'

type BackdropType = Background['type']

const ANIMATED = presetTiles('animated', ANIMATED_PRESETS)

/** Sets wide enough to hide most of the backdrop when seen from above. */
const GROUNDS = new Set(['studio', 'cyclorama', 'floor', 'desk', 'water', 'fabric', 'dunes'])

const chooseType = (type: BackdropType) =>
  useEditor.getState().shot(({ background }) => {
    background.type = type
  })

const isPreset = ({ kind, stops }: Background['gradient']) => (p: GradientPreset) =>
  p.kind === kind && p.colors.join() === stops.map((x) => x.color).join()

function BackdropState() {
  const { type, color, gradient, animated } = useValue<Background>('background')
  if (type === 'color') return paperName(color) ?? colourName(color)
  if (type === 'gradient') return `Gradient, ${GRADIENTS.find(isPreset(gradient))?.name ?? gradient.kind}`
  if (type === 'animated') return `Moving, ${ANIMATED_PRESETS.find((p) => p.id === animated.preset)?.name}`
  return type === 'image' ? 'Image' : 'None'
}

/** What is behind the devices. */
export function BackdropSection() {
  const type = useValue<BackdropType>('background.type')
  const set = useValue<string>('set.id')
  const color = useValue<string>('background.color')
  const alike = useValue<string>('set.color') === color
  // A set in the colour of the backdrop is part of it for the eye, and changes along.
  const seamless = type === 'color' && set !== 'none' && alike
  return (
    <Section title="Backdrop" state={<BackdropState />}>
      <Segmented
        value={type}
        onChange={chooseType}
        label="Backdrop"
        options={[
          { value: 'color', label: 'Colour' },
          { value: 'gradient', label: 'Gradient' },
          { value: 'animated', label: 'Moving' },
          { value: 'image', label: 'Image' },
          { value: 'transparent', label: 'None' },
        ]}
      />
      {GROUNDS.has(set) && !seamless && <p className={s.quiet}>The set stands in front of this. Choose None under Set to see all of it.</p>}
      {type === 'color' && <Colour twin={set === 'none' ? undefined : 'set.color'} />}
      {type === 'gradient' && <Gradient />}
      {type === 'animated' && <Animated />}
      {type === 'image' && <Picture />}
      {type === 'transparent' && <p className={s.quiet}>Export as PNG or WebP to keep the transparency.</p>}
      <HardToRead />
      {(type === 'gradient' || type === 'animated') && <Details type={type} />}
    </Section>
  )
}

/** Words in a colour somebody chose stay as they are, even over a backdrop that swallows them. This says so. */
function HardToRead() {
  const words = useEditor((x) => hardWords(currentShot(x), shapeOf(x.project.canvas)))
  const ink = useEditor((x) => legible(currentShot(x)))
  const count = words?.count ?? 0
  const said = useRef(count)
  // Once for each text, and not again with every letter that changes its name here.
  useEffect(() => {
    if (words && count > said.current) announce(`${words.names} ${count > 1 ? 'are' : 'is'} hard to read on this backdrop.`)
    said.current = count
  }, [count])
  if (!words) return null
  const { names } = words
  const repaint = () =>
    useEditor.getState().commit((p) => {
      const shot = p.shots.find((x) => x.id === useEditor.getState().shotId)!
      for (const { id } of hardToRead(shot, shapeOf(p.canvas))) {
        const layer = shot.layers.find((l): l is TextLayer => l.id === id && l.type === 'text')!
        layer.color = ink
        layer.colorChosen = false
      }
    })
  return (
    <div className={s.warning}>
      <p>
        {names} {count > 1 ? 'are' : 'is'} hard to read on this.
      </p>
      <Button onClick={repaint}>
        Make {count > 1 ? 'them' : 'it'} {ink === '#ffffff' ? 'white' : 'black'}
      </Button>
    </div>
  )
}

/** Longer names of layers are cut, so that the sentence stays on two lines. */
const LONGEST_NAME = 24

/** The same object for the same words, so that nothing is drawn again for each step of a drag. */
let lastWords: { names: string; count: number } | null = null
function hardWords(shot: Shot, aspect: number) {
  const layers = hardToRead(shot, aspect)
  if (!layers.length) return null
  const [first] = layers
  const title = layerTitle(first)
  const short = title.length > LONGEST_NAME ? `${title.slice(0, LONGEST_NAME - 1).trimEnd()}…` : title
  const names = layers.length > 1 ? `${layers.length} texts` : `“${short}”`
  if (lastWords?.names !== names || lastWords.count !== layers.length) lastWords = { names, count: layers.length }
  return lastWords
}

function Colour({ twin }: { twin?: string }) {
  const path = 'background.color'
  const value = useValue<string>(path)
  const fromScreen = useScreenColours() ?? []
  const pick = (c: string) => choosePaper(withTwin(path, twin)(c))
  return (
    <>
      <Swatches
        label="Paper"
        title="Paper"
        rolls
        colors={PAPERS.map((p) => p.color)}
        names={PAPER_NAMES}
        value={value}
        onPick={pick}
      />
      {fromScreen.length > 0 && (
        <Swatches
          label="Colours from your screenshot"
          title="From your screenshot"
          from="from your screenshot"
          colors={fromScreen}
          value={value}
          onPick={pick}
        />
      )}
      <ColorRow path={path} label="Colour" twin={twin} />
    </>
  )
}

const PAPER_NAMES = Object.fromEntries(PAPERS.map((p) => [p.color, p.name]))

const cssOf = ({ kind, colors, angle = 180 }: Pick<GradientPreset, 'kind' | 'colors' | 'angle'>) => {
  const stops = colors.join(', ')
  if (kind === 'linear') return `linear-gradient(${angle}deg, ${stops})`
  if (kind === 'radial') return `radial-gradient(circle at 50% 45%, ${stops})`
  const spots = ['20% 20%', '85% 30%', '60% 90%'].map(
    (at, i) => `radial-gradient(circle at ${at}, ${colors[i]}, transparent ${i === 2 ? 70 : 60}%)`,
  )
  return [...spots, colors.at(-1)].join(', ')
}

const toGradient = (p: GradientPreset) => (x: Shot) => {
  const g = x.background.gradient
  g.kind = p.kind
  g.angle = p.angle ?? 180
  g.centerX = 0.5
  g.centerY = p.kind === 'radial' ? 0.45 : 0.5
  g.stops = p.colors.map((color, i) => ({ color, pos: Number((i / (p.colors.length - 1)).toFixed(3)) }))
  for (const path of Object.keys(x.tracks)) if (path.startsWith('background.gradient.')) delete x.tracks[path]
}

function Gradient() {
  const gradient = useValue<Background['gradient']>('background.gradient')
  const { kind } = gradient
  const isShown = isPreset(gradient)
  const rove = useRove()
  const { shot } = useEditor.getState()
  const trial = useTrial((p: GradientPreset) => tryOut(toGradient(p)))
  return (
    <>
      <div className={s.swatches} role="group" aria-label="Gradients" {...rove}>
        {GRADIENTS.map((p) => (
          <Tooltip key={p.name} label={p.name}>
            <button
              type="button"
              aria-label={p.name}
              aria-pressed={isShown(p)}
              style={{ background: cssOf(p) }}
              {...trial(p, isShown(p), () => shot(toGradient(p)))}
            />
          </Tooltip>
        ))}
      </div>
      <GradientEditor />
      <SegmentedRow
        path="background.gradient.kind"
        label="Shape"
        options={[
          { value: 'linear', label: 'Linear' },
          { value: 'radial', label: 'Radial' },
          { value: 'conic', label: 'Conic' },
          { value: 'mesh', label: 'Mesh' },
        ]}
      />
      {kind !== 'radial' && (
        <NumberRow
          path="background.gradient.angle"
          label="Angle"
          min={0}
          max={360}
          hardMin={-3600}
          hardMax={3600}
          step={1}
          reset={180}
        />
      )}
    </>
  )
}

/** What every backdrop with a pattern can do, and what only some can. */
function Details({ type }: { type: 'gradient' | 'animated' }) {
  const plain = useValue<string>('background.gradient.kind') === 'linear'
  const changed = useEditor(
    (x) => valueAt(x, 'background.blur') !== 0 || valueAt(x, 'background.brightness') !== 1,
  )
  return (
    <More id={type} changed={changed}>
      <Softness />
      {type === 'animated' && <PatternDetails />}
      {type === 'gradient' && !plain && <Centre />}
    </More>
  )
}

const Softness = () => (
  <>
    <NumberRow path="background.blur" label="Blur" min={0} max={1} reset={0} compare />
    <NumberRow path="background.brightness" label="Brightness" min={0} max={2} hardMax={4} reset={1} compare />
  </>
)

const Centre = () => (
  <>
    <NumberRow
      path="background.gradient.radius"
      label="Radius"
      min={0.1}
      max={2}
      hardMin={0.01}
      hardMax={10}
      reset={0.9}
    />
    <NumberRow
      path="background.gradient.centerX"
      label="Centre across"
      min={0}
      max={1}
      hardMin={-2}
      hardMax={3}
      reset={0.5}
    />
    <NumberRow
      path="background.gradient.centerY"
      label="Centre down"
      min={0}
      max={1}
      hardMin={-2}
      hardMax={3}
      reset={0.5}
    />
  </>
)

const MAX_COLOURS = 5
/** Faster than this looks restless, but a short shot needs it to loop. */
const MAX_SPEED = 2

/** Offers what makes the pattern end a shot exactly where it began, and says what it takes before anybody presses. */
function LoopSpeed({ path }: { path: string }) {
  const speed = useValue<number>(path)
  const video = useEditor((x) => x.mode === 'video')
  const duration = useEditor((x) => currentShot(x).duration)
  const animated = useEditor((x) => !!currentShot(x).tracks[path]?.length)
  if (!video || animated) return null
  const loop = loopsFor(speed, duration)
  if (loop.closed) return <p className={s.quiet}>Loops seamlessly with this shot.</p>
  const lengthen = (to: number) => {
    const { commit, shotId, project } = useEditor.getState()
    const at = project.shots.findIndex((x) => x.id === shotId)
    commit((p) => void (p.shots[at] = setLength(project.shots[at], to)))
  }
  return (
    <>
      {loop.speed !== null && (
        <Button wide onClick={() => useEditor.getState().setValue(path, loop.speed)}>
          <Repeat size={14} />
          Loop with the shot (speed {times(loop.speed)})
        </Button>
      )}
      {loop.length !== null && (
        <Button wide onClick={() => lengthen(loop.length!)}>
          {loop.speed === null ? 'Loop: make' : 'Or make'} the shot {seconds(loop.length)}
        </Button>
      )}
    </>
  )
}

function Animated() {
  const path = 'background.animated'
  const list = `${path}.colors`
  const preset = useValue<string>(`${path}.preset`)
  // As they are at the playhead, since each can be on its way to another.
  const now = (x: EditorState) => currentShot(x).background.animated.colors.map((_, i) => valueAt(x, `${list}.${i}`) as string)
  const colors = useEditor(useShallow(now))
  const fromScreen = useScreenColours() ?? []
  return (
    <>
      <TilePicker label="Pattern" value={preset} onChange={choosePattern} onTry={tryPattern} options={ANIMATED} />
      <div className={s.chips} role="group" aria-label="Colours">
        {colors.map((c, i) => (
          <PathColor key={i} path={`${list}.${i}`} label={`Colour ${i + 1}`} value={c} />
        ))}
        {colors.length < MAX_COLOURS && (
          <IconButton label="Add colour" onClick={() => rewriteShot((x) => addColour(x, list, colors.at(-1)))}>
            <Plus size={14} />
          </IconButton>
        )}
      </div>
      {fromScreen.length > 1 && (
        <Button wide onClick={() => rewriteShot((x) => relist(x, list, fromScreen.slice(0, MAX_COLOURS), []))}>
          Use the colours of your screenshot
        </Button>
      )}
      <NumberRow path={`${path}.speed`} label="Speed" min={0} max={MAX_SPEED} hardMax={TOP_SPEED} reset={0.5} />
      <LoopSpeed path={`${path}.speed`} />
    </>
  )
}

function PatternDetails() {
  const path = 'background.animated'
  const colors = useValue<string[]>(`${path}.colors`)
  const { setValue } = useEditor.getState()
  return (
    <>
      <NumberRow path={`${path}.scale`} label="Scale" min={0.2} max={4} hardMin={0.05} hardMax={10} curve={2} reset={1} />
      <NumberRow path={`${path}.intensity`} label="Intensity" min={0} max={2} reset={1} />
      {colors.length > 2 && (
        <Button wide onClick={() => rewriteShot((x) => pickColours(x, `${path}.colors`, [...colors.keys()].slice(0, -1)))}>
          Remove last colour
        </Button>
      )}
      <Button wide onClick={() => setValue(`${path}.seed`, Math.floor(Math.random() * 10000))}>
        <Dices size={14} />
        Shuffle
      </Button>
    </>
  )
}

function Picture() {
  const path = 'background.image'
  const assetId = useValue<string | null>(`${path}.assetId`)
  const thumbnail = useThumbnail(assetId)
  const choose = async () => {
    // The shot in view when the file is chosen, not when it has loaded.
    const { commit, shotId } = useEditor.getState()
    const [asset] = await pickFiles('image')
    if (!asset) return
    commit(
      (p) => {
        addAsset(p, asset)
        const shot = p.shots.find((x) => x.id === shotId)
        if (shot) shot.background.image = { assetId: asset.id, zoom: 1, offsetX: 0, offsetY: 0 }
      },
      { merge: ADD_MEDIA },
    )
  }
  return (
    <>
      <Button wide className={s.picture} onClick={() => void choose()}>
        {thumbnail && <img src={thumbnail} alt="" />}
        <span>
          <ImagePlus size={14} />
          {assetId ? 'Replace' : 'Choose an image'}
        </span>
      </Button>
      {assetId && (
        <>
          <NumberRow
            path={`${path}.zoom`}
            label="Zoom"
            min={0.5}
            max={4}
            hardMin={0.1}
            hardMax={10}
            curve={1.6}
            reset={1}
          />
          <NumberRow
            path={`${path}.offsetX`}
            label="Move across"
            min={-1}
            max={1}
            hardMin={-10}
            hardMax={10}
            reset={0}
          />
          <NumberRow
            path={`${path}.offsetY`}
            label="Move up or down"
            min={-1}
            max={1}
            hardMin={-10}
            hardMax={10}
            reset={0}
          />
          <Softness />
        </>
      )}
    </>
  )
}
