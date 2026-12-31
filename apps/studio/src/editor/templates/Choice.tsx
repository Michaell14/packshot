import { type Template, createProject } from '@packshot/core'
import { ArrowLeft } from 'lucide-react'
import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react'
import { Button, useRove } from '@/ui'
import type { Size } from '../formats'
import type { Taken } from './actions'
import { Developed, posterUrl } from './Print'
import { usePreviews, wantPreviews } from './preview/previews'
import { type Mine, isDressed, lookKey, lookScene, speaks, takenKey, takenScene } from './scenes'
import { StandIn } from './StandIn'
import s from './templates.module.css'

const joined = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0])

/** "Its scene, camera and type, with your picture. Replaces your animation. Changes the size to 1080 × 1350." */
function described(template: Template, { kept, lost, size }: Taken): string {
  const own = kept.some((k) => /headline|words/.test(k))
  const its = speaks(template) ? ['scene', 'camera', own ? 'type' : 'words'] : ['scene', 'camera']
  const theirs = kept.length ? `, with ${joined(kept)}` : ''
  const replaces = lost.length ? ` Replaces ${joined(lost)}.` : ''
  return `Its ${joined(its)}${theirs}.${replaces}${size ? ` Changes the size to ${size.width} × ${size.height}.` : ''}`
}

interface ChoiceProps {
  template: Template
  taken: Taken
  mine: Mine
  onBack(): void
  onWhole(): void
  onLook(): void
}

/** Asks how much of a template to take, when there is work of the person's own. */
export function Choice({ template, taken, mine, onBack, onWhole, onLook }: ChoiceProps) {
  const { from } = mine
  const first = useRef<HTMLButtonElement>(null)
  const rove = useRove()
  const dressed = !!mine.size || isDressed(template, mine)
  useEffect(() => {
    first.current?.focus({ preventScroll: true })
    const scenes = [...(dressed ? [takenScene(template, mine)] : []), lookScene(template, from)]
    wantPreviews(scenes.map((x) => ({ ...x, needed: true })))
  }, [template, from, mine, dressed])
  const whole = usePreviews((x) => x.pictures[takenKey(template, mine)])
  const look = usePreviews((x) => x.pictures[lookKey(template, from)])
  const count = from.shots.length
  return (
    <div className={s.choice} data-editing="" onKeyDown={(e) => e.key === 'Escape' && onBack()}>
      <Button variant="ghost" className={s.back} onClick={onBack}>
        <ArrowLeft size={14} />
        All templates
      </Button>
      <h3>How much of {template.name} do you want?</h3>
      <div className={s.ways} {...rove} role="group" aria-label="How much to take">
        <button ref={first} type="button" className={s.way} onClick={onWhole}>
          <View of={mine.size ?? createProject(template.project).canvas} waiting={dressed && !whole && 'Drawing it with yours'}>
            <StandIn template={template} />
            <Developed src={posterUrl(template)} />
            {whole && <Developed key={whole} src={whole} />}
          </View>
          <b>The whole template</b>
          <span>{described(template, taken)}</span>
        </button>
        <button type="button" className={s.way} onClick={onLook}>
          <View of={from.canvas} waiting={!look && 'Drawing your shot'}>
            {look && <Developed key={look} src={look} />}
          </View>
          <b>Only its look</b>
          <span>
            Its backdrop, light and finish on {count > 1 ? `your ${count} shots` : 'your shot'}. Pictures, words, camera and
            length stay.
          </span>
        </button>
      </div>
    </div>
  )
}

/** A picture as large as there is room for, in the shape it will have. What is below it until it is drawn is dimmed. */
function View({ of, waiting, children }: { of: Size; waiting: string | false; children: ReactNode }) {
  return (
    <span className={s.view}>
      <span style={{ '--ratio': of.width / of.height } as CSSProperties} data-waiting={waiting ? '' : undefined}>
        {children}
      </span>
      {/* The button is called after what it does, not after its picture. */}
      {waiting && <small aria-hidden="true">{waiting}</small>}
    </span>
  )
}
