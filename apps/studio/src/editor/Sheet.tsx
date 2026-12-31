import { Suspense, useEffect, useRef, useState } from 'react'
import { useEditor } from '@/store/store'
import { Dock, useRove } from '@/ui'
import s from './app.module.css'
import { Boundary } from './Boundary'
import { later } from './later'
import { STUDIO_SECTIONS } from './StudioPanel'
import { SUBJECT_SECTIONS } from './SubjectPanel'
import { onShowSection } from './sections'
import { CanvasPicker } from './studio/CanvasPicker'
import { reducedMotion } from './viewport/gesture'

const Transport = later(() => import('./timeline/Transport').then((m) => m.Transport))
const Scrubber = later(() => import('./timeline/Scrubber').then((m) => m.Scrubber))
const Tracks = later(() => import('./timeline/Timeline').then((m) => m.Tracks))

const SECTIONS = [...SUBJECT_SECTIONS, ...STUDIO_SECTIONS]
const TIMELINE = { title: 'Timeline', Section: Tracks }

/**
 * Both panels and the timeline as one sheet, a tab at a time, so the picture
 * always keeps more than half of the screen. It lies below the picture, or
 * beside it on a phone held sideways. Tapping the open tab folds it away.
 */
export function Sheet() {
  const video = useEditor((x) => x.mode === 'video')
  const [tab, setTab] = useState<string | null>(video ? TIMELINE.title : SECTIONS[0].title)
  // Whoever switches to video wants to see time, and there is none in an image.
  useEffect(() => setTab((now) => (video ? TIMELINE.title : now === TIMELINE.title ? SECTIONS[0].title : now)), [video])
  useEffect(() => onShowSection(setTab), [])
  const list = useRef<HTMLDivElement>(null)
  const rove = useRove(list)
  useEffect(() => {
    const behavior = reducedMotion.matches ? 'auto' : 'smooth'
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior })
  }, [tab, video])
  const [dock, setDock] = useState<HTMLDivElement | null>(null)
  const tabs = video ? [TIMELINE, ...SECTIONS] : SECTIONS
  const active = tabs.find((t) => t.title === tab)
  return (
    <Dock value={dock}>
      <div className={s.sheet} data-region>
        {video && (
          <Boundary name="The timeline">
            <Suspense fallback={<div className={s.transportSpace} />}>
              <Transport />
              <Scrubber />
            </Suspense>
          </Boundary>
        )}
        <div className={s.dock} ref={setDock}>
          <div className={s.tabs}>
            <div className={s.tabRow} {...rove}>
              <button type="button" onClick={() => useEditor.getState().open('templates')}>
                Templates
              </button>
              <div role="tablist" aria-label="Controls">
                {tabs.map((t) => (
                  <button
                    key={t.title}
                    type="button"
                    role="tab"
                    aria-selected={t.title === tab}
                    aria-controls="sheet"
                    onClick={() => setTab(t.title === tab ? null : t.title)}
                  >
                    {t.title}
                  </button>
                ))}
              </div>
            </div>
            <div className={s.pinned}>
              <CanvasPicker />
            </div>
          </div>
          {active && (
            // A panel of its own for each tab, so none opens halfway down because the last one was scrolled.
            <div key={active.title} id="sheet" role="tabpanel" aria-label={active.title} className={s.sheetBody}>
              <Boundary name="This panel">
                <Suspense>
                  <active.Section />
                </Suspense>
              </Boundary>
            </div>
          )}
        </div>
      </div>
    </Dock>
  )
}
