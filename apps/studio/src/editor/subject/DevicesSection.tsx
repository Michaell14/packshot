import { type DeviceInfo, type DeviceInstance, canTurn, deviceInfo } from '@packshot/core'
import { ChevronDown, Copy, Ellipsis, Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import type { CSSProperties } from 'react'
import { currentDevice, currentShot, useEditor } from '@/store/store'
import { Button, Field, IconButton, isLight, Menu, More, Section, Segmented, Toggle, Tooltip, rove, useTrial } from '@/ui'
import { ColorRow, NumberRow, SegmentedRow, ToggleRow, useValue } from '../controls'
import { followRow, removeRow } from '../keep-place'
import { tryValue } from '../viewport/trial'
import { DevicePicture } from './DevicePicture'
import { addDevice, changeModel, deleteDevice, duplicateDevice, standOnGround, turnDevice } from './edit'
import { FIRST_DEVICES, addFirst } from './first-device'
import { ModelPicker } from './ModelPicker'
import { deviceName } from './names'
import s from './subject.module.css'

export function DevicesSection() {
  const devices = useEditor((x) => currentShot(x).devices)
  const selected = useEditor(currentDevice)
  const layer = useEditor((x) => !!x.selection.layerId)
  return (
    <Section
      title="Devices"
      state={devices.length > 1 ? `${devices.length} devices` : devices[0] ? deviceInfo(devices[0].model).name : 'None'}
      actions={
        <ModelPicker
          onPick={addDevice}
          trigger={
            <IconButton label="Add device" data-adds="device">
              <Plus size={16} />
            </IconButton>
          }
        />
      }
    >
      {devices.length > 0 ? (
        <ul className={s.list}>
          {devices.map((d) => (
            <DeviceItem key={d.id} device={d} called={deviceName(d, devices)} open={d.id === selected?.id} selected={d.id === selected?.id && !layer} />
          ))}
        </ul>
      ) : (
        <div className={s.actions}>
          {FIRST_DEVICES.map(({ name, model }) => (
            <Button key={name} wide onClick={() => addFirst(model)}>
              {name}
            </Button>
          ))}
        </div>
      )}
      {selected && <DeviceProperties key={selected.id} device={selected} />}
    </Section>
  )
}

interface ItemProps {
  device: DeviceInstance
  /** Its name, and which one it is when there are two of the same. */
  called: string
  open: boolean
  selected: boolean
}

/** `open` for the one whose settings are below. It is `selected` as well while no layer is. */
function DeviceItem({ device, called, open, selected }: ItemProps) {
  const info = deviceInfo(device.model)
  const { select, setValue } = useEditor.getState()
  const row = { 'data-row': 'device', 'data-id': device.id }
  const name = (
    <>
      <span className={s.itemPicture}>
        <DevicePicture info={info} finish={device.finish} />
      </span>
      <span>{info.name}</span>
    </>
  )
  return (
    <li
      className={s.item}
      data-open={open || undefined}
      data-selected={selected || undefined}
      data-hidden={!device.visible || undefined}
    >
      {selected ? (
        // Already chosen, so the next click is about what it is.
        <ModelPicker
          value={device.model}
          finish={device.finish}
          onPick={(model) => changeModel(device.id, model)}
          trigger={
            <button type="button" className={s.itemMain} aria-label={`Change model: ${called}`} {...row}>
              {name}
              <ChevronDown size={12} />
            </button>
          }
        />
      ) : (
        <button
          type="button"
          className={s.itemMain}
          aria-label={called}
          onClick={() => followRow('device', () => device.id, () => select({ deviceId: device.id, layerId: null }))}
          {...row}
        >
          {name}
        </button>
      )}
      <IconButton
        label={`${device.visible ? 'Hide' : 'Show'} ${called}`}
        className={device.visible ? s.onHover : undefined}
        onClick={() => setValue(`devices.${device.id}.visible`, !device.visible)}
      >
        {device.visible ? <Eye size={14} /> : <EyeOff size={14} />}
      </IconButton>
      <Menu
        align="end"
        trigger={
          <IconButton label={`More for ${called}`} className={s.onHover}>
            <Ellipsis size={14} />
          </IconButton>
        }
        items={[
          { label: 'Duplicate', shortcut: 'D', icon: <Copy size={14} />, onSelect: () => duplicateDevice(device) },
          { label: 'Delete', icon: <Trash2 size={14} />, onSelect: () => removeRow('device', device.id, () => deleteDevice(device.id)) },
        ]}
      />
    </li>
  )
}

const CUTOUTS = new Set<DeviceInfo['family']>(['phone', 'foldable', 'tablet', 'laptop'])

function DeviceProperties({ device }: { device: DeviceInstance }) {
  const info = deviceInfo(device.model)
  const path = `devices.${device.id}`
  const pose = info.pose ?? []
  const first = useEditor((x) => currentShot(x).devices[0]?.id === device.id)
  return (
    <>
      {device.look === 'real' && <Finishes info={info} path={`${path}.finish`} />}
      <SegmentedRow
        path={`${path}.look`}
        label="Look"
        tryable
        options={[
          { value: 'real', label: 'Real' },
          { value: 'clay', label: 'Clay' },
          { value: 'glass', label: 'Glass' },
        ]}
      />
      {device.look === 'clay' && <ColorRow path={`${path}.clayColor`} label="Clay" swatches={CLAYS} />}
      {canTurn(device.model) && (
        <Segmented
          label="Orientation"
          value={device.orientation}
          onChange={(way) => turnDevice(device, way)}
          options={[
            { value: 'portrait', label: 'Portrait' },
            { value: 'landscape', label: 'Landscape' },
          ]}
        />
      )}
      {pose.includes('lid') && (
        <NumberRow
          path={`${path}.pose.lid`}
          label="Lid"
          min={0}
          max={info.maxLid ?? 180}
          step={1}
          reset={108}
        />
      )}
      {pose.includes('unfold') && (
        <NumberRow path={`${path}.pose.unfold`} label="Unfold" min={0} max={1} reset={1} />
      )}
      {pose.includes('strap') && (
        <NumberRow path={`${path}.pose.strap`} label="Close strap" min={0} max={1} reset={1} />
      )}
      {pose.includes('tilt') && (
        <NumberRow path={`${path}.pose.tilt`} label="Tilt" min={-20} max={30} step={0.5} reset={0} />
      )}
      <More id="device">
        {!first && (
          <Toggle
            label="Stand on the ground"
            checked={device.grounded}
            onChange={(on) => standOnGround(device.id, on)}
          />
        )}
        <Axes title="Position" path={`${path}.position`} min={-6} max={6} hardMin={-200} hardMax={200} step={0.01} />
        <Axes
          title="Rotation"
          path={`${path}.rotation`}
          min={-180}
          max={180}
          hardMin={-3600}
          hardMax={3600}
          step={1}
        />
        <NumberRow
          path={`${path}.scale`}
          label="Scale"
          min={0.1}
          max={5}
          hardMin={0.01}
          hardMax={20}
          curve={2}
          reset={1}
        />
        {CUTOUTS.has(info.family) && <ToggleRow path={`${path}.cutout`} label="Camera cutout" />}
      </More>
    </>
  )
}

const CLAYS = ['#ffffff', '#e9e7e4', '#d8d2c8', '#c4b7a6', '#b9c2c9', '#8f979c', '#4a4a4c', '#1b1b1d']

function Finishes({ info, path }: { info: DeviceInfo; path: string }) {
  const value = useValue<string>(path)
  const current = info.finishes.find((f) => f.id === value)
  const choose = (id: string) => useEditor.getState().setValue(path, id)
  const trial = useTrial((id: string) => tryValue(path, id))
  const at = Math.max(0, info.finishes.findIndex((f) => f.id === value))
  if (info.finishes.length < 2) return null
  return (
    <Field label={current?.name ?? 'Finish'}>
      <div className={s.finishes} role="radiogroup" aria-label="Finish">
        {info.finishes.map((f, i) => (
          <Tooltip key={f.id} label={f.name}>
            <button
              type="button"
              role="radio"
              aria-checked={f.id === value}
              aria-label={f.name}
              style={{ background: f.swatch, '--on': isLight(f.swatch) ? '#000000b8' : '#ffffff' } as CSSProperties}
              tabIndex={i === at ? 0 : -1}
              {...trial(f.id, f.id === value, () => choose(f.id))}
              onKeyDown={(e) => rove(e, i, info.finishes.length, 1, (n) => choose(info.finishes[n].id))}
            />
          </Tooltip>
        ))}
      </div>
    </Field>
  )
}

type AxesProps = { title: string; path: string } & Pick<
  Parameters<typeof NumberRow>[0],
  'min' | 'max' | 'hardMin' | 'hardMax' | 'step'
>

/** Three numbers side by side, or stacked in video mode where each needs room for its keyframe. */
function Axes({ title, path, ...range }: AxesProps) {
  const video = useEditor((x) => x.mode === 'video')
  return (
    <div className={s.axes} role="group" aria-label={title}>
      <span>{title}</span>
      <div data-stacked={video || undefined}>
        {['X', 'Y', 'Z'].map((axis, i) => (
          <NumberRow key={axis} path={`${path}.${i}`} label={axis} title={`${title} ${axis}`} reset={0} {...range} />
        ))}
      </div>
    </div>
  )
}
