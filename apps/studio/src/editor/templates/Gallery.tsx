import { COLLECTIONS, TEMPLATES, type Template, wishesOf } from '@packshot/core'
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { KINDS } from '@/lib/kinds'
import { notify, report } from '@/lib/notices'
import { type OwnTemplate, type RemovedTemplate, removeOwnTemplate } from '@/lib/own-templates'
import { Button, SECOND_CLICK, useRove } from '@/ui'
import { reducedMotion } from '../viewport/gesture'
import { type DeviceFilter, matches } from './find'
import { Print } from './Print'
import { canPreview, isQuick, usePreviews, wantPreviews } from './preview/previews'
import { type Mine, isDressed, wholeKey, wholeScene } from './scenes'
import s from './templates.module.css'
import { hang } from './wall'

const YOURS = 'yours'
const FOUND = 'found'
const LOOSE = { id: '', name: 'More', description: '' }
const GAP = 14
const NOTHING = 'Nothing found. Try a device, a colour or a mood.'
/** Milliseconds the pointer rests on a print before that counts as looking at it. */
const GLANCE = 130

/** How high the prints hang, for the width of the wall. */
const heightFor = (width: number) => (width >= 860 ? 232 : width >= 560 ? 196 : 168)

const ratioOf = ({ project }: Template) => {
  const { width, height } = { width: 1920, height: 1080, ...project.canvas }
  return width / height
}

interface Group {
  id: string
  name: string
  description: string
  templates: OwnTemplate[]
}

interface GalleryProps {
  own: OwnTemplate[]
  mine: Mine
  query: string
  device: DeviceFilter
  /** Something else is in front of the wall. */
  paused: boolean
  onPick(template: Template): void
  /** Takes back the search and the filter. */
  onAll(): void
}

/** Every template as a wall of prints, collection by collection. */
export function Gallery({ own, mine, query, device, paused, onPick, onAll }: GalleryProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const wall = useRef<HTMLDivElement>(null)
  const rove = useRove(wall)
  const rail = useRove()
  const [width, setWidth] = useState(0)
  const [current, setCurrent] = useState('')
  const layout = `${query}|${device}|${width}|${own.length}`
  const near = useNear(scroller, wall, layout)
  const inView = useInView(scroller, wall, layout)
  const { removed, remove, restore, settling } = useRemoval()

  useLayoutEffect(() => {
    const el = wall.current!
    const measure = () => setWidth(el.clientWidth)
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [])

  // What was asked for begins at the top.
  useLayoutEffect(() => {
    scroller.current!.scrollTop = 0
  }, [query, device])

  /** The picture that a template was made for, where that is none of theirs. */
  const wants = useMemo(() => {
    const { from } = mine
    return new Map(
      TEMPLATES.flatMap((t) => {
        const { suits, open } = wishesOf(t, from)
        return suits ? [] : [[t.id, open[0].picture] as const]
      }),
    )
    // Only another picture changes that.
  }, [mine.pictures])
  const everything = useMemo<Group[]>(() => {
    const of = (id: string) => TEMPLATES.filter((t) => (t.collection ?? '') === id)
    // What suits their pictures comes first.
    const sorted = (list: Template[]) => list.toSorted((a, b) => Number(wants.has(a.id)) - Number(wants.has(b.id)))
    return [
      { id: YOURS, name: 'Yours', description: 'Templates you saved. They stay in this browser.', templates: own },
      ...[...COLLECTIONS, LOOSE].map((c) => ({ ...c, templates: sorted(of(c.id)) })),
    ]
  }, [own, wants])
  const asked = !!query.trim() || device !== 'all'
  const groups = useMemo<Group[]>(() => {
    if (!asked) return everything
    // What was asked for hangs together. Collections of one or two would leave the wall half empty.
    const templates = everything.flatMap((g) => g.templates).filter((t) => matches(t, query, device))
    const count = templates.length
    return [{ id: FOUND, name: `${count} template${count === 1 ? '' : 's'}`, description: '', templates }]
  }, [everything, asked, query, device])
  const answer = !asked ? '' : groups[0].templates.length ? [groups[0].name, about(query, device)].filter(Boolean).join(' ') : NOTHING
  const said = useSettled(answer)
  /** Where it says that one was deleted, even if it was the last. */
  const tells = (g: Group) => !!removed && (g.id === YOURS || g.id === FOUND)
  const kept = (g: Group) => g.templates.length > 0 || tells(g)
  const shown = groups.filter(kept)

  const height = heightFor(width)
  const rows = useMemo(
    () => new Map(groups.map((g) => [g.id, hang(g.templates.map(ratioOf), width, height, GAP)])),
    [groups, width, height],
  )

  // Prints with the person's own screen: the one they look at, then the first row, then whatever is in view.
  const lead = shown.find((g) => g.templates.length)
  const first = lead && width ? lead.templates.slice(0, rows.get(lead.id)?.[0]?.to) : []
  useEffect(() => {
    if (paused || !canPreview()) return
    const plan = () => {
      const all = shown.flatMap((g) => g.templates)
      const looked = all.find((t) => t.id === near)
      const seen = isQuick() ? all.filter((t) => inView.has(t.id)) : []
      const list = [...new Set([...(looked ? [looked] : []), ...first, ...seen])].filter((t) => isDressed(t, mine))
      wantPreviews(list.map((t) => ({ ...wholeScene(t, mine), urgent: t === looked })))
    }
    plan()
    // The first one that is done tells how quick this computer is.
    return usePreviews.subscribe(plan)
  })

  const scrolled = () => {
    const el = scroller.current!
    const sections = [...wall.current!.querySelectorAll<HTMLElement>('section')]
    const atEnd = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2
    const at = atEnd ? sections.at(-1) : (sections.findLast((x) => x.offsetTop <= el.scrollTop + 60) ?? sections[0])
    setCurrent(at?.dataset.group ?? '')
  }
  const goTo = (id: string) => {
    // The whole wall is back before the way there is measured.
    if (asked) flushSync(onAll)
    wall.current
      ?.querySelector(`[data-group="${id}"]`)
      ?.scrollIntoView({ block: 'start', behavior: asked || reducedMotion.matches ? 'auto' : 'smooth' })
  }
  const active = asked ? '' : shown.some((g) => g.id === current) ? current : shown[0]?.id

  const drop = useCallback((t: OwnTemplate) => void remove(t), [remove])
  const pick = useCallback((t: Template) => !settling() && onPick(t), [settling, onPick])
  return (
    <div className={s.gallery} inert={paused}>
      <p className="sr-only" role="status">
        {said}
      </p>
      <nav className={s.rail} aria-label="Collections" {...rail}>
        {everything.filter(kept).map((g) => (
          <button key={g.id} type="button" aria-current={g.id === active || undefined} onClick={() => goTo(g.id)}>
            {g.name}
          </button>
        ))}
      </nav>
      <div className={s.scroller} ref={scroller} onScroll={scrolled}>
        <div className={s.wall} {...rove} role="group" aria-label="Templates">
          {!shown.length && <p className={s.empty}>{NOTHING}</p>}
          {width > 0 &&
            shown.map((g) => (
              <section key={g.id} data-group={g.id} aria-label={g.name}>
                <header>
                  <h3>{g.name}</h3>
                  {removed && tells(g) ? (
                    <p role="status">
                      Deleted {removed.name}.
                      <Button variant="ghost" onClick={restore}>
                        Undo
                      </Button>
                    </p>
                  ) : (
                    g.description && <p>{g.description}</p>
                  )}
                </header>
                {rows.get(g.id)!.map((row) => (
                  <div key={g.templates[row.from].id} className={s.line} style={{ gap: GAP }}>
                    {g.templates.slice(row.from, row.to).map((t) => (
                      <Print
                        key={t.id}
                        template={t}
                        width={Math.floor(row.height * ratioOf(t) * 100) / 100}
                        height={row.height}
                        mine={wholeKey(t, mine)}
                        wants={wants.get(t.id)}
                        near={!paused && near === t.id}
                        onPick={pick}
                        onDelete={own.includes(t) ? drop : undefined}
                      />
                    ))}
                  </div>
                ))}
              </section>
            ))}
        </div>
      </div>
    </div>
  )
}

/** "for watch, laptops" */
const about = (query: string, device: DeviceFilter) => {
  const kind = KINDS.find((k) => k.id === device && k.id !== 'all')?.name.toLowerCase()
  const words = [query.trim(), kind].filter(Boolean).join(', ')
  return words && `for ${words}`
}

/** Milliseconds without another letter until the answer to a search is spoken. */
const SETTLED = 400

/** Text for those who listen. It waits for the typing to end instead of answering every letter. */
function useSettled(text: string): string {
  const [said, setSaid] = useState('')
  useEffect(() => {
    const timer = setTimeout(setSaid, SETTLED, text)
    return () => clearTimeout(timer)
  }, [text])
  return said
}

type Area = RefObject<HTMLDivElement | null>

const templateAt = (target: EventTarget | null) =>
  (target as Element | null)?.closest?.<HTMLElement>('[data-template]')?.dataset.template ?? ''

/**
 * The template somebody looks at: under a pointer that rests, under the
 * keyboard focus, or for fingers the film in the middle of the screen.
 */
function useNear(scroller: Area, wall: Area, layout: string): string {
  const [near, setNear] = useState('')
  useEffect(() => {
    if (matchMedia('(hover: hover)').matches) return
    const middle = new Set<string>()
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = templateAt(e.target)
          if (e.isIntersecting) middle.add(id)
          else middle.delete(id)
        }
        setNear([...middle][0] ?? '')
      },
      { root: scroller.current, rootMargin: '-38% 0px -38% 0px' },
    )
    for (const el of wall.current!.querySelectorAll('[data-template][data-film]')) watcher.observe(el)
    return () => watcher.disconnect()
  }, [scroller, wall, layout])
  useEffect(() => {
    const el = wall.current!
    let timer = 0
    const look = (id: string, wait = GLANCE) => {
      clearTimeout(timer)
      timer = window.setTimeout(setNear, wait, id)
    }
    const over = (e: PointerEvent) => e.pointerType !== 'touch' && look(templateAt(e.target))
    const leave = () => look('')
    const focus = (e: FocusEvent) => (e.target as Element).matches(':focus-visible') && look(templateAt(e.target))
    el.addEventListener('pointerover', over)
    el.addEventListener('pointerleave', leave)
    el.addEventListener('focusin', focus)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('pointerover', over)
      el.removeEventListener('pointerleave', leave)
      el.removeEventListener('focusin', focus)
    }
  }, [wall])
  return near
}

/** Ids of the templates that are in view. `layout` says when there are others to watch. */
function useInView(scroller: Area, wall: Area, layout: string): ReadonlySet<string> {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    const now = new Set<string>()
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = templateAt(e.target)
          if (e.isIntersecting) now.add(id)
          else now.delete(id)
        }
        setSeen(new Set(now))
      },
      { root: scroller.current, threshold: 0.4 },
    )
    for (const el of wall.current!.querySelectorAll('[data-template]')) watcher.observe(el)
    return () => watcher.disconnect()
  }, [scroller, wall, layout])
  return seen
}

const notBack = (error: unknown) => report(error, 'The template could not be brought back.')

/** The way back to a deleted template, for when the gallery that offered it has closed. */
const offerBack = (template: RemovedTemplate) =>
  notify({
    id: 'template-removed',
    text: `Deleted ${template.name}.`,
    actions: [{ label: 'Undo', onSelect: () => void template.restore().catch(notBack) }],
    seconds: 10,
    onExpire: template.release,
  })

/** Deleting a template of one's own, which can be taken back until the next one goes or shortly after the gallery closes. */
function useRemoval() {
  const [removed, setRemoved] = useState<RemovedTemplate | null>(null)
  const latest = useRef(removed)
  latest.current = removed
  useEffect(() => () => void (latest.current && offerBack(latest.current)), [])
  // The others move up when a print goes. A second press right after it would hit one that nobody meant.
  const last = useRef(Number.NEGATIVE_INFINITY)
  const settling = useCallback(() => performance.now() - last.current < SECOND_CLICK, [])
  const remove = useCallback(async (template: OwnTemplate) => {
    if (settling()) return
    last.current = performance.now()
    try {
      const gone = await removeOwnTemplate(template.id)
      last.current = performance.now()
      latest.current?.release()
      setRemoved(gone)
    } catch (error) {
      report(error, 'The template could not be deleted.')
    }
  }, [settling])
  const restore = () => void removed?.restore().then(() => setRemoved(null), notBack)
  return { removed, remove, restore, settling }
}
