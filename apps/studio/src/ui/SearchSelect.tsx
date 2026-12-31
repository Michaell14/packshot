import { Check, ChevronDown, Trash2 } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { IconButton, type Option, Popover } from '.'
import s from './kit.module.css'
import { TOUCH } from './layout'
import { SECOND_CLICK } from './press'

export interface SearchOption<V extends string> extends Option<V> {
  label: string
  /** Set for entries people made, which they can delete right here. */
  onRemove?(): void
}

interface SearchSelectProps<V extends string> {
  label: string
  value: V
  /** Options of one group follow each other. */
  options: SearchOption<V>[]
  onChange(value: V): void
  placeholder?: string
  /** What the typed words stand for when they are not in the list. */
  other?(query: string): SearchOption<V> | null
  /** Shown when there is nothing to choose. */
  empty: ReactNode
  onOpen?(): void
  /** Goes below the list. `close` closes it, for actions that lead away from it. */
  footer?(close: () => void): ReactNode
}

const found = (label: string, query: string) => {
  const name = label.toLowerCase()
  return query.toLowerCase().split(/\s+/).every((word) => name.includes(word))
}

/** A select for long lists: type to narrow it down, arrow keys to walk through it. */
export function SearchSelect<V extends string>(props: SearchSelectProps<V>) {
  const { label, value, options, onOpen } = props
  const [open, setOpen] = useState(false)
  const current = options.find((o) => o.value === value)
  return (
    <Popover
      label={label}
      open={open}
      onOpenChange={(next) => {
        if (next) onOpen?.()
        setOpen(next)
      }}
      trigger={
        <button type="button" className={s.select} aria-label={`${label}: ${current?.label ?? value}`}>
          <span className={s.menuText}>{current?.label ?? value}</span>
          <ChevronDown size={14} />
        </button>
      }
    >
      <SearchList {...props} close={() => setOpen(false)} />
    </Popover>
  )
}

function SearchList<V extends string>({
  label,
  value,
  options,
  onChange,
  placeholder,
  other,
  empty,
  footer,
  close,
}: SearchSelectProps<V> & { close(): void }) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState<V | undefined>(value)
  const asked = query.trim()
  const hits = asked ? options.filter((o) => found(o.label, asked)) : options
  const exact = hits.some((o) => o.label.toLowerCase() === asked.toLowerCase())
  const extra = asked && !exact ? other?.(asked) : null
  const shown = extra ? [...hits, extra] : hits
  const at = Math.max(0, shown.findIndex((o) => o.value === active))
  const optionId = (i: number) => `${id}-${i}`

  const reveal = (i: number, block: ScrollLogicalPosition) =>
    list.current?.querySelector(`[id="${optionId(i)}"]`)?.scrollIntoView({ block })
  useLayoutEffect(() => {
    // Radix places the popover first. Scrolling before that would move the page.
    list.current!.scrollTop = 0
    const row = list.current!.querySelector<HTMLElement>('[aria-selected="true"]')
    if (row) list.current!.scrollTop = row.offsetTop - list.current!.clientHeight / 2
  }, [])
  useEffect(() => {
    list.current!.scrollTop = asked ? 0 : list.current!.scrollTop
  }, [asked])

  // The others move up when a row goes. A second press right after it would hit one that nobody meant.
  const removed = useRef(Number.NEGATIVE_INFINITY)
  const settling = () => performance.now() - removed.current < SECOND_CLICK
  const remove = (i: number) => {
    if (settling() || !shown[i]?.onRemove) return
    removed.current = performance.now()
    setActive((shown[i + 1] ?? shown[i - 1])?.value)
    shown[i].onRemove()
  }
  const choose = (o: SearchOption<V> | undefined) => {
    if (!o || settling()) return
    close()
    if (o.value !== value) onChange(o.value)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const last = shown.length - 1
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + 8, PageUp: at - 8 }[e.key]
    if (to !== undefined) {
      const next = Math.min(last, Math.max(0, to))
      if (shown[next]) setActive(shown[next].value)
      reveal(next, 'nearest')
    } else if (e.key === 'Enter') choose(shown[at])
    else if (e.key === 'Delete' && !query) {
      if (!e.repeat) remove(at)
    } else return
    e.preventDefault()
  }

  return (
    <div className={s.search}>
      <input
        className={s.input}
        role="combobox"
        aria-label={`Search ${label.toLowerCase()}`}
        aria-expanded
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={shown.length ? optionId(at) : undefined}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        tabIndex={TOUCH.matches ? -1 : 0}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(undefined)
        }}
        onKeyDown={onKeyDown}
      />
      <div ref={list} id={id} className={s.searchList} role="listbox" aria-label={label} tabIndex={TOUCH.matches ? 0 : -1}>
        {shown.length === 0 && <p>{empty}</p>}
        {shown.map((o, i) => (
          <div key={o.value} role="presentation">
            {o.group && o.group !== shown[i - 1]?.group && <div className={s.menuLabel}>{o.group}</div>}
            <div
              id={optionId(i)}
              role="option"
              className={s.menuItem}
              aria-selected={o.value === value}
              data-highlighted={i === at || undefined}
              onPointerMove={() => setActive(o.value)}
              onClick={() => choose(o)}
            >
              <span className={s.menuText} style={o.style}>
                {o.label}
              </span>
              <span className={s.searchEnd}>
                {o.value === value && <Check size={14} />}
                {o.onRemove && (
                  <IconButton
                    label={`Delete ${o.label}`}
                    tabIndex={-1}
                    onClick={(e) => {
                      e.stopPropagation()
                      remove(i)
                    }}
                  >
                    <Trash2 size={14} />
                  </IconButton>
                )}
              </span>
            </div>
          </div>
        ))}
      </div>
      {footer && <div className={s.searchFoot}>{footer(close)}</div>}
    </div>
  )
}
