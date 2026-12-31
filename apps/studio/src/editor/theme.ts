import { useSyncExternalStore } from 'react'
import { storage } from '@/lib/storage'

export type Theme = 'dark' | 'light' | 'system'

const light = matchMedia('(prefers-color-scheme: light)')
const listeners = new Set<() => void>()
let theme = (storage.get('theme') as Theme | null) ?? 'dark'

function apply() {
  const isLight = theme === 'light' || (theme === 'system' && light.matches)
  document.documentElement.dataset.theme = isLight ? 'light' : 'dark'
}

export function initTheme() {
  apply()
  light.addEventListener('change', apply)
}

export function setTheme(next: Theme) {
  theme = next
  storage.set('theme', next)
  apply()
  for (const fn of listeners) fn()
}

export const useTheme = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => theme,
  )
