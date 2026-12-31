import { Dialog as D, DropdownMenu as M, Popover as P, Slot, Tooltip as T } from 'radix-ui'
import { Check, ChevronDown, ChevronRight, Pipette, X } from 'lucide-react'
import {
  type AriaAttributes,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type FocusEvent as ReactFocusEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { colourName, isLight } from './colour-name'
import { setOpen, still, useFold, useOpen } from './fold'
import s from './kit.module.css'
import { Dock, useRoom } from './layout'
import { holdPointer } from './press'
import type { ScrubWork } from './scrub'
import { type Try, useTrial } from './trial'

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ')

/* ---------------------------------------------------------------- buttons */

interface ButtonProps extends ComponentProps<'button'> {
  variant?: 'field' | 'solid' | 'ghost'
  wide?: boolean
}

export function Button({ variant = 'field', wide, className, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(s.button, variant === 'solid' && s.solid, variant === 'ghost' && s.ghost, wide && s.wide, className)}
      {...rest}
    />
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  shortcut?: string
  /** Makes it a toggle. */
  pressed?: boolean
  side?: 'top' | 'bottom' | 'left' | 'right'
}

export function IconButton({ label, shortcut, pressed, side, className, disabled, ...rest }: IconButtonProps) {
  // Stays in reach of the keyboard, or whoever has just used it up would be thrown back to the start of the page.
  const resting = disabled && { 'aria-disabled': true, onClick: undefined, onPointerDown: undefined, onKeyDown: undefined }
  return (
    <Tooltip label={label} shortcut={shortcut} side={side}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        className={cx(s.button, s.ghost, s.icon, className)}
        {...rest}
        {...resting}
      />
    </Tooltip>
  )
}

export const TooltipProvider = ({ children }: { children: ReactNode }) => (
  <T.Provider delayDuration={450} skipDelayDuration={200}>
    {children}
  </T.Provider>
)

export function Tooltip({
  label,
  shortcut,
  side = 'bottom',
  children,
}: {
  label: string
  shortcut?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  children: ReactElement<AriaAttributes>
}) {
  const repeats = children.props['aria-label']?.includes(label)
  return (
    <T.Root>
      <T.Trigger asChild>{repeats ? <Named shortcut={shortcut}>{children}</Named> : children}</T.Trigger>
      <T.Portal>
        <T.Content className={s.tooltip} side={side} sideOffset={6} collisionPadding={8}>
          {label}
          {shortcut && <Keys>{shortcut}</Keys>}
        </T.Content>
      </T.Portal>
    </T.Root>
  )
}

/** Leaves out the description by a tooltip. What a button is called already would be read a second time. */
const Named = ({ shortcut, children, 'aria-describedby': _, ...trigger }: AriaAttributes & { shortcut?: string; children: ReactElement }) => (
  <Slot.Root aria-description={shortcut} {...trigger}>
    {children}
  </Slot.Root>
)

/** A hint. The ones for a letter or digit on its own disappear while those are switched off. */
const Keys = ({ children }: { children: string }) => (
  <kbd data-single={/^[\w[\]\\]$/.test(children) || undefined}>{children}</kbd>
)

/* ----------------------------------------------------------------- numbers */

export { Scrub, type ScrubProps, type ScrubWork } from './scrub'
export { type Unit, unit } from './number'
export { SECOND_CLICK, holdPointer } from './press'
export { Dock, TOUCH, usePhone } from './layout'
export { colourName, isLight } from './colour-name'
export { type Try, useTrial } from './trial'

/** Keyframe toggle shown beside animatable rows. */
export function KeyButton({ state, onToggle, label }: { state: 'none' | 'off' | 'on'; onToggle(): void; label: string }) {
  return (
    <button
      type="button"
      className={s.key}
      data-state={state === 'none' ? undefined : state}
      aria-label={state === 'on' ? `Remove keyframe: ${label}` : `Add keyframe: ${label}`}
      onClick={onToggle}
    />
  )
}

/* ----------------------------------------------------------------- layout */

export const Row = ({ children }: { children: ReactNode }) => <div className={s.row}>{children}</div>
/** A field that can be animated. The place for its diamond is always kept, so nothing moves when there is a timeline. */
export const Keyed = ({ children, button }: { children: ReactNode; button: ReactNode }) => (
  <div className={`${s.row} ${s.keyed}`}>
    {children}
    {button}
  </div>
)
export const Pair = ({ children }: { children: ReactNode }) => <div className={s.pair}>{children}</div>

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={s.field}>
      <span className={s.fieldLabel}>{label}</span>
      {children}
    </div>
  )
}

/** A few settings of a section that belong together, under a name of their own. */
export const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className={s.group} role="group" aria-label={label}>
    <h3>{label}</h3>
    {children}
  </div>
)

/** Settings that count only while the row above them is on. They come and go with it. `label` names that row. */
export function Under({ label, on, children }: { label: string; on: boolean; children: ReactNode }) {
  const { ref, shown } = useFold(on, GAP)
  if (!shown) return null
  return (
    <div ref={ref} className={s.under} role="group" aria-label={label}>
      {children}
    </div>
  )
}

/** Between the rows of a section. */
const GAP = 6

/**
 * Collapsible panel section. Pass `enabled` to put a switch in the header.
 * Switching on also opens it. With Alt the title closes all others.
 */
export function Section({
  title,
  children,
  state,
  defaultOpen = true,
  enabled,
  onEnabled,
  actions,
}: {
  title: string
  children: ReactNode
  /** What it is set to, in a few words. Shown while it is closed. */
  state?: ReactNode
  defaultOpen?: boolean
  enabled?: boolean
  onEnabled?(on: boolean): void
  actions?: ReactNode
}) {
  const key = `section:${title}`
  const [open, toggle] = useOpen(key, defaultOpen)
  const id = useId()
  const visible = open && enabled !== false
  const { ref, shown } = useFold(visible)
  const root = useRef<HTMLElement>(null)
  const press = (alone: boolean) => {
    if (enabled === false) onEnabled?.(true)
    if (alone) {
      const all = root.current!.parentElement!.querySelectorAll<HTMLElement>('[data-section]')
      setOpen(Array.from(all, (el) => el.dataset.section!).filter((other) => other !== key), false)
    }
    toggle(alone || enabled === false || !open)
  }
  return (
    <section
      ref={root}
      className={s.section}
      role="group"
      aria-label={title}
      data-section={key}
      data-closed={visible ? undefined : ''}
    >
      <div className={s.sectionHead}>
        {/* A heading, so that screen readers can go from one section to the next. */}
        <h2 className={s.sectionTitle}>
          <button type="button" aria-expanded={visible} aria-controls={id} onClick={(e) => press(e.altKey)}>
            <ChevronRight size={10} strokeWidth={3} />
            <b>{title}</b>
            {!visible && <span className={s.sectionState}>{enabled === false ? 'Off' : state}</span>}
          </button>
        </h2>
        {actions}
        {onEnabled && (
          <Switch
            label={title}
            checked={!!enabled}
            onChange={(on) => {
              onEnabled(on)
              if (on) toggle(true)
            }}
          />
        )}
      </div>
      {shown && (
        <div ref={ref} id={id}>
          <div className={s.sectionBody}>{children}</div>
        </div>
      )}
    </section>
  )
}

/** Tucks rarely used controls behind a quiet toggle, always the last line of a section. `id` remembers the choice. */
export function More({ id, changed, children }: { id: string; changed?: boolean; children: ReactNode }) {
  const [open, toggle] = useOpen(`more:${id}`)
  const { ref, shown } = useFold(open, GAP)
  const body = useId()
  return (
    <>
      {shown && (
        <div ref={ref} className={s.more} id={body}>
          {children}
        </div>
      )}
      <button
        type="button"
        className={s.moreToggle}
        aria-expanded={open}
        aria-controls={body}
        onClick={() => toggle(!open)}
      >
        {open ? 'Less' : 'More'}
        {!open && changed && <Changed />}
        <ChevronDown size={12} />
      </button>
    </>
  )
}

/** Marks what is no longer as the preset had it. */
const Changed = () => (
  <i className={s.changed}>
    <span className="sr-only">Changed</span>
  </i>
)

/* ---------------------------------------------------------------- choices */

/** Arrow keys for a radio group: moves focus and picks, wrapping at the ends. */
export function rove(e: ReactKeyboardEvent<HTMLElement>, i: number, count: number, columns: number, pick: (i: number) => void) {
  const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key]
  if (!d) return
  e.preventDefault()
  const next = Math.abs(d) === 1 ? (i + d + count) % count : i + d
  if (next < 0 || next >= count) return
  pick(next)
  ;(e.currentTarget.parentElement?.children[next] as HTMLElement).focus()
}

const visible = (b: HTMLElement) => b.getClientRects().length > 0
const CHOSEN = '[aria-pressed="true"], [aria-checked="true"], [aria-selected="true"], [aria-current="true"]'

/**
 * Makes the buttons of a group one stop for Tab, with arrow keys to move among
 * them the way they lie on the screen. Spread it on the element around them.
 * Pass a ref to share the one the element has already.
 */
export function useRove(shared?: RefObject<HTMLDivElement | null>) {
  const own = useRef<HTMLDivElement>(null)
  const node = shared ?? own
  const { settle, props } = useMemo(() => {
    const buttons = () => [...(node.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])]
    const stopAt = (at: HTMLElement | undefined) => {
      for (const b of buttons()) b.tabIndex = b === at ? 0 : -1
    }
    /** Buttons come and go. As long as exactly one of them can be reached there is nothing to do. */
    const settle = () => {
      const all = buttons()
      const open = all.filter((b) => b.tabIndex === 0)
      if (open.length === 1 && visible(open[0])) return
      const there = all.filter(visible)
      stopAt(there.find((b) => b === document.activeElement) ?? there.find((b) => b.matches(CHOSEN)) ?? there[0])
    }
    const props = {
      ref: (el: HTMLDivElement | null) => {
        node.current = el
        settle()
      },
      onFocus: (e: ReactFocusEvent) => {
        if (buttons().includes(e.target as HTMLElement)) stopAt(e.target as HTMLElement)
      },
      onKeyDown: (e: ReactKeyboardEvent) => {
        const all = buttons().filter(visible)
        const from = all.indexOf(e.target as HTMLElement)
        // Popovers opened from the group send their keys here too.
        if (from < 0 || e.altKey || e.ctrlKey || e.metaKey) return
        const to = { Home: 0, End: all.length - 1 }[e.key] ?? neighbour(all, from, e.key)
        if (to === undefined) return
        e.preventDefault()
        e.stopPropagation()
        all[to].focus()
      },
      'data-rove': true,
    }
    return { settle, props }
  }, [node])
  useLayoutEffect(settle)
  return props
}

/** Index of the button an arrow key leads to. Left and right run on over the ends of a row. */
function neighbour(all: HTMLElement[], from: number, key: string): number | undefined {
  if (key === 'ArrowRight') return (from + 1) % all.length
  if (key === 'ArrowLeft') return (from - 1 + all.length) % all.length
  const down = { ArrowDown: 1, ArrowUp: -1 }[key]
  if (!down) return undefined
  const centre = (b: HTMLElement) => {
    const r = b.getBoundingClientRect()
    return [r.left + r.width / 2, r.top + r.height / 2]
  }
  const [x, y] = centre(all[from])
  let best = from
  let least = Number.POSITIVE_INFINITY
  for (const [i, b] of all.entries()) {
    const [bx, by] = centre(b)
    const dy = (by - y) * down
    // The nearest row counts first, then the nearest in it.
    const far = dy * 1000 + Math.abs(bx - x)
    if (dy > 4 && far < least) [best, least] = [i, far]
  }
  return best
}

/** The plate under the chosen part of a row slides over from the one before. */
function useSlide(root: RefObject<HTMLDivElement | null>, chosen: number) {
  const before = useRef(chosen)
  useLayoutEffect(() => {
    const from = root.current?.children[before.current] as HTMLElement | undefined
    const to = root.current?.children[chosen] as HTMLElement | undefined
    before.current = chosen
    if (!from || !to || from === to || still()) return
    const left = from.offsetLeft - to.offsetLeft
    const top = from.offsetTop - to.offsetTop
    to.animate(
      [
        {
          left: `${left}px`,
          right: `${to.offsetWidth - from.offsetWidth - left}px`,
          top: `${top}px`,
          bottom: `${-top}px`,
        },
        { left: 0, right: 0, top: 0, bottom: 0 },
      ],
      { duration: 140, easing: 'ease-out', pseudoElement: '::before' },
    )
  }, [root, chosen])
}

/** Starts with what is written on the option, so that whoever says that out loud reaches it. */
const nameOf = ({ label, title }: { label: ReactNode; title?: string }) =>
  title && typeof label === 'string' && !title.includes(label) ? `${label}, ${title}` : title

export function Segmented<V extends string>({
  label,
  value,
  onChange,
  onTry,
  options,
  columns,
}: {
  label: string
  value: V
  onChange(value: V): void
  /** Shows a choice on the picture while the mouse rests on it. */
  onTry?: Try<V>
  options: { value: V; label: ReactNode; title?: string }[]
  /** Lays the options out in rows of this many, where one row cannot hold them. */
  columns?: number
}) {
  const chosen = options.findIndex((o) => o.value === value)
  // With no match the first option stays reachable by keyboard.
  const at = Math.max(0, chosen)
  const root = useRef<HTMLDivElement>(null)
  const trial = useTrial(onTry)
  useSlide(root, chosen)
  return (
    <div
      ref={root}
      className={s.segmented}
      role="radiogroup"
      aria-label={label}
      data-rows={columns ? true : undefined}
      style={columns ? { gridTemplateColumns: `repeat(${columns}, 1fr)` } : undefined}
    >
      {options.map((o, i) => {
        const button = (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            aria-label={nameOf(o)}
            tabIndex={i === at ? 0 : -1}
            {...trial(o.value, o.value === value, () => onChange(o.value))}
            onKeyDown={(e) => rove(e, i, options.length, columns ?? 1, (n) => onChange(options[n].value))}
          >
            {o.label}
          </button>
        )
        return o.title ? (
          <Tooltip key={o.value} label={o.title}>
            {button}
          </Tooltip>
        ) : (
          button
        )
      })}
    </div>
  )
}

export interface TileOption<V extends string = string> {
  value: V
  label: string
  /** What it looks like, shown on hover. */
  hint?: string
  thumb: ReactNode
}

interface TileProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  name: string
  /** A quiet second line, for what the picture does not show. */
  note?: string
  thumb: ReactNode
}

/** A picture with its name below. */
export const Tile = ({ name, note, thumb, className, ...rest }: TileProps) => (
  <button type="button" className={cx(s.tile, className)} {...rest}>
    <span className={s.tileThumb}>{thumb}</span>
    <span className={s.tileName}>{name}</span>
    {note && <small className={s.tileNote}>{note}</small>}
  </button>
)

/**
 * A grid of pictures to choose from. Arrow keys choose too, so it suits choices
 * that show at once and cost nothing.
 */
export function Tiles<V extends string>({
  label,
  value,
  onChange,
  onTry,
  options,
  columns = 4,
}: {
  label: string
  /** Leave out for a row of one-off actions with nothing selected. */
  value?: V
  onChange(value: V): void
  /** Shows a choice on the picture while the mouse rests on it. */
  onTry?: Try<V>
  options: TileOption<V>[]
  columns?: number
}) {
  const at = Math.max(0, options.findIndex((o) => o.value === value))
  const trial = useTrial(onTry)
  return (
    <div
      className={s.tiles}
      role="radiogroup"
      aria-label={label}
      style={{ '--columns': columns } as CSSProperties}
    >
      {options.map((o, i) => (
        <Tile
          key={o.value}
          role="radio"
          name={o.label}
          thumb={o.thumb}
          aria-checked={o.value === value}
          title={o.hint}
          tabIndex={i === at ? 0 : -1}
          {...trial(o.value, o.value === value, () => onChange(o.value))}
          onKeyDown={(e) => rove(e, i, options.length, columns, (n) => onChange(options[n].value))}
        />
      ))}
    </div>
  )
}

interface PickerButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  value: string
  thumb: ReactNode
}

/** Shows the current choice with its picture. Works as the trigger of a popover. */
export function PickerButton({ label, value, thumb, ...rest }: PickerButtonProps) {
  return (
    <button type="button" className={s.pickerButton} aria-label={`${label}: ${value}`} {...rest}>
      <span className={s.tileThumb}>{thumb}</span>
      <span>
        <b>{value}</b>
        <small>{label}</small>
      </span>
      <ChevronDown size={14} />
    </button>
  )
}

/** Below this a wide grid beside the panel covers what it is about: the device in the middle of the picture. */
const ROOMY = 1681

/** Opens a grid that stays open after a choice, so options are quick to compare with the picture in sight. */
export function TilePicker<V extends string>({
  label,
  value,
  ...tiles
}: Omit<Parameters<typeof Tiles<V>>[0], 'value' | 'columns'> & { value: V }) {
  const current = tiles.options.find((o) => o.value === value)
  const roomy = useRoom(ROOMY)
  const docked = !!useContext(Dock)
  return (
    <Popover
      side={roomy ? 'left' : 'bottom'}
      label={label}
      trigger={<PickerButton label={label} value={current?.label ?? 'Choose'} thumb={current?.thumb} />}
    >
      <PopoverScroll width={roomy ? 339 : 235}>
        <Tiles label={label} value={value} columns={roomy || docked ? 4 : 3} {...tiles} />
      </PopoverScroll>
    </Popover>
  )
}

export function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange(on: boolean): void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      className={s.switch}
      onClick={() => onChange(!checked)}
    />
  )
}

export function Toggle(props: { label: string; checked: boolean; onChange(on: boolean): void }) {
  return (
    <div className={s.field} style={{ justifyContent: 'space-between' }}>
      <span className={s.fieldLabel} style={{ flex: 1 }}>
        {props.label}
      </span>
      <span style={{ flex: 'none', display: 'flex' }}>
        <Switch {...props} />
      </span>
    </div>
  )
}

export interface Option<V extends string = string> {
  value: V
  label: string
  swatch?: string
  group?: string
  /** For options that show what they do, such as fonts. */
  style?: CSSProperties
}

export function Select<V extends string>({
  label,
  value,
  onChange,
  options,
  onOpen,
}: {
  label: string
  value: V
  onChange(value: V): void
  options: Option<V>[]
  /** Runs as the list opens, for example to load what it previews. */
  onOpen?(): void
}) {
  const current = options.find((o) => o.value === value)
  const { root, trigger } = useTap((open) => open && onOpen?.())
  return (
    <M.Root {...root}>
      <M.Trigger className={s.select} aria-label={`${label}: ${current?.label ?? 'nothing chosen'}`} {...trigger}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {current?.swatch && <span className={s.swatch} style={{ background: current.swatch }} />}
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {current?.label ?? 'Choose'}
          </span>
        </span>
        <ChevronDown size={14} />
      </M.Trigger>
      <M.Portal>
        <M.Content className={s.menu} align="start" sideOffset={4} collisionPadding={8}>
          <M.RadioGroup value={value} onValueChange={(v) => onChange(v as V)}>
            {options.map((o, i) => (
              <div key={o.value} role="none">
                {o.group && o.group !== options[i - 1]?.group && <M.Label className={s.menuLabel}>{o.group}</M.Label>}
                <M.RadioItem value={o.value} className={s.menuItem} style={o.style}>
                  {o.swatch && <span className={s.swatch} style={{ background: o.swatch }} />}
                  {o.label}
                  {o.value === value && <Check size={14} style={{ marginLeft: 'auto' }} />}
                </M.RadioItem>
              </div>
            ))}
          </M.RadioGroup>
        </M.Content>
      </M.Portal>
    </M.Root>
  )
}

export const TextInput = ({ className, ...rest }: ComponentProps<'input'>) => (
  <input className={cx(s.input, className)} spellCheck={false} {...rest} />
)

/** Grows with what is in it, from `rows` lines on. */
export function TextArea({ className, rows = 3, ...rest }: ComponentProps<'textarea'>) {
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = field.current
    if (!el || CSS.supports('field-sizing', 'content')) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  })
  return (
    <textarea ref={field} className={cx(s.input, className)} style={{ '--rows': rows } as CSSProperties} rows={rows} {...rest} />
  )
}

/* ------------------------------------------------------------------ color */

function hexToHsv(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  let h = 0
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, max ? d / max : 0, max]
}

function hsvToHex(h: number, sat: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h * 6) % 6
    return Math.round((v - v * sat * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${f(5)}${f(3)}${f(1)}`
}

const fraction = (n: number) => Math.min(1, Math.max(0, n))

const NEUTRALS = ['#ffffff', '#ececec', '#c9c9c7', '#8b8b8b', '#4a4a4c', '#232325', '#101011', '#000000']

interface ColorProps {
  value: string
  onChange(hex: string): void
  /** Offered below the picker. Neutrals unless told otherwise. */
  swatches?: readonly string[]
  /** Goes above them, for colours the app knows about. It is only there while the picker is open. */
  shelf?: ComponentType<{ value: string; onPick(hex: string): void }>
  /** Called when a drag begins, so all of it can be undone at once and Escape can take it back. */
  onBegin?(by: 'drag'): ScrubWork
}

type EyeDropper = new () => { open(): Promise<{ sRGBHex: string }> }
/** Lets people sample a colour anywhere on screen. Chromium only. */
const eyeDropper = (globalThis as { EyeDropper?: EyeDropper }).EyeDropper

interface SwatchesProps {
  /** Read by assistive technology. */
  label: string
  /** Written above the colours, with room for a button beside it. */
  title?: string
  action?: ReactNode
  /** Null keeps the room for one row, for colours that are looked up or yet to come. */
  colors: readonly string[] | null
  /** What people call them, where that is known better than the colours tell by themselves. */
  names?: Readonly<Record<string, string>>
  /** Said after each name: `from the screenshot`. */
  from?: string
  /** Hung up as rolls of paper. The name of the one under the pointer, or of the chosen one, stands beside the title. */
  rolls?: boolean
  value: string
  onPick(hex: string): void
}

const code = (hex: string) => hex.slice(1).toUpperCase()

/** Colours to choose from. */
export function Swatches({ label, title, action, colors, names, from, rolls, value, onPick }: SwatchesProps) {
  const rove = useRove()
  const [over, setOver] = useState<string | null>(null)
  return (
    <div className={s.swatchGroup}>
      {title && (
        <div className={s.swatchTitle}>
          <span>{title}</span>
          {rolls ? <span aria-hidden>{names?.[over ?? value]}</span> : action}
        </div>
      )}
      {!colors && (
        <div className={s.swatches}>
          <span />
        </div>
      )}
      {!!colors?.length && (
        <div
          className={cx(s.swatches, rolls && s.rolls)}
          role="group"
          aria-label={label}
          onPointerLeave={() => setOver(null)}
          {...rove}
        >
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`${names?.[c] ?? colourName(c)}, ${code(c)}${from ? `, ${from}` : ''}`}
              aria-pressed={c === value}
              style={{ background: c, '--on': isLight(c) ? '#000000b8' : '#ffffff' } as CSSProperties}
              onPointerEnter={rolls ? () => setOver(c) : undefined}
              onClick={() => onPick(c)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function ColorPicker({ value, onChange, swatches = NEUTRALS, shelf: Shelf, onBegin }: ColorProps) {
  const dragging = useRef<ScrubWork>(null)
  useEffect(() => () => dragging.current?.end(), [])
  const [hsv, setHsv] = useState(() => hexToHsv(value))
  const [text, setText] = useState(value)
  useEffect(() => {
    setText(value)
    setHsv((h) => (hsvToHex(...h) === value.toLowerCase() ? h : hexToHsv(value)))
  }, [value])
  const set = (h: number, sat: number, v: number) => {
    setHsv([h, sat, v])
    onChange(hsvToHex(h, sat, v))
  }
  const drag = (fn: (x: number, y: number) => void) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const el = e.currentTarget
    const work = onBegin?.('drag') ?? { end: () => {}, cancel: () => onChange(value) }
    dragging.current = work
    const at = (ev: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect()
      fn(fraction((ev.clientX - r.left) / r.width), fraction((ev.clientY - r.top) / r.height))
    }
    holdPointer(el, e.pointerId, at, (cancelled) => {
      dragging.current = null
      if (cancelled) work.cancel()
      else work.end()
    })
    at(e)
  }
  const [h, sat, v] = hsv
  /** Arrow keys for the two drag surfaces, Shift for bigger steps. */
  const nudge = (fn: (dx: number, dy: number) => void) => (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.01
    const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
    if (!d) return
    e.preventDefault()
    fn(d[0] * step, d[1] * step)
  }
  return (
    <div className={s.picker}>
      <div
        className={s.pickerArea}
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuenow={Math.round(sat * 100)}
        aria-valuetext={`Saturation ${Math.round(sat * 100)}%, brightness ${Math.round(v * 100)}%`}
        onKeyDown={nudge((dx, dy) => set(h, fraction(sat + dx), fraction(v + dy)))}
        style={{
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h * 360} 100% 50%))`,
        }}
        onPointerDown={drag((x, y) => set(h, x, 1 - y))}
      >
        <span className={s.pickerThumb} style={{ left: `${sat * 100}%`, top: `${(1 - v) * 100}%` }} />
      </div>
      <div
        className={s.pickerHue}
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(h * 360)}
        onKeyDown={nudge((dx, dy) => set((h + dx + dy + 1) % 1, sat, v))}
        onPointerDown={drag((x) => set(Math.min(x, 0.9999), sat, v))}
      >
        <span className={s.pickerThumb} style={{ left: `${h * 100}%`, top: '50%' }} />
      </div>
      <div className={s.pickerFoot}>
        <TextInput
          aria-label="Hex colour"
          value={text}
          onChange={(e) => {
            const t = e.target.value.trim()
            setText(t)
            const hex = t.startsWith('#') ? t : `#${t}`
            if (/^#[0-9a-f]{6}$/i.test(hex)) onChange(hex.toLowerCase())
          }}
          onBlur={() => setText(value)}
        />
        {eyeDropper && (
          <IconButton
            label="Pick from screen"
            onClick={() => {
              // Rejects when the person presses Escape, which needs no handling.
              new eyeDropper().open().then((r) => onChange(r.sRGBHex.toLowerCase()), () => {})
            }}
          >
            <Pipette size={14} />
          </IconButton>
        )}
      </div>
      {Shelf && <Shelf value={value} onPick={onChange} />}
      <Swatches label="Suggested colours" title={Shelf && 'Suggested'} colors={swatches} value={value} onPick={onChange} />
    </div>
  )
}

export function ColorField({ label, value, ...picker }: { label: string } & ColorProps) {
  return (
    <Popover
      label={label}
      trigger={
        <button type="button" className={s.color} aria-label={`${label}: ${colourName(value)}, ${code(value)}`}>
          <span className={s.swatch} style={{ background: value }} />
          <span>{value.slice(1).toUpperCase()}</span>
        </button>
      }
    >
      <ColorPicker value={value} {...picker} />
    </Popover>
  )
}

/* --------------------------------------------------------------- overlays */

interface PopoverProps {
  trigger: ReactElement
  children: ReactNode
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'center' | 'end'
  /** Read by assistive technology, and written above the content on a phone. */
  label: string
  /** Pass both to control it from outside, for example to close after a choice. */
  open?: boolean
  onOpenChange?(open: boolean): void
}

/** Floats beside its trigger. On a phone it takes the place of the controls, so the picture stays in sight. */
export function Popover(props: PopoverProps) {
  const dock = useContext(Dock)
  return dock ? <Docked dock={dock} {...props} /> : <Floating {...props} />
}

function Docked({ dock, trigger, children, label, open, onOpenChange }: PopoverProps & { dock: HTMLElement }) {
  return (
    <D.Root modal={false} open={open} onOpenChange={onOpenChange}>
      <D.Trigger asChild>{trigger}</D.Trigger>
      <D.Portal container={dock}>
        <D.Content
          className={s.docked}
          aria-describedby={undefined}
          onEscapeKeyDown={keepWhileEditing}
          onOpenAutoFocus={(e) => {
            // The first control would often be a field, and the keyboard would cover the rest.
            e.preventDefault()
            ;(e.currentTarget as HTMLElement).focus()
          }}
        >
          <header className={s.dockedHead}>
            <D.Title asChild>
              <h2>{label}</h2>
            </D.Title>
            <D.Close asChild>
              <Button variant="ghost">Done</Button>
            </D.Close>
          </header>
          <div className={s.dockedBody}>{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

function Floating({ trigger, children, side = 'bottom', align = 'start', label, open, onOpenChange }: PopoverProps) {
  /** A key pressed elsewhere may have opened it, and that is where the focus goes back to. */
  const opener = useRef<HTMLElement>(null)
  const roomy = useRoom(901)
  const beside = side === 'left' || side === 'right'
  return (
    <P.Root open={open} onOpenChange={onOpenChange}>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content
          className={s.popover}
          aria-label={label}
          side={beside && !roomy ? 'bottom' : side}
          align={align}
          sideOffset={6}
          collisionPadding={10}
          onEscapeKeyDown={keepWhileEditing}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement | null
          }}
          // Whoever pressed somewhere else has chosen where to go on.
          onInteractOutside={() => {
            opener.current = null
          }}
          onCloseAutoFocus={(e) => {
            // It takes a moment to go. Whoever is somewhere else by then stays there, or what they opened would close again.
            if (document.activeElement !== document.body) return e.preventDefault()
            const back = opener.current
            if (!back?.isConnected || back === document.body) return
            e.preventDefault()
            back.focus({ preventScroll: true })
          }}
        >
          {children}
        </P.Content>
      </P.Portal>
    </P.Root>
  )
}

/** Escape first takes back what a field inside is up to, and only then closes what is around it. */
const keepWhileEditing = (e: KeyboardEvent) => {
  if ((e.target as Element | null)?.closest?.('[data-editing]')) e.preventDefault()
}

/**
 * Popover content that scrolls once it runs out of window. A `steady` one is as
 * high as it can get from the start, so that nothing moves while its content changes.
 */
export const PopoverScroll = ({ width, steady, children }: { width: number; steady?: boolean; children: ReactNode }) => (
  <div className={s.popoverScroll} data-steady={steady || undefined} style={{ width }}>
    {children}
  </div>
)

/**
 * Menus open as soon as the mouse button goes down. A finger may be about to
 * scroll what is under it, so for a finger they wait until it was a tap.
 */
function useTap(onOpenChange: (open: boolean) => void) {
  const [open, setOpen] = useState(false)
  const tap = useRef(false)
  const change = (next: boolean) => {
    setOpen(next)
    onOpenChange(next)
  }
  return {
    root: { open, onOpenChange: change },
    trigger: {
      onPointerDown: (e: ReactPointerEvent) => {
        tap.current = e.pointerType !== 'mouse'
        if (tap.current) e.preventDefault()
      },
      onClick: () => {
        if (tap.current) change(!open)
        tap.current = false
      },
    },
  }
}

export interface MenuEntry {
  label: string
  icon?: ReactNode
  shortcut?: string
  /** A few quiet words at the end, such as how old a project is. */
  note?: string
  disabled?: boolean
  /** Ticks the entry, for choices that stay in force. */
  checked?: boolean
  onSelect?(): void
  /** Shows what the entry would do for as long as it is highlighted. Returns how to take that back. */
  preview?(): () => void
  /** Turns the entry into a submenu. */
  items?: MenuEntry[]
  /** A second thing to do with what the entry stands for, as an icon at its end. */
  aside?: { label: string; icon: ReactNode; onSelect(): void }
}

/** Ends a menu that has to scroll in the middle of an entry, so that anybody can see it goes on. */
function endHalfway(menu: HTMLElement | null) {
  if (!menu) return
  const fit = () => {
    menu.style.maxHeight = ''
    const end = menu.clientHeight
    if (menu.scrollHeight <= end) return
    const middle = (row: HTMLElement) => row.offsetTop + row.offsetHeight / 2
    const cut = [...menu.querySelectorAll<HTMLElement>('[role^=menuitem]')].findLast((row) => middle(row) <= end)
    if (cut) menu.style.maxHeight = `${Math.round(middle(cut))}px`
  }
  // It gets its place and with it its height only after it was drawn.
  const placed = new ResizeObserver(fit)
  placed.observe(menu)
  return () => placed.disconnect()
}

/** Entries below the one they belong to, where a second menu beside the first would leave the window. */
function MenuFold({ item, items }: { item: MenuEntry; items: MenuEntry[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <M.Item
        className={s.menuItem}
        aria-expanded={open}
        disabled={item.disabled || !items.length}
        onSelect={(e) => {
          e.preventDefault()
          setOpen(!open)
        }}
      >
        {item.icon}
        <span className={s.menuText}>{item.label}</span>
        <ChevronRight size={12} className={s.menuMore} />
      </M.Item>
      {open && (
        <M.Group className={s.menuFold} aria-label={item.label}>
          {items.map((sub, i) => (
            <MenuRow key={`${sub.label}-${i}`} item={sub} />
          ))}
        </M.Group>
      )}
    </>
  )
}

/** The highlight of a menu is its focus, whether the mouse or the arrow keys moved it. */
function usePreview(start: MenuEntry['preview']) {
  const end = useRef<(() => void) | null>(null)
  const stop = () => {
    end.current?.()
    end.current = null
  }
  useEffect(() => stop, [])
  const show = () => {
    stop()
    end.current = start!()
  }
  return { stop, props: start && { onFocus: show, onBlur: stop } }
}

function MenuRow({ item }: { item: MenuEntry }) {
  const roomy = useRoom(480)
  const preview = usePreview(item.preview)
  const { aside, ...rest } = item
  if (aside)
    return (
      <div role="none" className={s.menuPair}>
        <MenuRow item={rest} />
        <M.Item className={s.menuItem} aria-label={aside.label} textValue="" onSelect={aside.onSelect}>
          {aside.icon}
        </M.Item>
      </div>
    )
  if (!item.items)
    return (
      <M.Item
        className={s.menuItem}
        disabled={item.disabled}
        onSelect={(e) => {
          // The menu takes a moment to go. Space, which stops what was chosen, would choose it again in that time.
          if ((e.currentTarget as HTMLElement).closest('[data-state]')?.matches('[data-state="closed"]')) return
          // A preview would get in its way, too.
          preview.stop()
          item.onSelect?.()
        }}
        {...preview.props}
      >
        {item.icon}
        <span className={s.menuText}>{item.label}</span>
        {item.note && <small className={s.menuNote}>{item.note}</small>}
        {item.shortcut && <Keys>{item.shortcut}</Keys>}
        {item.checked && <Check size={14} className={s.menuMore} aria-label="Selected" />}
      </M.Item>
    )
  if (!roomy) return <MenuFold item={item} items={item.items} />
  return (
    <M.Sub>
      <M.SubTrigger className={s.menuItem} disabled={item.disabled || !item.items.length}>
        {item.icon}
        <span className={s.menuText}>{item.label}</span>
        <ChevronRight size={12} className={s.menuMore} />
      </M.SubTrigger>
      <M.Portal>
        <M.SubContent ref={endHalfway} className={s.menu} sideOffset={6} collisionPadding={8}>
          {item.items.map((sub, i) => (
            <MenuRow key={`${sub.label}-${i}`} item={sub} />
          ))}
        </M.SubContent>
      </M.Portal>
    </M.Sub>
  )
}

export function Menu({
  trigger,
  items,
  align = 'start',
  onOpen,
  next,
}: {
  trigger: ReactElement
  items: (MenuEntry | 'rule')[]
  align?: 'start' | 'end'
  /** Runs as the menu opens, to refresh entries that change outside React. */
  onOpen?(): void
  /** Where the keyboard goes on after a choice. Back to the trigger, when there is no such place. */
  next?(): HTMLElement | null
}) {
  const byKeyboard = useRef(false)
  const typed = () => {
    byKeyboard.current = true
  }
  const change = (open: boolean) => {
    if (!open) return
    byKeyboard.current = false
    onOpen?.()
  }
  const tap = useTap(change)
  return (
    <M.Root {...tap.root}>
      <M.Trigger asChild {...tap.trigger}>
        {trigger}
      </M.Trigger>
      <M.Portal>
        <M.Content
          ref={endHalfway}
          className={s.menu}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          onKeyDown={typed}
          onEscapeKeyDown={typed}
          onCloseAutoFocus={(e) => {
            // Only keyboard users need their place back, unless the choice has moved them somewhere better.
            if (!byKeyboard.current || document.activeElement !== document.body) return e.preventDefault()
            const place = next?.()
            if (!place) return
            e.preventDefault()
            place.focus({ preventScroll: true })
          }}
        >
          {items.map((item, i) =>
            item === 'rule' ? (
              <M.Separator key={`rule-${i}`} className={s.menuRule} />
            ) : (
              <MenuRow key={item.label} item={item} />
            ),
          )}
        </M.Content>
      </M.Portal>
    </M.Root>
  )
}

/**
 * What had the focus when a dialog opened. A menu that led to it is gone by the
 * time it closes, so the button of that menu stands in.
 */
function findOpener(): { el: HTMLElement; byKeyboard: boolean } | null {
  let el = document.activeElement as HTMLElement | null
  const byKeyboard = !!el?.matches(':focus-visible')
  for (let menu = el?.closest('[role=menu]'); menu; menu = el?.closest('[role=menu]'))
    el = document.getElementById(menu.getAttribute('aria-labelledby') ?? '')
  return el && el !== document.body ? { el, byKeyboard } : null
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  width,
  tall,
  steady,
  tools,
  sticky,
  children,
}: {
  open: boolean
  onClose(): void
  /** As high as the window allows, whatever is in it, so nothing jumps. Its content fills it and scrolls by itself. */
  tall?: boolean
  /** Never scrolls as a whole. Its content does so by itself, around what has to stay in sight. */
  steady?: boolean
  /** Controls beside the title. */
  tools?: ReactNode
  /** Escape and a click beside the dialog do nothing, because closing it would cost something. */
  sticky?: boolean
  title: string
  /** Read by assistive technology. */
  description?: string
  width?: number
  children: ReactNode
}) {
  // During the first render. By the time an effect runs the focus has moved inside.
  const [opener] = useState(findOpener)
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Overlay className={s.overlay} />
        <D.Content
          className={cx(s.dialog, tall && s.tall, steady && s.steady)}
          data-dialog=""
          style={width ? { width: `min(${width}px, calc(100vw - 32px))` } : undefined}
          {...(description ? {} : { 'aria-describedby': undefined })}
          onEscapeKeyDown={(e) => (sticky ? e.preventDefault() : keepWhileEditing(e))}
          onInteractOutside={(e) => sticky && e.preventDefault()}
          onOpenAutoFocus={(e) => {
            // A menu that led here takes the focus back while it closes, so autoFocus alone is not enough.
            const box = e.currentTarget as HTMLElement
            const first = box.querySelector<HTMLElement>('[data-first]')
            // On a phone the first field would bring up the keyboard before anybody wants to type.
            if (!first && !matchMedia('(pointer: coarse)').matches) return
            e.preventDefault()
            ;(first ?? box).focus()
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            if (!opener) return
            // A notice that offered the dialog may be gone by now. Then the first button of the page is a start.
            const back = opener.el.isConnected ? opener.el : document.querySelector<HTMLElement>('header button')
            back?.focus({ preventScroll: true, ...(!opener.byKeyboard && { focusVisible: false }) } as FocusOptions)
          }}
        >
          <header className={s.dialogHead}>
            <D.Title asChild>
              <h2>{title}</h2>
            </D.Title>
            {tools && <div className={s.dialogTools}>{tools}</div>}
            <D.Close asChild>
              <button type="button" aria-label="Close" className={cx(s.button, s.ghost, s.icon)}>
                <X size={16} />
              </button>
            </D.Close>
          </header>
          {description && <D.Description className="sr-only">{description}</D.Description>}
          <div className={s.dialogBody}>{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
