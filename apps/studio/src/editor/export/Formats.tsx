import { Check, LayoutDashboard } from 'lucide-react'
import { type CSSProperties, useEffect, useRef } from 'react'
import { Button } from '@/ui'
import s from './export.module.css'
import { KIT, type Output, type Shape } from './plan'
import { paintSmall } from './usePreview'

/** A finished picture on the page, scaled to its box. */
export function Painted({ picture, label }: { picture: OffscreenCanvas; label?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = canvas.current!
    const sizes = new ResizeObserver(() => paintSmall(c, picture, picture))
    sizes.observe(c)
    return () => sizes.disconnect()
  }, [picture])
  return <canvas ref={canvas} role={label && 'img'} aria-label={label} aria-hidden={!label} />
}

interface FormatsProps {
  shapes: Shape[]
  chosen: readonly string[]
  /** What each of the shapes comes out as with the size that is chosen. */
  outputs: Output[]
  glances: ReadonlyMap<string, OffscreenCanvas>
  clear: boolean
  disabled: boolean
  /** Whether the launch kit is chosen, undefined where there is none. */
  kit: boolean | undefined
  onKit(): void
  onToggle(name: string): void
  /** Shows a format large, or the project's own again. */
  onLook(name: string | null): void
}

/** The other formats of a project, each as it will look. Pressing one adds it to the export. */
export function Formats(props: FormatsProps) {
  const { kit, disabled, onKit } = props
  return (
    <div className={s.also}>
      <div>
        <span id="also-as">{kit ? 'Each laid out for its place, at the size it asks for' : 'Also as'}</span>
        {kit !== undefined && (
          <Button variant="ghost" aria-pressed={kit} disabled={disabled} onClick={onKit}>
            <LayoutDashboard size={14} />
            Launch kit, {KIT.length} sizes
          </Button>
        )}
      </div>
      {!kit && <Tiles {...props} />}
    </div>
  )
}

function Tiles({ shapes, chosen, outputs, glances, clear, disabled, onToggle, onLook }: FormatsProps) {
  return (
    <div className={s.formats} role="group" aria-labelledby="also-as" onPointerLeave={() => onLook(null)}>
      {shapes.map(({ name, width, height }, i) => {
        const picture = glances.get(name)
        const on = chosen.includes(name)
        return (
          <button
            key={name}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => {
              onToggle(name)
              onLook(on ? null : name)
            }}
            onPointerEnter={(e) => e.pointerType === 'mouse' && onLook(name)}
            onFocus={(e) => e.currentTarget.matches(':focus-visible') && onLook(name)}
            onBlur={() => onLook(null)}
          >
            <span className={s.glance} style={{ '--ratio': width / height } as CSSProperties} data-transparent={clear || undefined}>
              {picture && <Painted picture={picture} />}
              {on && <Check size={12} aria-hidden="true" />}
            </span>
            <span>{name}</span>
            <small>
              {outputs[i].width} × {outputs[i].height}
            </small>
          </button>
        )
      })}
    </div>
  )
}
