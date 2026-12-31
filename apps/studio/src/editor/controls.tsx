import { type Project, groundPath, isToneOf, shadowOn } from '@packshot/core'
import { useRef } from 'react'
import { ColorField, Field, KeyButton, Keyed, Row, Scrub, type ScrubProps, Segmented, Select, Switch, Toggle } from '@/ui'
import { Step } from '@/store/step'
import { currentShot, keyState, useEditor, valueAt } from '@/store/store'
import { ColourShelf } from './ColourShelf'
import { unitOf } from './units'
import { Gesture } from './viewport/gesture'
import { tryValue } from './viewport/trial'

export { degrees, millimetres, percent, seconds, times } from './units'

/**
 * Controls bound to a path in the current shot. They read the animated value
 * at the playhead and write a keyframe when the field is animated, so every
 * slider in the app can be animated without extra code.
 */

/** The value of a field at the playhead. */
export const useValue = <T,>(path: string) => useEditor((s) => valueAt(s, path)) as T

type NumberProps = {
  path: string
  /** Puts a dot beside a value that is not the one it resets to, where that comes from a preset. */
  compare?: boolean
} & Omit<ScrubProps, 'value' | 'onChange' | 'onBegin' | 'format' | 'marked'>

/** Joins what one drag, or one visit to a field, does into a single undo step. Drags also keep the preview quick. */
function useStep() {
  const step = useRef<Step>(null)
  const begin = (by: 'drag' | 'keys') => {
    step.current = by === 'drag' ? new Gesture() : new Step()
    return { end: () => step.current?.end(), cancel: () => step.current?.cancel() }
  }
  return [step, begin] as const
}

/** Whether a value has left the one of the preset. Sliders do not always come back to the last digit. */
export const differs = (value: number, preset: number | undefined) => preset !== undefined && Math.abs(value - preset) > 5e-4

/** A number is typed for the moment in view. A film that went on would bring up another shot before it is finished. */
const holdFilm = () => useEditor.getState().setPlaying(false)

export function NumberRow({ path, compare, ...props }: NumberProps) {
  const value = useValue<number>(path)
  const format = useEditor((s) => unitOf(path, currentShot(s)))
  const state = useEditor((s) => keyState(s, path))
  const video = useEditor((s) => s.mode === 'video')
  const [step, begin] = useStep()
  const { toggleKey } = useEditor.getState()
  if (typeof value !== 'number') return null
  const change = (v: number) => {
    // The arrow keys go on with a shot that has come up meanwhile. A drag holds on to the one it began in.
    if (step.current?.left && !(step.current instanceof Gesture)) step.current = new Step()
    step.current?.set({ [path]: v })
  }
  return (
    <Keyed button={video && <KeyButton state={state} label={props.label} onToggle={() => toggleKey(path)} />}>
      <Scrub
        {...props}
        path={path}
        format={format}
        value={value}
        marked={compare && differs(value, props.reset)}
        onBegin={begin}
        onType={holdFilm}
        onChange={change}
      />
    </Keyed>
  )
}

/** A number of the project that is not part of a shot's look, such as a length or the volume of the music. */
export function ProjectNumber({
  write,
  onDone,
  ...props
}: {
  write(draft: Project, value: number, before: Project): void
  /** Called after a drag or a visit, with the project as it was before. */
  onDone?(before: Project): void
} & Omit<ScrubProps, 'onChange' | 'onBegin'>) {
  const [step, begin] = useStep()
  const start = (by: 'drag' | 'keys') => {
    const { project } = useEditor.getState()
    const work = begin(by)
    const end = () => {
      work.end()
      onDone?.(project)
    }
    return { end, cancel: () => work.cancel() }
  }
  return <Scrub {...props} onBegin={start} onChange={(v) => step.current?.commit((p, before) => write(p, v, before))} />
}

/** The same for a colour. A drag in the picker is one step, and so is anything else that changes it. */
export function ProjectColor({
  write,
  ...props
}: { write(draft: Project, value: string): void; label: string; value: string; swatches?: readonly string[] }) {
  const [step, begin] = useStep()
  const drag = () => {
    const work = begin('drag')
    const over = (how: 'end' | 'cancel') => () => {
      work[how]()
      step.current = null
    }
    return { end: over('end'), cancel: over('cancel') }
  }
  const change = (v: string) => (step.current ?? new Step()).commit((p) => write(p, v))
  return <ColorField {...props} shelf={ColourShelf} onBegin={drag} onChange={change} />
}

/** A number with its own switch, for effects that are either off or set to a level. */
export function LevelRow({ enabled, ...props }: { enabled: string } & NumberProps) {
  const on = useValue<boolean>(enabled)
  return (
    <Row>
      <NumberRow {...props} disabled={!on} />
      <span style={{ display: 'flex', paddingLeft: 8 }}>
        <Switch label={props.label} checked={on} onChange={(v) => useEditor.getState().setValue(enabled, v)} />
      </span>
    </Row>
  )
}

interface PathColorProps {
  path: string
  label: string
  swatches?: readonly string[]
  /** Another colour field that is changed along, for as long as the two are the same. */
  twin?: string
  /** Written with every colour somebody picks here. */
  along?: Record<string, unknown>
}

const SHADOW = 'lighting.shadow.color'

/**
 * The values to write when a colour changes, with its twin if that shows the same colour now, and with the shadow on it
 * if that is in a tone of it.
 */
export function withTwin(path: string, twin?: string): (color: string) => Record<string, string> {
  const s = useEditor.getState()
  const same = !!twin && valueAt(s, twin) === valueAt(s, path)
  const ground = groundPath(currentShot(s))
  const [under, shadow] = [ground && valueAt(s, ground), valueAt(s, SHADOW)] as [string | null, string]
  const tied = !!under && (ground === path || (same && ground === twin)) && isToneOf(shadow, under)
  return (color) => ({
    [path]: color,
    ...(same && { [twin]: color }),
    ...(tied && { [SHADOW]: shadowOn(shadow, under, color) }),
  })
}

/** The colour itself, without a name beside it. A drag in its picker is one undo step. */
export function PathColor({ path, twin, along, ...props }: PathColorProps & { value: string }) {
  const drag = useRef<Gesture>(null)
  const fields = useRef(withTwin(path))
  const begin = () => {
    const gesture = (drag.current = new Gesture())
    // Settled once, or a colour that is merely passed on the way would be picked up.
    fields.current = withTwin(path, twin)
    const over = (how: 'end' | 'cancel') => () => {
      drag.current = null
      gesture[how]()
    }
    return { end: over('end'), cancel: over('cancel') }
  }
  const change = (v: string) => {
    if (drag.current) drag.current.set({ ...fields.current(v), ...along })
    else useEditor.getState().setValues({ ...withTwin(path, twin)(v), ...along })
  }
  return <ColorField {...props} shelf={ColourShelf} onBegin={begin} onChange={change} />
}

export function ColorRow({ path, label, ...props }: PathColorProps) {
  const value = useValue<string>(path)
  const state = useEditor((s) => keyState(s, path))
  const video = useEditor((s) => s.mode === 'video')
  const { toggleKey } = useEditor.getState()
  if (typeof value !== 'string') return null
  return (
    <Keyed button={video && <KeyButton state={state} label={label} onToggle={() => toggleKey(path)} />}>
      <Field label={label}>
        <PathColor path={path} label={label} value={value} {...props} />
      </Field>
    </Keyed>
  )
}

export function ToggleRow({ path, label }: { path: string; label: string }) {
  const value = useValue<boolean>(path)
  return <Toggle label={label} checked={value} onChange={(v) => useEditor.getState().setValue(path, v)} />
}

type ChoiceProps = { path: string; label: string }

export function SegmentedRow<V extends string>({
  path,
  tryable,
  ...props
}: ChoiceProps & Pick<Parameters<typeof Segmented<V>>[0], 'options'> & {
  /** Resting on a choice shows it on the picture. */
  tryable?: boolean
}) {
  const value = useValue<V>(path)
  return (
    <Segmented
      {...props}
      value={value}
      onChange={(v) => useEditor.getState().setValue(path, v)}
      onTry={tryable ? (v) => tryValue(path, v) : undefined}
    />
  )
}

export function SelectRow<V extends string>({
  path,
  label,
  options,
}: ChoiceProps & Pick<Parameters<typeof Select<V>>[0], 'options'>) {
  const value = useValue<V>(path)
  return (
    <Field label={label}>
      <Select
        label={label}
        options={options}
        value={value}
        onChange={(v) => useEditor.getState().setValue(path, v)}
      />
    </Field>
  )
}
