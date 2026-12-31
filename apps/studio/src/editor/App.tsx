import { Suspense } from 'react'
import { useEditor } from '@/store/store'
import { TooltipProvider, usePhone } from '@/ui'
import { Announcer } from './Announcer'
import s from './app.module.css'
import { Boundary } from './Boundary'
import { Intake } from './intake/Intake'
import { later } from './later'
import { newProject } from './project-actions'
import { Sheet } from './Sheet'
import { useShortcuts } from './shortcuts'
import { usePanels } from './side-panels'
import { StudioPanel } from './StudioPanel'
import { SubjectPanel } from './SubjectPanel'
import { TopBar } from './TopBar'
import { useLooking } from './viewport/alone'
import { Viewport } from './Viewport'

const Timeline = later(() => import('./timeline/Timeline').then((m) => m.Timeline))
const ShotThumbs = later(() => import('./shots/ShotThumbs').then((m) => m.ShotThumbs))
const DIALOGS = {
  export: later(() => import('./export/ExportDialog').then((m) => m.ExportDialog)),
  templates: later(() => import('./templates/TemplatesDialog').then((m) => m.TemplatesDialog)),
  'save-template': later(() => import('./templates/SaveTemplateDialog').then((m) => m.SaveTemplateDialog)),
  connect: later(() => import('./connect/ConnectDialog').then((m) => m.ConnectDialog)),
  shortcuts: later(() => import('./ShortcutsDialog').then((m) => m.ShortcutsDialog)),
}

/** Nobody is locked out by a project that cannot be shown: a new one takes its place, and it stays in the list. */
export const App = () => (
  <Boundary name="The editor" instead={{ label: 'New project', onSelect: newProject }}>
    <Editor />
  </Boundary>
)

/**
 * Left: what is in the shot (media, devices, layers).
 * Right: how it is shot (camera, focus, light, backdrop, effects).
 * Below: the shots, as a row of pictures for stills and as a timeline for video.
 * On phones all of it becomes one sheet of tabs, timeline included, under the picture or beside it.
 * For a look at the picture alone, the rest goes out of sight and stays as it is.
 */
function Editor() {
  const video = useEditor((x) => x.mode === 'video')
  const several = useEditor((x) => x.project.shots.length > 1)
  const dialog = useEditor((x) => x.dialog)
  const phone = usePhone()
  const panels = usePanels((x) => !x.hidden) && !phone
  const alone = useLooking((x) => x.alone)
  const Dialog = dialog && DIALOGS[dialog]
  useShortcuts()
  return (
    <TooltipProvider>
      <div className={s.app} data-wide={(!panels && !phone) || undefined} data-alone={alone || undefined}>
        <header className={s.top} data-region>
          <TopBar compact={phone} />
        </header>
        {panels && (
          <aside className={s.left} data-region aria-label="Subject">
            <Boundary name="This panel">
              <SubjectPanel />
            </Boundary>
          </aside>
        )}
        <main className={s.view} data-region>
          <Boundary name="The picture">
            <Viewport />
          </Boundary>
        </main>
        {several && !video && (
          <div className={s.shots} data-region>
            <Boundary name="The strip of shots">
              <Suspense>
                <ShotThumbs />
              </Suspense>
            </Boundary>
          </div>
        )}
        {panels && (
          <aside className={s.right} data-region aria-label="Studio">
            <Boundary name="This panel">
              <StudioPanel />
            </Boundary>
          </aside>
        )}
        {video && !phone && (
          <footer className={s.time} data-region aria-label="Timeline">
            <Boundary name="The timeline">
              <Suspense>
                <Timeline />
              </Suspense>
            </Boundary>
          </footer>
        )}
        {phone && <Sheet />}
      </div>

      {/* Window-wide helpers without a place in the layout, such as drop and paste, mount here. */}
      <Intake />
      <Announcer />

      {Dialog && (
        <Boundary key={dialog} name="This window">
          <Suspense>
            <Dialog />
          </Suspense>
        </Boundary>
      )}
    </TooltipProvider>
  )
}
