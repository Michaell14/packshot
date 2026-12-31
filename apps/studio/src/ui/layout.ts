import { createContext, useSyncExternalStore } from 'react'

/**
 * Phones both ways up, and tablets held upright: three columns would leave the
 * picture a sliver, so all controls share one sheet. Repeated in the style sheets.
 */
const PHONE = matchMedia('(max-width: 760px), (max-width: 900px) and (orientation: portrait), (max-height: 480px)')

const onChange = (changed: () => void) => {
  PHONE.addEventListener('change', changed)
  return () => PHONE.removeEventListener('change', changed)
}

export const usePhone = () => useSyncExternalStore(onChange, () => PHONE.matches)

const onResize = (changed: () => void) => {
  addEventListener('resize', changed)
  return () => removeEventListener('resize', changed)
}

/** Whether the window is at least this wide. */
export const useRoom = (width: number) => useSyncExternalStore(onResize, () => innerWidth >= width)

/** Without a mouse, focus in a field brings up the keyboard, which covers half of what is there to choose from. */
export const TOUCH = matchMedia('(pointer: coarse)')

/**
 * The element popovers open in on a phone. They take the place of the controls
 * then, instead of lying over the picture that these change. Null where there
 * is room for them to float.
 */
export const Dock = createContext<HTMLElement | null>(null)
