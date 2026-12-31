import '@/ui/base.css'
import { deviceInfo } from '@packshot/core'
import { createRoot } from 'react-dom/client'
import { loadBuilder } from '@/engine/devices'
import { currentShot, useEditor } from '@/store/store'
import { openLinked } from './address'
import { watchParts } from './missing-parts'
import { prepareOffline } from './offline'
import { initPersistence } from './project-actions'
import { starterProject } from './starter'
import { initTheme } from './theme'

initTheme()
watchParts()
// The editor restores the last project as its modules load, so what a first visit shows has to be in place by then.
const linked = openLinked(starterProject)
initPersistence({ restore: !linked }).then(() => {
  // The devices on show are on their way while the panels are still being put together.
  for (const d of currentShot(useEditor.getState()).devices) loadBuilder(deviceInfo(d.model).family).catch(() => {})
})
const { App } = await import('./App')
createRoot(document.getElementById('root')!).render(<App />)
void prepareOffline()
