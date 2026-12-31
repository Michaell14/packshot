import type { Shot } from '@packshot/core'
import { type RefObject, useEffect } from 'react'
import { create } from 'zustand'
import { printKeys } from '../keys'

/** Looking instead of working: the picture by itself, and what it was made from. */

interface Looking {
  /** Everything but the picture is put away. */
  alone: boolean
  /** The screenshot is shown flat in its place, for as long as somebody holds on to it. */
  flat: boolean
  /** A move is tried out on the picture. What lies over it belongs to the project, and would be in the wrong place. */
  rehearsal: boolean
  /** What the picture shows while something is tried out on it. Null as long as that is the project. */
  trial: { shot: Shot; time: number } | null
}

export const ALONE_KEYS = printKeys('mod+\\')

export const useLooking = create<Looking>()(() => ({ alone: false, flat: false, rehearsal: false, trial: null }))

export const setAlone = (alone: boolean) => useLooking.setState({ alone })
export const toggleAlone = () => setAlone(!useLooking.getState().alone)
export const showFlat = (flat: boolean) => {
  if (useLooking.getState().flat !== flat) useLooking.setState({ flat })
}

/** Milliseconds without a move of the pointer until the bar under the picture goes too. */
const QUIET = 2000

/** Marks an element as quiet once nobody has moved the pointer or pressed a key for a while. */
export function useQuiet(ref: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    if (!on) return
    let timer = 0
    const stir = () => {
      delete ref.current?.dataset.quiet
      clearTimeout(timer)
      timer = window.setTimeout(() => ref.current && (ref.current.dataset.quiet = ''), QUIET)
    }
    stir()
    const signs = ['pointermove', 'pointerdown', 'keydown'] as const
    for (const type of signs) window.addEventListener(type, stir, { passive: true })
    return () => {
      clearTimeout(timer)
      delete ref.current?.dataset.quiet
      for (const type of signs) window.removeEventListener(type, stir)
    }
  }, [on])
}
