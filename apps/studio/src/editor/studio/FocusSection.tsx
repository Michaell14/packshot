import type { Focus } from '@packshot/core'
import { Aperture } from 'lucide-react'
import { getEngine } from '@/store/engine'
import { currentShot, useEditor } from '@/store/store'
import { IconButton, More, Section, Segmented } from '@/ui'
import { NumberRow, SegmentedRow, useValue } from '../controls'
import { unitOf } from '../units'

const MODES: { value: Focus['mode']; label: string }[] = [
  { value: 'lens', label: 'Lens' },
  { value: 'radial', label: 'Radial' },
  { value: 'directional', label: 'Motion' },
  { value: 'tilt', label: 'Tilt' },
]

/** Measured from the middle of the device. */
const POINT = ['Point across', 'Point up or down', 'Point in depth']

function FocusState() {
  const mode = useValue<Focus['mode']>('focus.mode')
  const strength = useValue<number>('focus.strength')
  const written = useEditor((x) => unitOf('focus.strength', currentShot(x)))!
  return `${MODES.find((m) => m.value === mode)!.label}, ${written(strength)}`
}

/** Depth of field, and the two looks that imitate it on a flat picture. */
export function FocusSection() {
  const enabled = useValue<boolean>('focus.enabled')
  const mode = useValue<Focus['mode']>('focus.mode')
  const target = useValue<Focus['target']>('focus.target')
  const picking = useEditor((x) => x.tool === 'focus')
  const { setValue, setTool, shot } = useEditor.getState()
  const centred = mode === 'radial' || mode === 'tilt'

  const setTarget = (next: Focus['target']) => {
    // Manual starts from wherever the lens is now, so nothing jumps.
    const distance = getEngine()?.framing()?.focusDistance
    shot((s) => {
      if (next === 'distance' && distance) s.focus.distance = Number(distance.toFixed(4))
      s.focus.target = next
      if (next === 'point') s.focus.deviceId ??= s.devices[0]?.id ?? null
    })
    if (next === 'point') setTool('focus')
  }
  return (
    <Section
      title="Focus"
      state={<FocusState />}
      enabled={enabled}
      onEnabled={(on) => setValue('focus.enabled', on)}
    >
      <SegmentedRow
        path="focus.mode"
        label="Blur type"
        options={MODES}
      />
      <NumberRow path="focus.strength" label="Blur" min={0} max={20} hardMax={40} step={0.1} curve={1.5} reset={7.5} />
      {centred ? (
        <NumberRow path="focus.size" label="Clear area" min={0} max={1} reset={0.25} />
      ) : (
        <div style={{ display: 'flex', gap: 5 }}>
          <div style={{ flex: 1 }}>
            <Segmented
              label="Focus on"
              value={target}
              onChange={setTarget}
              options={[
                { value: 'auto', label: 'Auto', title: 'Stay on the screen in the middle, or on the lenses from behind' },
                { value: 'point', label: 'Point', title: 'Stay on a spot you choose' },
                { value: 'distance', label: 'Manual', title: 'Set the distance yourself' },
              ]}
            />
          </div>
          <IconButton
            label="Set focus in the picture"
            shortcut="2"
            pressed={picking}
            onClick={() => setTool(picking ? 'orbit' : 'focus')}
          >
            <Aperture size={16} />
          </IconButton>
        </div>
      )}
      {!centred && target === 'distance' && (
        <NumberRow
          path="focus.distance"
          label="Distance"
          min={0.1}
          max={12}
          hardMin={0.01}
          hardMax={100}
          curve={2}
          step={0.005}
          reset={2.3}
        />
      )}
      {(mode === 'directional' || mode === 'tilt') && (
        <NumberRow
          path="focus.angle"
          label="Angle"
          min={-180}
          max={180}
          hardMin={-3600}
          hardMax={3600}
          step={1}
          reset={0}
        />
      )}
      {(mode === 'lens' || centred) && (
        <More id={`focus-${centred ? 'centre' : 'lens'}`}>
          {centred ? (
            <>
              <NumberRow
                path="focus.centerX"
                label="Centre across"
                min={0}
                max={1}
                hardMin={-1}
                hardMax={2}
                reset={0.5}
              />
              <NumberRow
                path="focus.centerY"
                label="Centre down"
                min={0}
                max={1}
                hardMin={-1}
                hardMax={2}
                reset={0.5}
              />
            </>
          ) : (
            <>
              {target === 'point' &&
                POINT.map((label, i) => (
                  <NumberRow
                    key={label}
                    path={`focus.point.${i}`}
                    label={label}
                    min={-2}
                    max={2}
                    hardMin={-50}
                    hardMax={50}
                    reset={0}
                  />
                ))}
              <NumberRow
                path="focus.range"
                label="Sharp depth"
                title="How deep the sharp zone reaches"
                min={0}
                max={2}
                hardMax={20}
                curve={1.6}
                reset={0}
              />
              <NumberRow
                path="focus.blades"
                label="Aperture blades"
                min={0}
                max={12}
                step={1}
                reset={0}
              />
            </>
          )}
        </More>
      )}
    </Section>
  )
}
