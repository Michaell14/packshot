import {
  type Asset,
  type DeviceInstance,
  type ScreenSettings,
  deviceInfo,
  isTurned,
  lengthOn,
  roomForTwo,
  sampleOf,
  screenSize,
  versionFor,
} from '@packshot/core'
import { Camera, Crop, ImagePlus, Images, ScreenShare, Trash2, Upload, Video } from 'lucide-react'
import { type CSSProperties, useEffect, useState } from 'react'
import { Vector4 } from 'three'
import { fills, roofOver, screenFrame } from '@/engine/screens'
import { useThumbnail } from '@/lib/media'
import { useHasSound } from '@/lib/sound'
import { getEngine } from '@/store/engine'
import { assetById, currentDevice, useEditor } from '@/store/store'
import { Button, IconButton, Menu, More, Popover, PopoverScroll, Section, Segmented, Tiles, Tooltip, usePhone } from '@/ui'
import { ColorRow, NumberRow, SelectRow, ToggleRow } from '../controls'
import { canCapture, captureRecording, captureStill } from '../intake/capture'
import { useInvite } from '../intake/invite'
import { chooseMedia, here } from '../intake/place'
import { useIntake } from '../intake/state'
import { removeAll } from '../keep-place'
import { onFrame } from '../viewport/frames'
import { MediaOffers } from './MediaOffers'
import { type ScreenSlotName, showOnScreen } from './edit'
import { samplesFor } from './samples'
import s from './subject.module.css'

/** Phones have no windows to drop files from. */
const TOUCH = matchMedia('(hover: none)').matches

function MediaState() {
  const name = useEditor((x) => assetById(x, currentDevice(x)?.screen.assetId ?? null)?.name)
  return name ?? 'None'
}

/** What the selected device shows. */
export function MediaSection() {
  const device = useEditor(currentDevice)
  const [slot, setSlot] = useState<ScreenSlotName>('screen')
  if (!device)
    return (
      <Section title="Media" state="None">
        <p className={s.quiet}>Add a device to show your screen on.</p>
      </Section>
    )
  const info = deviceInfo(device.model)
  const active = info.screen2 ? slot : 'screen'
  const screen = screenSize(device, active === 'screen2')
  return (
    <Section
      title="Media"
      state={<MediaState />}
      actions={
        <>
          <Samples deviceId={device.id} slot={active} screen={screen} />
          {canCapture() && <Capture />}
        </>
      }
    >
      {info.screen2 && (
        <Segmented<ScreenSlotName>
          label="Screen"
          value={active}
          onChange={setSlot}
          options={[
            { value: 'screen', label: 'Main screen' },
            { value: 'screen2', label: 'Cover screen' },
          ]}
        />
      )}
      <Media key={`${device.id}:${active}`} device={device} slot={active} screen={screen} />
    </Section>
  )
}

const Capture = () => (
  <Menu
    align="end"
    trigger={
      <IconButton label="Capture a window or tab">
        <ScreenShare size={14} />
      </IconButton>
    }
    items={[
      { label: 'Take a picture', icon: <Camera size={14} />, onSelect: () => void captureStill() },
      { label: 'Record a video', icon: <Video size={14} />, onSelect: () => void captureRecording() },
    ]}
  />
)

interface MediaProps {
  device: DeviceInstance
  slot: ScreenSlotName
  screen: { width: number; height: number }
}

function Media({ device, slot, screen }: MediaProps) {
  // A cover display mirrors the main screen until it is given something of its own.
  const mirrors = !device[slot]
  const settings = device[slot] ?? device.screen
  const asset = useEditor((x) => assetById(x, settings.assetId))
  const thumbnail = useThumbnail(asset?.id ?? null)
  const built = useBuilt(device, slot)
  // A phone has the picture right above, and on it the label that asks for the first file. Once is enough.
  const asked = [useInvite((x) => x.open), usePhone()].every(Boolean)
  const path = `devices.${device.id}.${slot}`

  // Several files make several shots, starting with this screen. That is also how a phone hands over more than one.
  const choose = () => chooseMedia(here(device.id, slot), slot === 'screen')
  if (!asset)
    return (
      <>
        <button type="button" className={s.drop} data-adds="media" onClick={() => void choose()}>
          <Upload size={18} />
          <b>{TOUCH ? 'Choose' : 'Drop'} a screenshot or recording</b>
          {!TOUCH && <span>or choose a file, or paste</span>}
        </button>
        <SampleStrip deviceId={device.id} slot={slot} screen={screen} />
      </>
    )

  const { width, height } = asset
  const aspect = screen.width / screen.height
  const cropped = { width: Math.max(1, width * settings.crop.w), height: Math.max(1, height * settings.crop.h) }
  const scrolls = fills(settings) && lengthOn(cropped, screen, settings.fit) > 1.02
  const roof = built ? roofOver(built, isTurned(device), asset, settings) : 0
  const place = framing(asset, screen, settings, roof)
  const beside = settings.fit === 'split' ? framing(asset, screen, settings, roof, true) : undefined
  return (
    <>
      <div className={s.shown}>
        <div
          className={s.preview}
          // Its full size from the start, so nothing moves when the picture arrives.
          style={{ '--aspect': aspect, ...(thumbnail && { background: settings.background }) } as CSSProperties}
        >
          {thumbnail && <img src={thumbnail} alt="" style={place} />}
          {thumbnail && beside && <img src={thumbnail} alt="" style={beside} />}
          {thumbnail && place && roof > 0 && fills(settings) && (
            <span className={s.roof} style={{ height: `${roof * 100}%` }}>
              <img src={thumbnail} alt="" style={firstLine(place, settings.crop.y)} />
            </span>
          )}
        </div>
        <div className={s.about}>
          <div className={s.file}>
            <span title={asset.name}>{asset.name}</span>
            <small>{width > 0 && `${width} × ${height}`}</small>
          </div>
          <div className={s.actions}>
            {!asked && (
              <Button wide data-adds="media" onClick={() => void choose()}>
                <ImagePlus size={14} />
                Replace
              </Button>
            )}
            <Button wide onClick={() => useIntake.setState({ cropping: { deviceId: device.id, screen: slot } })}>
              <Crop size={14} />
              Crop
            </Button>
            {!mirrors && (
              <IconButton
                label="Remove"
                onClick={() => removeAll('media', () => showOnScreen(device.id, slot, null))}
              >
                <Trash2 size={14} />
              </IconButton>
            )}
          </div>
        </div>
      </div>
      {!mirrors && slot === 'screen' && <MediaOffers device={device} asset={asset} />}
      {mirrors ? (
        <p className={s.quiet}>Same as the main screen until you replace or crop it.</p>
      ) : (
        <Settings path={path} asset={asset} scrolls={scrolls} panes={settings.fit === 'split' || roomForTwo(screen)} />
      )}
    </>
  )
}

/** The screen as the engine made it, which knows where its camera is. It may still be on its way. */
function useBuilt(device: DeviceInstance, slot: ScreenSlotName) {
  const n = slot === 'screen2' ? 1 : 0
  const [built, setBuilt] = useState(() => getEngine()?.screen(device.id, n))
  useEffect(() => onFrame(() => setBuilt(getEngine()?.screen(device.id, n))), [device.id, n])
  return built
}

/** The first line of a picture, drawn out as far as anybody looks. That is what goes on beside the camera. */
const firstLine = (place: CSSProperties, from: number): CSSProperties => ({
  ...place,
  top: `${-from * 1e5}%`,
  height: '100000%',
  objectFit: 'fill',
})

/** A thumbnail reaches this many widths down a page. */
const REACH = 4

/**
 * Places a thumbnail the way the engine places the picture, in the second pane of a split screen too. A page keeps showing
 * its top while it scrolls.
 */
function framing(
  { width, height }: Asset,
  screen: MediaProps['screen'],
  settings: ScreenSettings,
  roof: number,
  second = false,
): CSSProperties | undefined {
  if (!width || !height) return undefined
  const frame = screenFrame(screen.width / screen.height, width, height, { ...settings, scroll: 0 }, new Vector4(), roof, second)
  const { x: w, y: h, z: left, w: top } = frame
  if (top + h > (REACH * width) / height + 0.01 && height > REACH * width) return undefined
  const cut = Math.min(1, (REACH * width) / height)
  return {
    position: 'absolute',
    left: `${(-left / w) * 100}%`,
    top: `${(-top / h) * 100}%`,
    width: `${100 / w}%`,
    height: `${(100 * cut) / h}%`,
    maxWidth: 'none',
    ...(settings.fit === 'split' && { clipPath: paneOf(second, left, w) }),
  }
}

/** Cuts a thumbnail down to its half of a split screen, given where the screen begins on it and how much of it that spans. */
const paneOf = (second: boolean, from: number, span: number) => {
  const middle = (from + span / 2) * 100
  return second ? `inset(0 0 0 calc(${middle}% + 0.5px))` : `inset(0 calc(${100 - middle}% + 0.5px) 0 0)`
}

/** How the media sits on the screen and how the screen shines. */
function Settings({ path, asset, scrolls, panes }: { path: string; asset: Asset; scrolls: boolean; panes: boolean }) {
  return (
    <>
      <SelectRow
        path={`${path}.fit`}
        label="Fit"
        options={[
          { value: 'cover', label: 'Fill screen' },
          { value: 'contain', label: 'Show all' },
          { value: 'extend', label: 'Extend the edges' },
          { value: 'inset', label: 'Leave a margin' },
          ...(panes ? [{ value: 'split', label: 'Two panes' }] : []),
          { value: 'width', label: 'Match width' },
          { value: 'fill', label: 'Stretch' },
        ]}
      />
      {scrolls && (
        <NumberRow path={`${path}.scroll`} label="Scroll" min={0} max={1} step={0.001} reset={0} />
      )}
      {asset.kind === 'video' && <VideoRows path={path} asset={asset} />}
      <NumberRow
        path={`${path}.zoom`}
        label="Zoom"
        min={0.5}
        max={4}
        hardMin={0.1}
        hardMax={10}
        curve={1.6}
        reset={1}
      />
      <More id="media">
        <NumberRow path={`${path}.offsetX`} label="Move across" min={-1} max={1} hardMin={-10} hardMax={10} reset={0} />
        <NumberRow
          path={`${path}.offsetY`}
          label="Move up or down"
          min={-1}
          max={1}
          hardMin={-10}
          hardMax={10}
          reset={0}
        />
        <NumberRow
          path={`${path}.brightness`}
          label="Brightness"
          min={0}
          max={2}
          hardMax={4}
          reset={1}
        />
        <NumberRow
          path={`${path}.reflection`}
          label="Reflections"
          title="On this screen only. Glass reflection, under Light, changes all of them."
          min={0}
          max={2}
          reset={1}
        />
        <NumberRow path={`${path}.glow`} label="Glow" min={0} max={2} hardMax={4} reset={0.6} />
        <ColorRow path={`${path}.background`} label="Behind" />
      </More>
    </>
  )
}

function VideoRows({ path, asset }: { path: string; asset: Asset }) {
  const sounds = useHasSound(asset)
  return (
    <>
      <NumberRow
        path={`${path}.videoStart`}
        label="Start at"
        min={0}
        max={Math.max(1, asset.duration)}
        step={0.05}
        reset={0}
      />
      <NumberRow
        path={`${path}.videoSpeed`}
        label="Speed"
        min={0.25}
        max={4}
        hardMin={0.1}
        hardMax={8}
        curve={2}
        reset={1}
      />
      <ToggleRow path={`${path}.videoLoop`} label="Loop" />
      {sounds && <ToggleRow path={`${path}.sound`} label="Sound" />}
    </>
  )
}

/* ---------------------------------------------------------------- samples */

type SampleProps = Omit<MediaProps, 'device'> & { deviceId: string }

/** Made by `thumbs/make.mjs`. The samples themselves are far too heavy to look through. */
const THUMBS = import.meta.glob<string>('./thumbs/*.webp', { eager: true, query: '?url&no-inline', import: 'default' })

function SampleImage({ asset }: { asset: Asset }) {
  const src = THUMBS[`./thumbs/${asset.id}.webp`]
  return src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <span className={s.quiet}>{asset.name[0]}</span>
}

function SampleStrip({ deviceId, slot, screen }: SampleProps) {
  const samples = samplesFor(screen).slice(0, 4)
  if (!samples.length) return null
  return (
    <div className={s.samples}>
      <span>Try a sample</span>
      <div>
        {samples.map((a) => (
          <Tooltip key={a.id} label={a.name}>
            <button type="button" aria-label={a.name} onClick={() => showOnScreen(deviceId, slot, a)}>
              <SampleImage asset={a} />
            </button>
          </Tooltip>
        ))}
      </div>
    </div>
  )
}

/** All samples, a click away even when the screen already shows something. */
function Samples({ deviceId, slot, screen }: SampleProps) {
  const samples = samplesFor(screen)
  const asset = useEditor((x) => x.project.assets.find((a) => a.id === currentDevice(x)?.[slot]?.assetId))
  // Templates know the same files by ids of their own.
  const shown = asset && sampleOf(asset)
  if (!samples.length) return null
  return (
    <Popover
      label="Samples"
      side="right"
      trigger={
        <IconButton label="Try a sample">
          <Images size={14} />
        </IconButton>
      }
    >
      <PopoverScroll width={340}>
        <Tiles
          label="Samples"
          columns={3}
          value={shown ? versionFor(shown, screen).id : ''}
          onChange={(id) => showOnScreen(deviceId, slot, samples.find((a) => a.id === id)!)}
          options={samples.map((a) => ({ value: a.id, label: a.name, thumb: <SampleImage asset={a} /> }))}
        />
      </PopoverScroll>
    </Popover>
  )
}
