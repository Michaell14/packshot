import {
  END_CARD,
  LONGEST,
  SHORTEST,
  type Project,
  type Shot,
  Transition,
  cardLeaves,
  changeTransition,
  musicRunsOn,
  returning,
  segments,
  setLength,
  stretchShot,
  totalDuration,
  trimStart,
} from '@packshot/core'
import { original } from 'immer'
import { Blend, Copy, Ellipsis, Infinity as Endless, PaintRoller, Plus, Scissors, Trash2 } from 'lucide-react'
import { type ComponentProps, type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { currentShot, useEditor } from '@/store/store'
import { Button, Field, IconButton, Menu, Popover, Segmented, TextInput, usePhone, useRove } from '@/ui'
import { ProjectColor, ProjectNumber, seconds } from '../controls'
import {
  addEndCard,
  addShot,
  canSplit,
  deleteShot,
  duplicateShot,
  moveShot,
  renameShot,
  splitAtPlayhead,
} from '../shots/actions'
import { keepPlace, removeRow } from '../keep-place'
import { LookPopover } from '../studio/SharedLook'
import { tellCut } from './cut'
import { isEverywhere, putEndOnBar, shareWithAllCuts } from './cuts'
import { watchFilm } from './film'
import { select } from './keys'
import { leftOut, recordingLength, roundCut } from './recording'
import { ShotFrames, useFrameWidth } from './ShotFrames'
import { marks } from './magnets'
import s from './timeline.module.css'
import { type Edit, PAD, followPointer, freezeScale, onFrameGrid, snap, startEdit, usePps, useView } from './view'

const state = () => useEditor.getState()

/** Buttons beside the strip. */
export function ShotActions() {
  const id = useEditor((x) => x.shotId)
  const only = useEditor((x) => x.project.shots.length === 1)
  const splittable = useEditor(canSplit)
  const rove = useRove()
  const phone = usePhone()
  const look = (
    <LookPopover
      side="top"
      trigger={
        <IconButton label="Use this look in all shots" side="top" disabled={only}>
          <PaintRoller size={14} />
        </IconButton>
      }
    />
  )
  return (
    <div className={s.stripHead} role="toolbar" aria-label="Shots" {...rove}>
      <span>Shots</span>
      <IconButton label="Add shot" side="top" onClick={addShot}>
        <Plus size={14} />
      </IconButton>
      {phone ? (
        // Beside each other there is room for three that a finger can tell apart.
        <>
          {look}
          <Menu
            trigger={
              <IconButton label="More for this shot" side="top">
                <Ellipsis size={14} />
              </IconButton>
            }
            items={[
              { label: 'Duplicate', icon: <Copy size={14} />, onSelect: () => duplicateShot() },
              { label: 'Split at playhead', icon: <Scissors size={14} />, disabled: !splittable, onSelect: splitAtPlayhead },
              { label: 'Delete', icon: <Trash2 size={14} />, disabled: only, onSelect: () => deleteShot(id) },
            ]}
          />
        </>
      ) : (
        <>
          <IconButton label="Duplicate shot" side="top" onClick={() => duplicateShot()}>
            <Copy size={14} />
          </IconButton>
          <IconButton label="Split at playhead" side="top" disabled={!splittable} onClick={splitAtPlayhead}>
            <Scissors size={14} />
          </IconButton>
          {look}
          <IconButton label="Delete shot" side="top" disabled={only} onClick={() => deleteShot(id)}>
            <Trash2 size={14} />
          </IconButton>
        </>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ length */

const within = (length: number) => Math.min(LONGEST, Math.max(SHORTEST, length))

function replaceShot(p: Project, next: Shot) {
  const before = original(p)!
  const i = p.shots.findIndex((x) => x.id === next.id)
  if (i >= 0) p.shots[i] = cardLeaves(before, { ...before, shots: before.shots.with(i, next) }).shots[i]
}

/** How the film ends. An end card has its words gone before the beginning comes up through them. */
function setLoop(p: Project, loop: Transition | null) {
  const before = original(p)!
  p.loop = loop
  const { shots } = cardLeaves(before, { ...before, loop })
  if (shots !== before.shots) p.shots[shots.length - 1] = shots.at(-1)!
}

/** The exact length of the current shot. */
export function ShotLength() {
  const id = useEditor((x) => x.shotId)
  const duration = useEditor((x) => currentShot(x).duration)
  const recording = useEditor((x) => recordingLength(x.project, currentShot(x)))
  return (
    <div className={s.length}>
      <ProjectNumber
        // Another shot is another field, so nothing typed for one ends up in the next.
        key={id}
        label="Length"
        title={`Length of this shot. Double-click for ${recording ? 'the length of its recording' : '4 seconds'}.`}
        value={duration}
        write={(p, v, before) => {
          const shot = before.shots.find((x) => x.id === id)
          if (shot) replaceShot(p, setLength(shot, v))
        }}
        onDone={(before) => tellCut(before, id)}
        min={0.5}
        max={12}
        hardMin={SHORTEST}
        hardMax={LONGEST}
        step={0.1}
        reset={recording ?? 4}
        format={seconds}
      />
    </div>
  )
}

/* ------------------------------------------------------------------- strip */

type Edge = 'start' | 'end'

/** Gives a shot another length by moving one edge. With `stretch` the animation goes along instead of being cut. */
function resized(shot: Shot, edge: Edge, length: number, stretch: boolean): Shot {
  if (stretch) return stretchShot(shot, length)
  return edge === 'end' ? setLength(shot, length) : trimStart(shot, shot.duration - length)
}

/**
 * The length a dragged edge asks for, and the moment of the film it snapped
 * to. Shots follow each other, so whichever edge moves, it is the end of the
 * shot that shifts in the film. That end likes the beats of the music or whole
 * seconds of the film, the playhead and the end of its recording. Keyframes
 * pull the edge itself.
 */
export function lengthAt(
  shot: Shot,
  start: number,
  edge: Edge,
  by: number,
  { playhead, recording, free }: { playhead: number; recording: number | null; free: boolean },
): { length: number; guide: number | null } {
  const wanted = within(shot.duration + (edge === 'end' ? by : -by))
  if (free) return { length: within(onFrameGrid(wanted)), guide: null }
  const keys = Object.values(shot.tracks).flatMap((track) => track.map((k) => k.t))
  const lengths = [
    ...marks(start + wanted - 1, start + wanted + 1).map((t) => t - start),
    ...(recording ? [recording] : []),
    ...(edge === 'end' ? [playhead - start, ...keys] : [playhead - start, ...keys].map((t) => shot.duration - t)),
  ].filter((length) => length === within(length))
  const magnet = snap([wanted], lengths)
  if (magnet.at === null) return { length: within(onFrameGrid(wanted)), guide: null }
  // Exactly there. Rounding to frames of the shot would miss, because a transition can start it between two.
  return { length: Number(magnet.at.toFixed(6)), guide: start + magnet.at }
}

function dragEdge(e: PointerEvent<Element>, shot: Shot, start: number, edge: Edge, pps: number) {
  e.stopPropagation()
  if (e.button !== 0) return
  const playhead = state().time
  const recording = recordingLength(state().project, shot)
  const release = freezeScale()
  let edit: Edit | null = null
  const finish = (undo: boolean) => {
    if (undo) edit?.cancel()
    else edit?.end()
    useView.setState({ guide: null })
    release()
    if (edit) state().setTime(playhead)
    if (edit && !undo) tellCut(edit.project, shot.id)
  }
  followPointer(e, {
    rolls: edge === 'end',
    move: (ev, dx) => {
      edit ??= startEdit()
      const free = ev.metaKey || ev.ctrlKey
      const { length, guide } = lengthAt(shot, start, edge, dx / pps, { playhead, recording, free })
      const next = resized(shot, edge, length, ev.altKey)
      edit.set((p) => replaceShot(p, next))
      useView.setState({ guide })
      // Show the frame being trimmed to, short of any transition: past it another shot takes over.
      const { shots, canvas } = state().project
      const follower = segments(shots).find((g) => g.index > 0 && shots[g.index - 1].id === shot.id)
      state().setTime(edge === 'end' ? (follower?.start ?? start + next.duration) - 0.5 / canvas.fps : start)
    },
    end: () => finish(false),
    cancel: () => finish(true),
  })
}

export function ShotStrip() {
  const shots = useEditor((x) => x.project.shots)
  const shotId = useEditor((x) => x.shotId)
  const pps = usePps()
  const [drag, setDrag] = useState<{ id: string; dx: number; to: number } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const segs = segments(shots)
  /** How the film ends, and how much of its last shot turns into the first one again. */
  const lead = useEditor((x) => returning(x.project)) * pps
  const last = segs[segs.length - 1]
  const seams = segs.slice(0, -1).map(({ shot, end }, i) => {
    const next = segs[i + 1]
    // Where shots are narrower than this, the buttons on their seams would leave nothing of them to press.
    const crowded = Math.min(shot.duration, next.shot.duration) * pps < CROWDED
    return { overlap: (end - next.start) * pps, hidden: crowded && shot.id !== shotId }
  })
  const ending = { overlap: lead, hidden: last.shot.duration * pps < CROWDED && last.shot.id !== shotId }
  const x = (t: number) => PAD + t * pps
  const strip = useRef<HTMLDivElement>(null)
  useEffect(watchFilm, [])

  const pickUp = (e: PointerEvent<HTMLElement>, index: number) => {
    if (e.button !== 0 || renaming) return
    const { shot, start } = segs[index]
    state().setPlaying(false)
    if (shot.id !== shotId) state().selectShot(shot.id)
    select([])
    // The only shot has nowhere else to go.
    if (segs.length === 1) return
    const middles = segs.map((g) => x((g.start + g.end) / 2))
    let to = index
    followPointer(e, {
      move: (_, dx) => {
        const centre = x(start + shot.duration / 2) + dx
        to = middles.filter((m, i) => i !== index && m < centre).length
        setDrag({ id: shot.id, dx, to })
      },
      end: () => {
        setDrag(null)
        moveShot(shot.id, to)
      },
      cancel: () => setDrag(null),
    })
  }

  const key = (e: KeyboardEvent, index: number) => {
    const { id, name } = shots[index]
    const arrow = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (arrow && e.altKey) moveShot(id, index + arrow)
    else if (arrow) {
      const next = shots[index + arrow]
      if (!next) return
      state().selectShot(next.id)
      ;(e.currentTarget.parentElement?.querySelector(`[data-shot="${next.id}"]`) as HTMLElement | null)?.focus()
    } else if (e.key === 'Delete' || e.key === 'Backspace') removeRow('shot', id, () => deleteShot(id))
    else if (e.key === 'F2' && name) setRenaming(id)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div ref={strip} className={s.strip} role="group" aria-label="Shots">
      {segs.map(({ shot, start, end, index }) => {
        const next = segs[index + 1]
        const moving = drag?.id === shot.id
        const left = x(start) + (index ? 1 : 0)
        const right = x(next ? next.start : end) - (next ? 1 : 0)
        const active = shot.id === shotId
        const [before, after] = [seams[index - 1], seams[index]]
        // How much of either end is under the button of a transition, so that the edges can keep clear of it.
        const under = {
          start: before && !before.hidden && before.overlap < 4 * CHIP ? before.overlap / 2 + CHIP : 0,
          end: after && !after.hidden ? Math.max(0, CHIP - after.overlap / 2) : next || ending.hidden ? 0 : Math.max(0, CHIP - lead / 2),
        }
        return (
          <div
            key={shot.id}
            className={s.shot}
            data-active={active || undefined}
            data-moving={moving || undefined}
            style={{
              left,
              width: Math.max(6, right - left),
              transform: moving ? `translateX(${drag.dx}px)` : undefined,
            }}
          >
            {renaming === shot.id ? (
              <TextInput
                className={s.rename}
                aria-label="Shot name"
                defaultValue={shot.name}
                autoFocus
                onFocus={(e) => e.target.select()}
                onBlur={(e) => {
                  renameShot(shot.id, e.target.value)
                  setRenaming(null)
                }}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key !== 'Enter' && e.key !== 'Escape') return
                  const field = e.currentTarget
                  if (e.key === 'Escape') field.value = shot.name
                  keepPlace(
                    () => field.blur(),
                    () => strip.current?.querySelector<HTMLElement>(`[data-shot="${shot.id}"]`),
                  )
                }}
              />
            ) : (
              <ShotBody
                shot={shot}
                active={active}
                left={left}
                width={right - left}
                inset={before ? Math.max(before.overlap, before.overlap / 2 + CHIP + 4) : 0}
                tail={Math.max(14, under.end + 12, next ? 0 : lead + (lead && 6))}
                pps={pps}
                onPointerDown={(e) => pickUp(e, index)}
                onClick={(e) => e.detail === 0 && state().selectShot(shot.id)}
                onDoubleClick={() => setRenaming(shot.id)}
                onKeyDown={(e) => key(e, index)}
              />
            )}
            {(['start', 'end'] as const).map((edge) => (
              <EdgeHandle
                key={edge}
                shot={shot}
                edge={edge}
                active={active}
                under={under[edge]}
                onPointerDown={(e) => dragEdge(e, shot, start, edge, pps)}
              />
            ))}
          </div>
        )
      })}
      {seams.map((seam, i) => {
        const { shot, end } = segs[i]
        const middle = x((segs[i + 1].start + end) / 2)
        return <TransitionChip key={shot.id} shot={shot} active={shot.id === shotId} x={middle} {...seam} />
      })}
      <EndChip shot={last.shot} active={last.shot.id === shotId} x={x(last.end) - lead / 2} {...ending} />
      {drag && <DropMark x={x(dropTime(segs, drag))} />}
    </div>
  )
}

interface BodyProps extends Omit<ComponentProps<'button'>, 'children'> {
  shot: Shot
  active: boolean
  left: number
  width: number
  /** What is taken at the start and at the end by transitions and edges. */
  inset: number
  tail: number
  pps: number
}

/** Pictures of the shot, its name and its length, and a hatched end while part of its recording is left out. */
function ShotBody({ shot, active, left, width, inset, tail, pps, ...button }: BodyProps) {
  const size = useFrameWidth()
  const lost = useEditor((x) => leftOut(x.project, shot))
  const name = useRef<HTMLSpanElement>(null)
  const length = useRef<HTMLElement>(null)
  const start = Math.max(size, inset) + 8
  const end = lost ? HATCH : 0
  /** Where the name ends and the length begins. */
  const [words, setWords] = useState<readonly [number, number]>([start, width])
  useLayoutEffect(
    () => setWords([start + name.current!.scrollWidth + 8, width - length.current!.offsetWidth - end - tail - 6]),
    [start, end, tail, width, shot.name, shot.duration],
  )
  const cut = lost ? `The last ${seconds(roundCut(lost))} of the recording are cut off` : undefined
  return (
    <button
      type="button"
      className={s.shotBody}
      data-shot={shot.id}
      data-row="shot"
      data-id={shot.id}
      aria-pressed={active}
      tabIndex={active ? 0 : -1}
      style={{ paddingLeft: start, paddingRight: tail + end }}
      aria-label={[shot.name, seconds(shot.duration), cut].filter(Boolean).join(', ')}
      {...button}
    >
      <ShotFrames shot={shot} left={left} width={width} words={words} pps={pps} />
      <span ref={name}>{shot.name}</span>
      <em ref={length}>{seconds(shot.duration)}</em>
      {cut && <i className={s.cut} style={{ width: HATCH }} title={cut} />}
    </button>
  )
}
/** Pixels. */
const HATCH = 18

const DropMark = ({ x }: { x: number }) => <i className={s.drop} style={{ left: x }} aria-hidden="true" />

/** Where the dragged shot would land. The others can go while it is held, through an undo for example. */
export function dropTime(segs: ReturnType<typeof segments>, drag: { id: string; to: number }): number {
  const others = segs.filter((g) => g.shot.id !== drag.id)
  return others[drag.to]?.start ?? others.at(-1)?.end ?? 0
}

interface EdgeProps {
  shot: Shot
  edge: Edge
  active: boolean
  /** How much of this end is under the button of a transition, in pixels. */
  under: number
  onPointerDown(e: PointerEvent): void
}

function EdgeHandle({ shot, edge, active, under, onPointerDown }: EdgeProps) {
  const nudge = (e: KeyboardEvent) => {
    const arrow = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!arrow) return
    e.preventDefault()
    e.stopPropagation()
    const by = (arrow * (e.shiftKey ? 10 : 1)) / state().project.canvas.fps
    const length = within(onFrameGrid(shot.duration + (edge === 'end' ? by : -by)))
    const { project, commit } = state()
    commit((p) => replaceShot(p, resized(shot, edge, length, e.altKey)), { merge: `trim:${shot.id}:${edge}` })
    tellCut(project, shot.id)
  }
  return (
    <div
      className={s.edge}
      data-edge={edge}
      data-under={under > 0 || undefined}
      style={{ ['--under' as string]: `${under}px` }}
      role="slider"
      // One shot at a time, or ten shots would be forty stops for the Tab key.
      tabIndex={active ? 0 : -1}
      // Both change the length. One takes from the front, the other from the back.
      aria-label={`${shot.name} ${edge === 'start' ? 'from its start' : 'to its end'}`}
      aria-valuemin={SHORTEST}
      aria-valuemax={LONGEST}
      aria-valuenow={shot.duration}
      aria-valuetext={`Length ${seconds(shot.duration)}`}
      title="Drag to change the length. With Alt the animation is stretched too."
      onPointerDown={onPointerDown}
      onKeyDown={nudge}
    />
  )
}

/* -------------------------------------------------------------- transitions */

const TRANSITIONS: { value: Transition['type']; label: string }[] = [
  { value: 'cut', label: 'Cut' },
  { value: 'fade', label: 'Crossfade' },
  { value: 'dip', label: 'Dip to colour' },
  { value: 'blur', label: 'Blur' },
  { value: 'slide', label: 'Slide' },
  { value: 'zoom', label: 'Zoom through' },
]

/** Pixels. How far the button on a seam reaches to either side, with the ring around it. */
const CHIP = 12
const CROWDED = 44

interface ChipProps {
  shot: Shot
  active: boolean
  hidden: boolean
  x: number
  overlap: number
}

/** The round button of a transition with what it opens, over the seconds that two shots share. */
function Chip({
  active,
  hidden,
  x,
  overlap,
  plain,
  name,
  label,
  icon,
  open,
  onOpenChange,
  children,
}: Omit<ChipProps, 'shot'> & {
  /** Nothing happens here yet. */
  plain: boolean
  name: string
  label: string
  icon: ReactNode
  open: boolean
  onOpenChange(open: boolean): void
  children: ReactNode
}) {
  return (
    <>
      {overlap > 0 && <i className={s.overlap} style={{ left: x - overlap / 2, width: overlap }} aria-hidden="true" />}
      <Popover
        side="top"
        align="center"
        label={name}
        open={open}
        onOpenChange={onOpenChange}
        trigger={
          <button
            type="button"
            className={s.transition}
            data-cut={plain || undefined}
            hidden={hidden}
            tabIndex={active ? 0 : -1}
            style={{ left: x }}
            aria-label={label}
          >
            {icon}
          </button>
        }
      >
        <div className={s.form}>{children}</div>
      </Popover>
    </>
  )
}

const nameOf = (type: Transition['type']) => TRANSITIONS.find((t) => t.value === type)?.label ?? type

/** Kind, length and colour of a transition. */
function TransitionFields({
  label,
  way: { type, duration, color },
  set,
}: {
  label: string
  way: Transition
  set(p: Project, patch: Partial<Transition>, before?: Project): void
}) {
  return (
    <>
      <Segmented
        label={label}
        columns={2}
        value={type}
        options={TRANSITIONS}
        onChange={(v) => state().commit((p) => set(p, { type: v }))}
      />
      {type !== 'cut' && (
        <ProjectNumber
          label="Length"
          value={duration}
          write={(p, v, before) => set(p, { duration: v }, before)}
          min={0.1}
          max={2}
          hardMax={5}
          step={0.05}
          reset={0.6}
          format={seconds}
        />
      )}
      {type === 'dip' && (
        <Field label="Through">
          <ProjectColor label="Through" value={color} write={(p, v) => set(p, { color: v })} />
        </Field>
      )}
    </>
  )
}

function TransitionChip({ shot, ...place }: ChipProps) {
  const { type } = shot.transition
  const [open, setOpen] = useState(false)
  const others = useEditor((x) => x.project.shots.length > 2)
  const everywhere = useEditor((x) => isEverywhere(x.project, shot))
  const set = (p: Project, patch: Partial<Transition>, before = state().project) =>
    replaceShot(p, changeTransition(before, shot.id, patch).shots.find((y) => y.id === shot.id)!)
  /** Seconds the film lost to this transition, which it only does where a recording has nothing left to show. */
  const lost = useEditor(({ project }) =>
    project.shots.some((y) => y.id === shot.id)
      ? totalDuration(changeTransition(project, shot.id, { type: 'cut' })) - totalDuration(project)
      : 0,
  )
  return (
    <Chip
      {...place}
      plain={type === 'cut'}
      name="Transition"
      label={`Transition after ${shot.name}: ${nameOf(type)}`}
      icon={<Blend size={12} />}
      open={open}
      onOpenChange={setOpen}
    >
      <TransitionFields label="Transition" way={shot.transition} set={set} />
      {lost > 0.005 && <p className={s.note}>The recording ends here, so the film is {seconds(lost)} shorter.</p>}
      {others && (
        <Button
          wide
          disabled={everywhere}
          title={everywhere ? 'Every cut has this transition' : undefined}
          onClick={() => {
            setOpen(false)
            shareWithAllCuts(shot.id)
          }}
        >
          Use for all cuts
        </Button>
      )}
    </Chip>
  )
}

const ENDS = [
  { value: 'stop', label: 'Stop' },
  { value: 'loop', label: 'Loop' },
]

/** What the film does at its end. */
function EndChip({ shot, ...place }: ChipProps) {
  const [open, setOpen] = useState(false)
  const loop = useEditor((x) => x.project.loop)
  /** The music would have to fade, and could run on if the film ended on a bar. */
  const offBar = useEditor(({ project }) => !!project.loop && !!project.soundtrack?.beat && !musicRunsOn(project))
  const set = (p: Project, patch: Partial<Transition>) => setLoop(p, Transition.parse({ ...(p.loop ?? { type: 'fade' }), ...patch }))
  return (
    <Chip
      {...place}
      plain={!loop}
      name="At the end"
      label={`At the end of the film: ${loop ? `Loop, ${nameOf(loop.type)}` : 'Stop'}`}
      icon={<Endless size={13} />}
      open={open}
      onOpenChange={setOpen}
    >
      <Segmented
        label="At the end"
        value={loop ? 'loop' : 'stop'}
        options={ENDS}
        onChange={(v) =>
          state().commit((p) => (v === 'loop' ? set(p, {}) : setLoop(p, null)))
        }
      />
      {loop && <TransitionFields label="Into the beginning" way={loop} set={set} />}
      {offBar && (
        <Button
          wide
          title="The last shot gets a little longer or shorter, so that the music runs on into the beginning"
          onClick={() => {
            setOpen(false)
            void putEndOnBar()
          }}
        >
          End on a bar of the music
        </Button>
      )}
      {shot.name !== END_CARD && (
        <Button
          wide
          title="One more shot with the name and one line, in the look of this one"
          onClick={() => {
            setOpen(false)
            addEndCard()
          }}
        >
          Add an end card
        </Button>
      )}
    </Chip>
  )
}
