import type { Template } from '@packshot/core'
import { BookmarkPlus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { KINDS } from '@/lib/kinds'
import { loadOwnTemplates, useOwnTemplates } from '@/lib/own-templates'
import { report } from '@/lib/notices'
import { useEditor } from '@/store/store'
import { Button, Dialog, Segmented, Select, TextInput } from '@/ui'
import { type Taken, origin, takeLook, takeWhole, weigh } from './actions'
import { Choice } from './Choice'
import type { DeviceFilter } from './find'
import { Gallery } from './Gallery'
import { stopPreviews } from './preview/previews'
import { mineOf } from './scenes'
import s from './templates.module.css'

const DEVICES = KINDS.map(({ id, name }) => ({ value: id, label: name }))

/** A keyboard on the screen would cover half of what people came to see. */
const typing = matchMedia('(hover: hover)').matches

/** Finished scenes to start from. What people brought themselves moves into them. */
export function TemplatesDialog() {
  useEditor((x) => x.project)
  const from = origin()
  const own = useOwnTemplates((x) => x.templates)
  const mine = useMemo(() => mineOf(from), [from])
  const [chosen, setChosen] = useState<{ template: Template; taken: Taken } | null>(null)
  const [query, setQuery] = useState('')
  const [device, setDevice] = useState<DeviceFilter>('all')
  const cameFrom = useRef<HTMLElement>(null)
  const { open } = useEditor.getState()
  useEffect(() => {
    loadOwnTemplates().catch((error) => {
      useOwnTemplates.setState({ templates: [] })
      report(error, 'Your own templates could not be read.')
    })
    return stopPreviews
  }, [])

  const use = (take: (template: Template) => void, template: Template) => {
    stopPreviews()
    take(template)
    open(null)
  }
  const pick = (template: Template) => {
    const taken = weigh(template, from)
    if (!taken) return use(takeWhole, template)
    cameFrom.current = document.activeElement as HTMLElement
    setChosen({ template, taken })
  }
  const back = () => {
    setChosen(null)
    // Once the wall can be reached again.
    requestAnimationFrame(() => cameFrom.current?.focus({ preventScroll: true }))
  }

  const showAll = () => {
    setQuery('')
    setDevice('all')
  }

  return (
    <Dialog
      open
      tall
      onClose={() => open(null)}
      title="Templates"
      description="Pick a finished scene. Your own pictures and words move into it."
      width={1240}
      tools={
        <>
          <TextInput
            type="search"
            className={s.search}
            placeholder="Search"
            aria-label="Search templates"
            data-first={typing || undefined}
            data-editing={query ? '' : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setChosen(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('')
              if (e.key !== 'ArrowDown' && e.key !== 'Enter') return
              e.preventDefault()
              document.querySelector<HTMLElement>(`.${s.wall} .${s.card}`)?.focus()
            }}
          />
          <div className={s.devices}>
            <Segmented<DeviceFilter> label="Kind of device" value={device} onChange={setDevice} options={DEVICES} />
          </div>
          <div className={s.deviceMenu}>
            <Select<DeviceFilter> label="Kind of device" value={device} onChange={setDevice} options={DEVICES} />
          </div>
          <Button variant="ghost" className={s.keep} onClick={() => open('save-template')}>
            <BookmarkPlus size={14} />
            Save as template
          </Button>
        </>
      }
    >
      {own && (
        <Gallery
          own={own}
          mine={mine}
          query={query}
          device={device}
          paused={!!chosen}
          onPick={pick}
          onAll={showAll}
        />
      )}
      {chosen && (
        <Choice
          {...chosen}
          mine={mine}
          onBack={back}
          onWhole={() => use(takeWhole, chosen.template)}
          onLook={() => use(takeLook, chosen.template)}
        />
      )}
    </Dialog>
  )
}
