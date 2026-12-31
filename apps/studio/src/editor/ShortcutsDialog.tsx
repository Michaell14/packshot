import { useEditor } from '@/store/store'
import { Dialog, Toggle } from '@/ui'
import s from './app.module.css'
import {
  AREA_KEYS,
  GESTURES,
  NUMBERS,
  printKeys,
  setSingleKeys,
  SHORTCUTS,
  TIMELINE_GESTURES,
  TIMELINE_KEYS,
  useSingleKeys,
} from './shortcuts'

const GROUPS = ['Project', 'Tools', 'Picture', 'Selection', 'Timeline'] as const

function Keys({ title, items }: { title: string; items: { keys: string[]; label: string }[] }) {
  return (
    <section>
      <h3>{title}</h3>
      <dl>
        {items.map((x) => (
          <div key={x.label}>
            <dt>{x.label}</dt>
            <dd>
              {x.keys.map((k) => (
                <kbd key={k}>{printKeys(k)}</kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Moves({ title, items }: { title: string; items: readonly (readonly [move: string, effect: string])[] }) {
  return (
    <section>
      <h3>{title}</h3>
      <dl>
        {items.map(([move, effect]) => (
          <div key={move}>
            <dt>{effect}</dt>
            <dd>{move}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function ShortcutsDialog() {
  const single = useSingleKeys((x) => x.on)
  return (
    <Dialog open onClose={() => useEditor.getState().open(null)} title="Shortcuts" width={720}>
      <div className={s.keys}>
        {GROUPS.map((group) => (
          <Keys key={group} title={group} items={SHORTCUTS.filter((x) => x.group === group)} />
        ))}
        <Keys title="In the timeline" items={TIMELINE_KEYS} />
        <Moves title="With the pointer in the timeline" items={TIMELINE_GESTURES} />
        <Moves title="On the picture" items={GESTURES} />
        <Keys title="On a focus area" items={AREA_KEYS} />
        <Moves title="In a number" items={NUMBERS} />
      </div>
      <div className={s.keysNote}>
        <Toggle label="Shortcuts with a single letter or digit" checked={single} onChange={setSingleKeys} />
        <p>Turn this off if they set things off by accident.</p>
      </div>
    </Dialog>
  )
}
