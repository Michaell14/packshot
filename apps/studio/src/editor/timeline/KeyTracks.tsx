import { type Shot, layerSpan } from '@packshot/core'
import { ChevronDown, Trash2 } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, memo, useEffect, useMemo, useRef, useState } from 'react'
import { currentShot, keyState, localTime, standOn, useEditor, valueAt } from '@/store/store'
import { IconButton, KeyButton, useRove } from '@/ui'
import { bare } from '@/ui/number'
import { announce } from '../announce'
import { removeAll, removeRow } from '../keep-place'
import { seek } from '../playback'
import { unitOf } from '../units'
import { KeyRange } from './KeyRange'
import {
  allKeys,
  copyKeys,
  deleteKeys,
  isBeyond,
  keyId,
  nudgeKeys,
  pasteKeys,
  pickedKeys,
  reselect,
  roomFor,
  select,
  selection,
  shiftKeys,
  shotStart,
} from './keys'
import { magnets } from './magnets'
import { type Row, type TrackRow, pathsOf, rowId, rowsOf } from './names'
import { usePainter } from './paint'
import { type Marquee, paintTracks } from './paint-tracks'
import { describeKeys, momentsOf } from './spoken-keys'
import s from './timeline.module.css'
import {
  type Edit,
  MUSIC,
  ROW,
  followPointer,
  pixelAt,
  scroller,
  snap,
  startEdit,
  timeAt,
  usePps,
  useView,
} from './view'

/** One row per animated field: names on the left, diamonds on the right. */

/* ------------------------------------------------------------------- names */

/** Written the way the panels write it. */
function shortValue(path: string, v: unknown): string {
  if (typeof v !== 'number') return ''
  return (unitOf(path, currentShot(useEditor.getState())) ?? bare(2))(v)
}

const TrackLabel = memo(function TrackLabel({ row }: { row: TrackRow }) {
  // Numbers racing by during playback help nobody and cost a render per frame.
  const value = useEditor((x) => (x.playing ? null : valueAt(x, row.path)))
  const state = useEditor((x) => (x.playing ? 'off' : keyState(x, row.path)))
  const { toggleKey, clearTrack } = useEditor.getState()
  /** Without keyframes the row goes. */
  const remove = (from: (path: string) => void) => () => removeRow('key', row.path, () => from(row.path))
  return (
    <div className={s.label} data-nested={row.nested || undefined}>
      <button
        type="button"
        className={s.labelName}
        data-row="key"
        data-id={row.path}
        aria-label={`Select all keyframes: ${row.name}`}
        onClick={() => {
          const { project } = useEditor.getState()
          const shot = currentShot(useEditor.getState())
          select(allKeys(shot, [row.path]))
          useView.setState({ row: row.path })
          announce(describeKeys(shot, selection(), [row.path], project.canvas.fps))
        }}
      >
        {row.label}
      </button>
      <IconButton label={`Remove animation: ${row.name}`} className={s.quiet} onClick={remove(clearTrack)}>
        <Trash2 size={12} />
      </IconButton>
      {typeof value === 'string' ? (
        <span className={s.chip} style={{ background: value }} />
      ) : (
        <span className={s.value}>{shortValue(row.path, value)}</span>
      )}
      <KeyButton state={state} label={row.name} onToggle={remove(toggleKey)} />
    </div>
  )
})

function GroupLabel({ row }: { row: Extract<Row, { kind: 'group' }> }) {
  const fold = () =>
    useView.setState(({ closed }) => {
      const next = new Set(closed)
      if (!next.delete(row.id)) next.add(row.id)
      return { closed: next }
    })
  return (
    <div className={s.group}>
      <button type="button" className={s.fold} aria-expanded={row.open} aria-label={row.name} onClick={fold}>
        <ChevronDown size={12} />
        <span>{row.name}</span>
      </button>
      <span className={s.count}>{row.paths.length}</span>
    </div>
  )
}

/* ------------------------------------------------------------------ tracks */

const CALM = matchMedia('(prefers-reduced-motion: reduce)')

/** Whether the bar of a layer already shows what its new keys do. */
function inBar(before: Shot, after: Shot, path: string): boolean {
  const [group, id] = path.split('.')
  if (group !== 'layers') return false
  const [was, is] = [before, after].map((shot) => JSON.stringify(layerSpan(shot, id)))
  return was !== is
}

/** Brings rows that have just been added into sight, so that new keys can be seen where they were made. */
function useNewRows(shot: Shot, rows: Row[]) {
  const known = useRef(shot)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = known.current
    known.current = shot
    const el = scroller.current
    if (!el || !root.current || before.id !== shot.id) return
    const added = Object.keys(shot.tracks).filter((path) => !(path in before.tracks) && !inBar(before, shot, path))
    // The fields themselves, or the group they are folded away in.
    const isNew = (row: Row) => (row.kind === 'track' || !row.open) && pathsOf(row).some((p) => added.includes(p))
    const first = rows.findIndex(isNew)
    if (first < 0) return
    const named = rows[first - 1]?.kind === 'group' ? first - 1 : first
    const [top, bottom] = [named * ROW, (rows.findLastIndex(isNew) + 1) * ROW]
    // The timeline may just have grown for them. What stands above and below the rows stays where it is.
    const height = el.clientHeight - root.current.offsetTop - MUSIC
    const y = el.scrollTop
    const to = Math.min(top + shot.layers.length * ROW, Math.max(y, bottom - height))
    if (to !== y) el.scrollTo({ top: to, behavior: CALM.matches ? 'auto' : 'smooth' })
  }, [shot, rows])
  return root
}

/** How far from the middle of a diamond a mouse still gets it, so that it is 24 px wide. Of two it is the nearer one. */
const REACH = 12.5

export function KeyTracks({ height }: { height: number }) {
  const shot = useEditor(currentShot)
  const start = useEditor(shotStart)
  const closed = useView((v) => v.closed)
  const row = useView((v) => v.row)
  const fps = useEditor((x) => x.project.canvas.fps)
  usePps()
  const rows = useMemo(() => rowsOf(shot, closed), [shot, closed])
  const marquee = useRef<Marquee | null>(null)
  const labels = useRove()
  /** Somebody steps through the keys instead of pointing at them, and has to see in which row. */
  const [stepping, setStepping] = useState(false)
  const cursor = rows.findIndex((r) => rowId(r) === row)
  const canvas = usePainter((g, w, h, css) =>
    paintTracks(g, w, h, css, { rows, shot, start, marquee: marquee.current, cursor: stepping ? cursor : -1 }),
  )

  const root = useNewRows(shot, rows)

  // Undo, templates and other panels can remove keys that are selected here.
  useEffect(() => reselect(shot), [shot])

  /** Ids of the keys under a point of the canvas. */
  const hit = (x: number, y: number, reach = REACH): string[] => {
    const row = rows[Math.floor((y + useView.getState().scrollY) / ROW)]
    if (!row) return []
    let best = reach
    let found: string[] = []
    for (const path of pathsOf(row))
      for (const k of shot.tracks[path] ?? []) {
        const d = Math.abs(pixelAt(start + k.t) - x)
        if (d < best - 0.5) {
          best = d
          found = [keyId(path, k.t)]
        } else if (d < best + 0.5 && found.length) found.push(keyId(path, k.t))
      }
    return found
  }

  const inside = (m: Marquee): string[] => {
    const { scrollX } = useView.getState()
    const [t0, t1] = [Math.min(m.x0, m.x1), Math.max(m.x0, m.x1)].map((x) => timeAt(x - scrollX) - start)
    const [r0, r1] = [Math.min(m.y0, m.y1), Math.max(m.y0, m.y1)].map((y) => Math.floor(y / ROW))
    return rows
      .slice(Math.max(0, r0), r1 + 1)
      .flatMap(pathsOf)
      .flatMap((path) =>
        (shot.tracks[path] ?? []).filter((k) => k.t >= t0 && k.t <= t1).map((k) => keyId(path, k.t)),
      )
  }

  /** Where the playhead was sent to stand on a key. The key may have been moved on from there. */
  const stood = useRef(-1)
  /** The playhead goes to a key, and never into the next shot. */
  const standAt = (t: number) => {
    seek(start + standOn(useEditor.getState(), t), shot.id)
    stood.current = useEditor.getState().time
  }

  const dragKeys = (e: PointerEvent<HTMLDivElement>, ids: string[]) => {
    const adding = e.shiftKey || e.metaKey || e.ctrlKey
    const before = selection()
    const already = ids.every((id) => before.has(id))
    if (adding) select(already ? [...before].filter((id) => !ids.includes(id)) : [...before, ...ids])
    else if (!already) select(ids)
    if (adding && already) return

    const picked = pickedKeys(shot, selection())
    const times = [...new Set(picked.map((p) => p.key.t))]
    const chosen = new Set(selection())
    const targets = [
      ...magnets(shot, start),
      ...Object.entries(shot.tracks).flatMap(([path, keys]) =>
        keys.filter((k) => !chosen.has(keyId(path, k.t))).map((k) => k.t),
      ),
    ]
    const seen = times.filter((t) => !isBeyond(shot, t))
    const [back, on] = roomFor(shot, times)
    let edit: Edit | null = null
    const pps = (timeAt(100) - timeAt(0)) / 100
    followPointer(e, {
      rolls: true,
      move: (ev, dx) => {
        edit ??= startEdit()
        const wanted = Math.min(on, Math.max(back, dx * pps))
        const magnet = ev.metaKey || ev.ctrlKey ? { by: 0, at: null } : snap(seen.map((t) => t + wanted), targets)
        select(shiftKeys(edit, chosen, wanted + magnet.by, ev.altKey))
        useView.setState({ guide: magnet.at === null ? null : start + magnet.at })
      },
      end: (moved) => {
        useView.setState({ guide: null })
        edit?.end()
        if (!moved && !adding) standAt(pickedKeys(shot, ids)[0].key.t)
      },
      cancel: () => {
        edit?.cancel()
        useView.setState({ guide: null })
        select(before)
      },
    })
  }

  const press = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const box = e.currentTarget.getBoundingClientRect()
    const [x, y] = [e.clientX - box.left, e.clientY - box.top]
    const ids = hit(x, y, e.pointerType === 'touch' ? 16 : REACH)
    const under = rows[Math.floor((y + useView.getState().scrollY) / ROW)]
    setStepping(false)
    useView.setState({ row: under ? rowId(under) : null })
    if (ids.length) {
      dragKeys(e, ids)
      return
    }
    const { scrollX, scrollY } = useView.getState()
    const before = selection()
    const kept = e.shiftKey ? [...before] : []
    const repaint = (m: Marquee | null) => {
      marquee.current = m
      select([...kept, ...(m ? inside(m) : [])])
    }
    followPointer(e, {
      rolls: true,
      move: (_, dx, dy) => {
        const down = y + dy + useView.getState().scrollY
        repaint({
          x0: x + scrollX,
          y0: y + scrollY,
          x1: x + dx + scrollX,
          y1: Math.min(rows.length * ROW, Math.max(0, down)),
        })
      },
      end: (moved) => {
        marquee.current = null
        if (moved) select(selection())
        else {
          select(kept)
          seek(timeAt(x))
        }
      },
      cancel: () => {
        marquee.current = null
        select(before)
      },
    })
  }

  const hover = (e: PointerEvent<HTMLDivElement>) => {
    if (e.buttons) return
    const box = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.cursor = hit(e.clientX - box.left, e.clientY - box.top).length ? 'grab' : 'default'
  }

  /** The fields the arrow keys go through: those of their row, or all of them before there is one. */
  const pathsNow = () => (rows[cursor] ? pathsOf(rows[cursor]) : Object.keys(shot.tracks))
  const tell = (paths = pathsNow()) =>
    announce(describeKeys(currentShot(useEditor.getState()), selection(), paths, fps))

  const keysAt = (paths: string[], t: number) => {
    const near = Object.fromEntries(paths.map((p) => [p, shot.tracks[p].filter((k) => Math.abs(k.t - t) < 1e-3)]))
    return allKeys({ ...shot, tracks: near })
  }

  /** Goes to a moment with a key in the row, and selects what is there. */
  const land = (t: number) => {
    select(keysAt(pathsNow(), t))
    standAt(t)
    tell()
  }

  /** The key before or after the selected ones, or else the playhead. One under it comes first, unless it is selected. */
  const jump = (by: 1 | -1) => {
    const state = useEditor.getState()
    const paths = pathsNow()
    const picked = pickedKeys(shot, selection()).filter(({ path }) => paths.includes(path))
    // They count from where they are now, as long as they are one moment that the playhead went to.
    const moved = state.time === stood.current && new Set(picked.map(({ key }) => key.t.toFixed(3))).size === 1
    const now = moved ? standOn(state, picked[0].key.t) : localTime(state)
    const near = 0.5 / fps + 1e-6
    const times = momentsOf(shot, paths)
    const here = times.find((t) => Math.abs(standOn(state, t) - now) < near)
    const taken = here !== undefined && keysAt(paths, here).every((id) => selection().has(id))
    if (here !== undefined && !taken) return land(here)
    const next = by > 0 ? times.find((t) => standOn(state, t) > now + near) : times.findLast((t) => t < now - near)
    if (next === undefined) announce(by > 0 ? 'Last keyframe' : 'First keyframe')
    else land(next)
  }

  /** Into the row above or below, to the keys under the playhead. Above the first row are all of them together. */
  const turnTo = (by: 1 | -1) => {
    const at = Math.max(-1, Math.min(rows.length - 1, cursor + by))
    const to = rows[at]
    const paths = to ? pathsOf(to) : Object.keys(shot.tracks)
    useView.setState({ row: to ? rowId(to) : null })
    const state = useEditor.getState()
    const now = localTime(state)
    const here = momentsOf(shot, paths).find((t) => Math.abs(standOn(state, t) - now) < 0.5 / fps + 1e-6)
    select(here === undefined ? [] : keysAt(paths, here))
    const el = scroller.current
    const lane = root.current?.offsetTop ?? 0
    // The row has to be seen, between what stays at the top and the music at the bottom.
    if (el && to) {
      const [top, bottom] = [(shot.layers.length + at) * ROW, (at + 1) * ROW - (el.clientHeight - lane - MUSIC)]
      el.scrollTop = Math.min(top, Math.max(bottom, el.scrollTop))
    }
    const name = to?.name ?? 'All settings'
    const count = momentsOf(shot, paths).length
    if (here === undefined) announce(`${name}, no keyframe here, ${count} in the row`)
    else if (to) tell(paths)
    else announce(`${name}. ${describeKeys(shot, selection(), paths, fps)}`)
  }

  const key = (e: KeyboardEvent) => {
    const picked = selection()
    const mod = e.metaKey || e.ctrlKey
    const arrow = { ArrowLeft: -1, ArrowRight: 1 }[e.key] as -1 | 1 | undefined
    const turn = { ArrowUp: -1, ArrowDown: 1 }[e.key] as -1 | 1 | undefined
    const page = { PageUp: -1, PageDown: 1 }[e.key] as -1 | 1 | undefined
    const end = { Home: 0, End: -1 }[e.key]
    setStepping(true)
    if (page || (arrow && mod)) jump((page ?? arrow)!)
    else if (arrow) {
      if (picked.size) nudgeKeys((arrow * (e.shiftKey ? 10 : 1)) / fps)
      tell()
    } else if (turn) turnTo(turn)
    else if (end !== undefined) land(momentsOf(shot, pathsNow()).at(end)!)
    else if (e.key === 'Enter' && picked.size) useView.setState({ easing: true })
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  /** What is chosen can be edited from the names of the rows as well, which is where a whole row is chosen. */
  const edit = (e: KeyboardEvent) => {
    const picked = selection()
    const mod = e.metaKey || e.ctrlKey
    if ((e.key === 'Delete' || e.key === 'Backspace') && picked.size) removeAll('key', () => deleteKeys(picked))
    else if (e.key === 'Escape' && picked.size) select([])
    else if (mod && e.key === 'a') {
      select(allKeys(shot))
      tell()
    } else if (mod && e.key === 'c') copyKeys(picked)
    else if (mod && e.key === 'x') {
      copyKeys(picked)
      removeAll('key', () => deleteKeys(picked))
    } else if (mod && e.key === 'v') pasteKeys()
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  if (!rows.length)
    return (
      <div className={s.empty}>
        <p>Nothing moves yet. Pick a move from Animate, or record a change.</p>
      </div>
    )

  return (
    <div ref={root} className={s.tracks} style={{ height: rows.length * ROW }} onKeyDown={edit}>
      <div className={s.labels} role="toolbar" aria-label="Animated settings" {...labels}>
        {rows.map((row) =>
          row.kind === 'group' ? <GroupLabel key={row.id} row={row} /> : <TrackLabel key={row.path} row={row} />,
        )}
      </div>
      <div className={s.lanes}>
        <div
          className={s.lane}
          style={{ height: Math.min(height, rows.length * ROW) }}
          role="application"
          tabIndex={0}
          aria-label="Keyframes. Up and down change the row, Page Up and Page Down go from key to key, left and right move the selected ones, Enter opens the curve."
          onFocus={(e) => setStepping(e.currentTarget.matches(':focus-visible'))}
          onBlur={() => setStepping(false)}
          onPointerDown={press}
          onPointerMove={hover}
          onDoubleClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            if (hit(e.clientX - box.left, e.clientY - box.top).length) useView.setState({ easing: true })
          }}
          onKeyDown={key}
        >
          <canvas ref={canvas} aria-hidden="true" />
          <KeyRange rows={rows} shot={shot} start={start} />
        </div>
      </div>
    </div>
  )
}
