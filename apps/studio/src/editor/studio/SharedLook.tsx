import type { LookPart } from '@packshot/core'
import { type ReactElement, useState } from 'react'
import { useEditor } from '@/store/store'
import { Button, Popover, Toggle } from '@/ui'
import { shareLook, toggleLookPart, useLookParts } from './look'
import s from './studio.module.css'

const PARTS: { part: LookPart; label: string }[] = [
  { part: 'backdrop', label: 'Backdrop' },
  { part: 'light', label: 'Light' },
  { part: 'set', label: 'Set' },
  { part: 'effects', label: 'Effects' },
  { part: 'finish', label: 'Device finish' },
  { part: 'camera', label: 'Camera and focus' },
]

/** Opens from `trigger` and gives the look of this shot to the others, in the parts people tick. */
export function LookPopover({ trigger, side }: { trigger: ReactElement; side: 'top' | 'left' | 'bottom' }) {
  const [open, setOpen] = useState(false)
  const others = useEditor((x) => x.project.shots.length - 1)
  const parts = useLookParts((x) => x.parts)
  return (
    <Popover open={open} onOpenChange={setOpen} trigger={trigger} side={side} label="Use this look in all shots">
      <div className={s.sharedLook}>
        <p>Pictures, words and lengths stay as they are in each shot.</p>
        {PARTS.map(({ part, label }) => (
          <Toggle key={part} label={label} checked={parts.includes(part)} onChange={(on) => toggleLookPart(part, on)} />
        ))}
        <Button
          variant="solid"
          wide
          disabled={!parts.length}
          onClick={() => {
            setOpen(false)
            shareLook()
          }}
        >
          {others === 1 ? 'Use in the other shot' : `Use in ${others} other shots`}
        </Button>
      </div>
    </Popover>
  )
}

/** The same in the studio panel, where a look is made. Alone, a shot has nobody to share it with. */
export function SharedLook() {
  const several = useEditor((x) => x.project.shots.length > 1)
  if (!several) return null
  return (
    <div className={s.shareLook}>
      <LookPopover side="left" trigger={<Button wide>Use this look in all shots</Button>} />
    </div>
  )
}
