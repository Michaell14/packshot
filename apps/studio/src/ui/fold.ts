import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { storage } from '@/lib/storage'

/**
 * What is folded open in the panels. It is kept between visits, and it lives
 * outside the sections so that one of them can close the others.
 */
const states = new Map<string, boolean>()
const listeners = new Set<() => void>()

const subscribe = (changed: () => void) => {
  listeners.add(changed)
  return () => listeners.delete(changed)
}

function read(key: string, byDefault: boolean): boolean {
  const known = states.get(key)
  if (known !== undefined) return known
  const saved = storage.get(key)
  const open = saved === null ? byDefault : saved === '1'
  states.set(key, open)
  return open
}

export function setOpen(keys: readonly string[], open: boolean) {
  for (const key of keys) {
    states.set(key, open)
    storage.set(key, open ? '1' : '0')
  }
  for (const changed of listeners) changed()
}

export function useOpen(key: string, byDefault = false): [open: boolean, set: (open: boolean) => void] {
  const open = useSyncExternalStore(subscribe, () => read(key, byDefault))
  return [open, useCallback((next: boolean) => setOpen([key], next), [key])]
}

/** Nothing moves by itself for people who asked their system for less movement. */
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const TIME = 160

/**
 * Lets a part of a panel grow and shrink instead of popping in and out, and
 * keeps it on the page until it has closed. `gap` is the distance to what
 * follows, which comes and goes with it.
 */
export function useFold(open: boolean, gap = 0) {
  const node = useRef<HTMLDivElement>(null)
  const was = useRef(open)
  const [shown, setShown] = useState(open)
  if (open && !shown) setShown(true)
  useLayoutEffect(() => {
    if (was.current === open) return
    was.current = open
    const el = node.current
    if (!el || still()) {
      setShown(open)
      return
    }
    // Pressed again on the way: go back from where it is.
    const running = el.getAnimations()
    const now = running.length ? el.offsetHeight : null
    for (const a of running) a.cancel()
    const full = el.offsetHeight || 1
    const at = (height: number) => ({
      height: `${height}px`,
      marginBottom: `${gap * (height / full - 1)}px`,
      overflow: 'clip',
    })
    const move = el.animate([at(now ?? (open ? 0 : full)), at(open ? full : 0)], {
      duration: TIME,
      easing: 'ease-out',
      fill: open ? 'none' : 'forwards',
    })
    if (!open) move.onfinish = () => setShown(false)
  }, [open, gap])
  return { ref: node, shown }
}
