import { type Lighting, RIG_PRESETS, rigFollows, rigKey } from '@packshot/core'
import { useEditor, valueAt } from '@/store/store'
import { Group, More, Section, TilePicker, Under, usePhone } from '@/ui'
import { ColorRow, differs, LevelRow, NumberRow, percent, ToggleRow, useValue } from '../controls'
import { tryValue } from '../viewport/trial'
import { chooseRig, tryRig } from './choose'
import { GoboGlyph } from './GoboGlyph'
import { StudioPlan } from './plan/StudioPlan'
import { presetTiles } from './Thumb'

const GOBOS: { value: Lighting['gobo']['pattern']; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'window', label: 'Window' },
  { value: 'blinds', label: 'Blinds' },
  { value: 'leaves', label: 'Leaves' },
  { value: 'dapple', label: 'Dapple' },
  { value: 'slash', label: 'Slash' },
  { value: 'spot', label: 'Spot' },
]
const GOBO_TILES = GOBOS.map((g) => ({ ...g, thumb: <GoboGlyph pattern={g.value} /> }))
const RIG_TILES = presetTiles('rigs', RIG_PRESETS)

function LightState() {
  const rig = useValue<string>('lighting.rig')
  const brightness = useValue<number>('lighting.brightness')
  const name = RIG_PRESETS.find((r) => r.id === rig)?.name ?? 'Own rig'
  return Math.round(brightness) === 100 ? name : `${name}, ${percent(brightness / 100)}`
}

/** What is folded away here and no longer as the rig had it. */
function useChangedInside(key: ReturnType<typeof rigKey>) {
  return useEditor((x) => {
    const now = (path: string) => valueAt(x, `lighting.${path}`) as number
    const away = (path: string, preset: number | undefined) => differs(now(path), preset)
    return (
      away('key.softness', key?.softness) ||
      away('key.azimuth', key?.azimuth) ||
      away('key.elevation', key?.elevation) ||
      Object.entries(DETAILS).some(([path, preset]) => away(path, preset))
    )
  })
}

/** The same for every rig. */
const DETAILS = { ambient: 1, bounce: 0.75, sheen: 1, elevation: 0, 'shadow.contact': 0.6 }

export function LightSection() {
  const rig = useValue<string>('lighting.rig')
  const gobo = useValue<Lighting['gobo']['pattern']>('lighting.gobo.pattern')
  const { setValue } = useEditor.getState()
  const phone = usePhone()
  const key = rigKey(rig)
  const changed = useChangedInside(key)
  return (
    <Section title="Light" state={<LightState />}>
      <TilePicker label="Rig" value={rig} onChange={chooseRig} onTry={tryRig} options={RIG_TILES} />
      {phone && <StudioPlan />}
      <NumberRow
        path="lighting.rotation"
        label="Turn"
        min={-180}
        max={180}
        hardMin={-3600}
        hardMax={3600}
        step={1}
        reset={0}
        compare
      />
      <NumberRow
        path="lighting.brightness"
        label="Brightness"
        min={0}
        max={200}
        hardMax={400}
        step={1}
        reset={100}
        compare
      />
      <NumberRow
        path="lighting.temperature"
        label="Temperature"
        min={2500}
        max={10500}
        hardMin={1500}
        hardMax={15000}
        step={50}
        reset={6500}
        compare
      />
      <LevelRow
        enabled="lighting.key.enabled"
        path="lighting.key.intensity"
        label="Key light"
        title="In stops, from how the rig was built"
        min={0}
        // Three stops up, whatever the rig starts with.
        max={(key?.intensity ?? 1) * 8}
        hardMax={20}
        step={0.1}
        reset={key?.intensity}
        compare
      />
      <LevelRow
        enabled="lighting.shadow.enabled"
        path="lighting.shadow.opacity"
        label="Shadow"
        min={0}
        max={1}
        reset={0.55}
        compare
      />
      <TilePicker
        label="Pattern in the light"
        value={gobo}
        onChange={(v) => setValue('lighting.gobo.pattern', v)}
        onTry={(v) => tryValue('lighting.gobo.pattern', v)}
        options={GOBO_TILES}
      />
      <Under label="Pattern" on={gobo !== 'none'}>
        <NumberRow path="lighting.gobo.strength" label="Strength" min={0} max={1} reset={1} />
        <NumberRow
          path="lighting.gobo.scale"
          label="Size"
          min={0.2}
          max={4}
          hardMin={0.05}
          hardMax={10}
          curve={2}
          reset={1}
        />
        <NumberRow
          path="lighting.gobo.rotation"
          label="Angle"
          min={-180}
          max={180}
          hardMin={-3600}
          hardMax={3600}
          step={1}
          reset={0}
        />
        <NumberRow path="lighting.gobo.softness" label="Softness" min={0} max={1} reset={0.25} />
        <NumberRow
          path="lighting.gobo.offsetX"
          label="Move across"
          min={-1}
          max={1}
          hardMin={-10}
          hardMax={10}
          reset={0}
        />
        <NumberRow
          path="lighting.gobo.offsetY"
          label="Move up or down"
          min={-1}
          max={1}
          hardMin={-10}
          hardMax={10}
          reset={0}
        />
      </Under>
      <More id="light" changed={changed}>
        <Group label="Key">
          <NumberRow path="lighting.key.softness" label="Key softness" min={0} max={1} reset={key?.softness} compare />
          <NumberRow
            path="lighting.key.azimuth"
            label="Key direction"
            min={-180}
            max={180}
            hardMin={-3600}
            hardMax={3600}
            step={1}
            reset={key?.azimuth}
            compare
          />
          <NumberRow
            path="lighting.key.elevation"
            label="Key height"
            min={0}
            max={90}
            hardMin={-10}
            step={1}
            reset={key?.elevation}
            compare
          />
          <ColorRow path="lighting.key.color" label="Key colour" />
        </Group>
        <Group label="Fill">
          <NumberRow
            path="lighting.ambient"
            label="Fill"
            title="Lifts the shadows"
            min={0}
            max={4}
            reset={DETAILS.ambient}
            compare
          />
          <NumberRow
            path="lighting.bounce"
            label="Room colour"
            title="How much devices take on the colour of the backdrop and the ground"
            min={0}
            max={1}
            reset={DETAILS.bounce}
            compare
          />
        </Group>
        <Group label="Reflections">
          <NumberRow
            path="lighting.sheen"
            label="Glass reflection"
            title="The studio light you see in glass. It shows most on dark screens."
            min={0}
            max={2}
            reset={DETAILS.sheen}
            compare
          />
          <NumberRow
            path="lighting.elevation"
            label="Tilt the rig"
            min={-90}
            max={90}
            step={1}
            reset={DETAILS.elevation}
            compare
          />
          {!rigFollows(rig) && <ToggleRow path="lighting.followCamera" label="Lights follow the camera" />}
        </Group>
        <Group label="Shadow">
          <NumberRow
            path="lighting.shadow.contact"
            label="Contact shadow"
            min={0}
            max={1}
            reset={DETAILS['shadow.contact']}
            compare
          />
          <ColorRow path="lighting.shadow.color" label="Shadow colour" />
        </Group>
      </More>
    </Section>
  )
}
