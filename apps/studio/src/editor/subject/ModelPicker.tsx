import { DEVICES, type DeviceFamily } from '@packshot/core'
import { type ReactElement, useRef, useState } from 'react'
import { loadBuilder } from '@/engine/devices'
import { Popover, PopoverScroll, TextInput, Tile, TOUCH, useRove } from '@/ui'
import { DevicePicture } from './DevicePicture'
import { deviceNote } from './names'
import s from './subject.module.css'

const FAMILIES: [DeviceFamily, string][] = [
  ['phone', 'Phones'],
  ['foldable', 'Foldables'],
  ['tablet', 'Tablets'],
  ['laptop', 'Laptops'],
  ['watch', 'Watches'],
  ['display', 'Displays'],
  ['flat', 'Plain screens'],
]

interface PickerProps {
  value?: string
  /** Models that come in the finish of the current one are shown in it. */
  finish?: string
  onPick(model: string): void
}

/** Every device, grouped by family, with search. Closes once one is chosen. */
export function ModelPicker({ trigger, value, finish, onPick }: PickerProps & { trigger: ReactElement }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover
      label="Choose a device"
      side="right"
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        // Ready before one is chosen. All of them together are smaller than a photo.
        if (next) for (const [family] of FAMILIES) loadBuilder(family).catch(() => {})
      }}
      trigger={trigger}
    >
      <Models
        value={value}
        finish={finish}
        onPick={(model) => {
          onPick(model)
          setOpen(false)
        }}
      />
    </Popover>
  )
}

function Models({ value, finish, onPick }: PickerProps) {
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const rove = useRove(list)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const groups = FAMILIES.map(([family, title]) => ({
    title,
    devices: DEVICES.filter((d) => {
      const text = `${d.name} ${title} ${deviceNote(d)}`.toLowerCase()
      return d.family === family && words.every((w) => text.includes(w))
    }),
  })).filter((g) => g.devices.length)
  const hits = groups.flatMap((g) => g.devices)
  /** What Enter takes, marked so that nobody has to guess. */
  const first = words.length ? hits[0]?.id : undefined

  const tiles = () => [...(list.current?.querySelectorAll('button') ?? [])]
  return (
    <>
      <TextInput
        ref={search}
        // The keyboard of a phone would cover what there is to choose from.
        autoFocus={!TOUCH.matches}
        type="search"
        placeholder="Search devices"
        aria-label="Search devices"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && hits[0]) onPick(hits[0].id)
          else if (e.key === 'ArrowDown') tiles()[0]?.focus()
          else return
          e.preventDefault()
        }}
      />
      <PopoverScroll width={658} steady>
        <div
          {...rove}
          onKeyDown={(e) => {
            const at = (el: HTMLElement) => el.getBoundingClientRect().top
            if (e.key !== 'ArrowUp' || at(e.target as HTMLElement) > at(tiles()[0])) return rove.onKeyDown(e)
            e.preventDefault()
            search.current?.focus()
          }}
        >
          {groups.map((g) => (
            <section key={g.title} className={s.family} aria-label={g.title}>
              <h3>{g.title}</h3>
              <div className={s.models}>
                {g.devices.map((d) => (
                  <Tile
                    key={d.id}
                    name={d.name}
                    note={deviceNote(d)}
                    thumb={<DevicePicture info={d} finish={finish} />}
                    aria-pressed={d.id === value}
                    data-first={d.id === first || undefined}
                    onClick={() => onPick(d.id)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
        {!hits.length && <p className={s.quiet}>No device by that name.</p>}
        <p className={s.makers}>
          Product names say which hardware a model represents and belong to their owners. Packshot is not affiliated with
          or endorsed by any of them.
        </p>
      </PopoverScroll>
      <div className="sr-only" role="status">
        {words.length > 0 && (hits.length ? `${hits.length} found. Enter takes ${hits[0].name}.` : 'None found.')}
      </div>
    </>
  )
}
