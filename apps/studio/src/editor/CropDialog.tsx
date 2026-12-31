import { type Asset, type DeviceInstance, type ScreenSettings, screenSize } from '@packshot/core'
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import { resolveAsset } from '@/lib/media'
import { report } from '@/lib/notices'
import { assetById, currentShot, useEditor } from '@/store/store'
import { Button, Dialog, Scrub, Segmented } from '@/ui'
import s from './CropDialog.module.css'
import { type CropRules, type Frame, type Pull, cropOf, fitAspect, moveFrame, resizeFrame } from './intake/crop'
import { useFindings } from './intake/inspect'

type Crop = ScreenSettings['crop']

interface CropDialogProps {
  deviceId: string
  onClose(): void
  /** Frame to begin with instead of the current one. */
  start?: Crop
  /** `screen2` is the cover display of a foldable. */
  screen?: 'screen' | 'screen2'
}

const PULLS: Pull[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
]

/** Crops the media of one device screen. The file itself is never changed. */
export function CropDialog({ deviceId, onClose, start, screen = 'screen' }: CropDialogProps) {
  const device = useEditor((x) => currentShot(x).devices.find((d) => d.id === deviceId))
  const asset = useEditor((x) => assetById(x, (device?.[screen] ?? device?.screen)?.assetId ?? null))
  if (!device || !asset?.width || !asset.height) return null
  return <Cropper key={asset.id} {...{ device, asset, screen, start, onClose }} />
}

interface CropperProps {
  device: DeviceInstance
  asset: Asset
  screen: 'screen' | 'screen2'
  start?: Crop
  onClose(): void
}

function Cropper({ device, asset, screen, start, onClose }: CropperProps) {
  const settings = device[screen] ?? device.screen
  const { width, height } = asset
  const shape = screenSize(device, screen === 'screen2')
  const screenAspect = shape.width / shape.height

  const [frame, setFrame] = useState<Frame>(() => {
    const { x, y, w, h } = start ?? settings.crop
    return { x: x * width, y: y * height, w: w * width, h: h * height }
  })
  const [locked, setLocked] = useState(() => Math.abs(frame.w / frame.h / screenAspect - 1) < 0.01)
  const rules: CropRules = { width, height, aspect: locked ? screenAspect : null }

  const lock = (on: boolean) => {
    setLocked(on)
    if (on) setFrame(fitAspect(frame, screenAspect))
  }
  const reset = () => {
    const all = { x: 0, y: 0, w: width, h: height }
    setFrame(locked ? fitAspect(all, screenAspect) : all)
  }
  const apply = () => {
    const crop: Crop = cropOf(frame, width, height)
    const { shot, setValue } = useEditor.getState()
    const path = `devices.${device.id}.${screen}.crop`
    const sides = Object.keys(crop) as (keyof Crop)[]
    const { tracks } = currentShot(useEditor.getState())
    // An animated crop gets keys at the playhead, like any other field.
    if (sides.some((k) => tracks[`${path}.${k}`]?.length)) for (const k of sides) setValue(`${path}.${k}`, crop[k])
    else
      shot((x) => {
        const target = x.devices.find((d) => d.id === device.id)
        // A cover display mirrors the main screen until something of its own is changed.
        if (target) target[screen] = { ...(target[screen] ?? target.screen), crop }
      })
    onClose()
  }

  // What a look at the picture suggests, once it is known. The button is there from the start, so nothing moves.
  const found = useFindings(asset)?.crop
  const cutAway = ({ x, y, w, h }: Crop) => {
    const next = { x: x * width, y: y * height, w: w * width, h: h * height }
    setFrame(locked ? fitAspect(next, screenAspect) : next)
  }

  const field = (label: string, value: number, max: number, onChange: (v: number) => void) => (
    <Scrub label={label} value={value} min={0} max={max} step={1} onChange={onChange} />
  )

  return (
    <Dialog open onClose={onClose} title="Crop" description={`Choose the part of ${asset.name} to show`} width={880}>
      <div className={s.crop}>
        <Stage asset={asset} at={settings.videoStart} frame={frame} rules={rules} onFrame={setFrame} onApply={apply} />
        <div className={s.fields}>
          <Segmented
            label="Shape"
            value={locked ? 'screen' : 'free'}
            onChange={(v) => lock(v === 'screen')}
            options={[
              { value: 'screen', label: 'Match screen' },
              { value: 'free', label: 'Free' },
            ]}
          />
          {field('Left', frame.x, width, (v) => setFrame(moveFrame(frame, v - frame.x, 0, rules)))}
          {field('Top', frame.y, height, (v) => setFrame(moveFrame(frame, 0, v - frame.y, rules)))}
          {field('Width', frame.w, width, (v) => setFrame(resizeFrame(frame, [1, locked ? 1 : 0], v - frame.w, 0, rules)))}
          {field('Height', frame.h, height, (v) => setFrame(resizeFrame(frame, [locked ? 1 : 0, 1], 0, v - frame.h, rules)))}
        </div>
        <div className={s.actions}>
          <Button variant="ghost" onClick={reset}>
            Reset
          </Button>
          {asset.kind === 'image' && (
            <Button
              variant="ghost"
              disabled={!found}
              title={found ? 'Cuts away the browser window or an empty border' : 'Nothing to cut away in this picture'}
              onClick={() => found && cutAway(found)}
            >
              Automatic
            </Button>
          )}
          <span />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="solid" onClick={apply}>
            Crop
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

interface StageProps {
  asset: Asset
  /** Moment of a video to show. */
  at: number
  frame: Frame
  rules: CropRules
  onFrame(frame: Frame): void
  onApply(): void
}

/** The whole picture with a frame to drag. */
function Stage({ asset, at, frame, rules, onFrame, onApply }: StageProps) {
  const picture = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState('')
  const [dragging, setDragging] = useState(false)
  const { width, height } = rules

  useEffect(() => {
    let own = ''
    let gone = false
    resolveAsset(asset).then(
      (source) => {
        if (gone) return
        if (source instanceof Blob) own = URL.createObjectURL(source)
        setUrl(own || (source as string))
      },
      (error) => report(error, `${asset.name} could not be loaded.`),
    )
    return () => {
      gone = true
      if (own) URL.revokeObjectURL(own)
    }
  }, [asset])

  // Open with the frame in view: a long page is taller than the dialog.
  useEffect(() => {
    box.current!.scrollIntoView({ block: 'nearest' })
  }, [])

  const drag = (pull: Pull | null) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const target = e.currentTarget
    const scale = width / picture.current!.clientWidth
    const from = { x: e.clientX, y: e.clientY }
    target.setPointerCapture(e.pointerId)
    box.current!.focus({ preventScroll: true })
    e.preventDefault()
    setDragging(true)
    const move = (ev: globalThis.PointerEvent) => {
      const dx = (ev.clientX - from.x) * scale
      const dy = (ev.clientY - from.y) * scale
      // Always measured from where the drag began, so nothing drifts at the edges.
      onFrame(pull ? resizeFrame(frame, pull, dx, dy, rules) : moveFrame(frame, dx, dy, rules))
    }
    const up = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('lostpointercapture', up)
      setDragging(false)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('lostpointercapture', up)
  }

  const nudge = (e: KeyboardEvent) => {
    if (e.key === 'Enter') return onApply()
    const dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    const dy = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!dx && !dy) return
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    onFrame(moveFrame(frame, dx * step, dy * step, rules))
  }

  const percent = (v: number, of: number) => `${(v / of) * 100}%`
  const place = {
    left: percent(frame.x, width),
    top: percent(frame.y, height),
    width: percent(frame.w, width),
    height: percent(frame.h, height),
  }
  const aspect = width / height
  const size = { aspectRatio: `${width} / ${height}`, '--aspect': aspect, '--least': aspect < 0.42 ? '340px' : '0px' }
  return (
    <div className={s.stage}>
      <div ref={picture} className={s.picture} style={size as object}>
        {url && asset.kind === 'video' && (
          // Safari on phones shows no moment of it without `preload`.
          <video src={url} muted playsInline preload="metadata" onLoadedMetadata={(e) => (e.currentTarget.currentTime = at)} />
        )}
        {url && asset.kind === 'image' && <img src={url} alt="" draggable={false} />}
        <div className={s.shade}>
          <div style={place} />
        </div>
        <div
          ref={box}
          role="group"
          tabIndex={0}
          aria-label="Crop frame. Arrow keys move it."
          className={s.frame}
          data-dragging={dragging || undefined}
          style={place}
          onPointerDown={drag(null)}
          onKeyDown={nudge}
        >
          {PULLS.map(([x, y]) => (
            <span
              key={`${x},${y}`}
              className={s.handle}
              data-corner={(x && y) || undefined}
              style={{
                left: `${(x + 1) * 50}%`,
                top: `${(y + 1) * 50}%`,
                cursor: x && y ? (x === y ? 'nwse-resize' : 'nesw-resize') : x ? 'ew-resize' : 'ns-resize',
              }}
              onPointerDown={drag([x, y])}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
