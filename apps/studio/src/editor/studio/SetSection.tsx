import { SET_PRESETS, SURFACE_PRESETS } from '@packshot/core'
import { useEditor } from '@/store/store'
import { More, Section, TilePicker } from '@/ui'
import { ColorRow, NumberRow, useValue } from '../controls'
import { tryValue } from '../viewport/trial'
import { chooseSet, trySet } from './choose'
import { presetTiles } from './Thumb'

const COLOURS = ['#ffffff', '#e6e6e4', '#d8d2c8', '#c9b8a4', '#a9b4a6', '#93a4b3', '#4b4d52', '#161618']

const SETS = presetTiles('sets', SET_PRESETS)
const SURFACES = presetTiles('surfaces', SURFACE_PRESETS)

function SetState() {
  const id = useValue<string>('set.id')
  return SET_PRESETS.find((p) => p.id === id)?.name ?? 'None'
}

/** What the devices stand on. */
export function SetSection() {
  const id = useValue<string>('set.id')
  const surface = useValue<string>('set.surface')
  const { setValue } = useEditor.getState()
  return (
    <Section title="Set" state={<SetState />}>
      <TilePicker label="Set" value={id} onChange={chooseSet} onTry={trySet} options={SETS} />
      {id !== 'none' && (
        <>
          {id !== 'water' && (
            <TilePicker
              label="Surface"
              value={surface}
              onChange={(v) => setValue('set.surface', v)}
              onTry={(v) => tryValue('set.surface', v)}
              options={SURFACES}
            />
          )}
          <ColorRow path="set.color" label="Colour" swatches={COLOURS} />
          <NumberRow path="set.reflection" label="Reflection" min={0} max={1} reset={0} />
        </>
      )}
      <More id="set">
        <NumberRow
          path="set.gap"
          label="Float above"
          title="Space between the devices and the ground"
          min={0}
          max={2}
          hardMax={50}
          curve={1.6}
          reset={0}
        />
        {id !== 'none' && (
          <>
            <NumberRow path="set.roughness" label="Roughness" min={0} max={1} reset={0.6} />
            <NumberRow
              path="set.scale"
              label="Scale"
              min={0.2}
              max={5}
              hardMin={0.05}
              hardMax={20}
              curve={2}
              reset={1}
            />
            <NumberRow
              path="set.rotation"
              label="Rotation"
              min={-180}
              max={180}
              hardMin={-3600}
              hardMax={3600}
              step={1}
              reset={0}
            />
          </>
        )}
      </More>
    </Section>
  )
}
