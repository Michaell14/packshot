import { create } from 'zustand'
import { storage } from '@/lib/storage'
import { dismiss, notify } from '@/lib/notices'
import { onShowSection } from './sections'

/** Whether the panels beside the picture are put away, so that it can have the whole width. */

const KEY = 'panels'
const NOTICE = 'panels'

export const usePanels = create<{ hidden: boolean }>()(() => ({ hidden: storage.get(KEY) === 'hidden' }))

export function hidePanels(hidden: boolean) {
  if (usePanels.getState().hidden === hidden) return
  storage.set(KEY, hidden ? 'hidden' : 'shown')
  usePanels.setState({ hidden })
  if (hidden)
    notify({
      id: NOTICE,
      text: 'The panels are hidden.',
      actions: [{ label: 'Show them', onSelect: () => hidePanels(false) }],
      seconds: 5,
    })
  else dismiss(NOTICE)
}

export const togglePanels = () => hidePanels(!usePanels.getState().hidden)

// Whoever is sent to a setting has to see it.
onShowSection(() => hidePanels(false))
