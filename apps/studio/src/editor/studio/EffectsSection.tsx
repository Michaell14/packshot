import { type Effects, FINISH } from '@packshot/core'
import { useEditor, valueAt } from '@/store/store'
import { More, Section, Under } from '@/ui'
import { LevelRow, NumberRow, SegmentedRow, useValue } from '../controls'

const TONES: { value: Effects['tone']; label: string; title: string }[] = [
  { value: 'photo', label: 'Photo', title: 'Studio photograph, exact screenshot colours' },
  { value: 'natural', label: 'Natural', title: 'Leaves every colour alone' },
  { value: 'filmic', label: 'Filmic', title: 'Soft shoulders, gentle contrast' },
  { value: 'punchy', label: 'Punchy', title: 'Deep blacks, strong colour' },
  { value: 'linear', label: 'Linear', title: 'No tone curve' },
]

/** In the order of the panel. */
const SWITCHED = { bloom: 'bloom', grain: 'grain', vignette: 'vignette', halation: 'halation', chromatic: 'fringe' }

function EffectsState() {
  return useEditor((x) => {
    const tone = TONES.find((t) => t.value === valueAt(x, 'effects.tone'))
    const on = Object.entries(SWITCHED).filter(([id]) => valueAt(x, `effects.${id}.enabled`))
    return [tone?.label, ...on.map(([, name]) => name)].join(', ')
  })
}

/** Everything that happens to the picture after the lens. */
export function EffectsSection() {
  const video = useEditor((x) => x.mode === 'video')
  const bloom = useValue<boolean>('effects.bloom.enabled')
  const grain = useValue<boolean>('effects.grain.enabled')
  const vignette = useValue<boolean>('effects.vignette.enabled')
  const tone = { min: -1, max: 1, reset: 0 }
  return (
    <Section title="Effects" state={<EffectsState />}>
      <SegmentedRow path="effects.tone" label="Tone" options={TONES} tryable />
      <NumberRow
        path="effects.exposure"
        label="Exposure"
        min={-2}
        max={2}
        hardMin={-5}
        hardMax={5}
        reset={0}
      />
      <NumberRow path="effects.contrast" label="Contrast" {...tone} />
      <NumberRow path="effects.saturation" label="Saturation" {...tone} />
      <LevelRow
        enabled="effects.bloom.enabled"
        path="effects.bloom.strength"
        label="Bloom"
        min={0}
        max={1}
        hardMax={3}
        reset={FINISH.bloom.strength}
      />
      <Under label="Bloom" on={bloom}>
        <NumberRow path="effects.bloom.threshold" label="Starts at" min={0} max={4} reset={FINISH.bloom.threshold} />
        <NumberRow path="effects.bloom.radius" label="Spread" min={0} max={1} reset={0.85} />
      </Under>
      <LevelRow
        enabled="effects.grain.enabled"
        path="effects.grain.amount"
        label="Grain"
        min={0}
        max={1}
        reset={FINISH.grain.amount}
      />
      <Under label="Grain" on={grain}>
        <NumberRow path="effects.grain.size" label="Size" min={0.5} max={4} step={0.05} reset={1} />
      </Under>
      <LevelRow
        enabled="effects.vignette.enabled"
        path="effects.vignette.amount"
        label="Vignette"
        min={0}
        max={1}
        reset={FINISH.vignette.amount}
      />
      <Under label="Vignette" on={vignette}>
        <NumberRow
          path="effects.vignette.softness"
          label="Softness"
          min={0}
          max={1}
          reset={FINISH.vignette.softness}
        />
      </Under>
      {video && (
        <NumberRow
          path="effects.shutter"
          label="Shutter"
          title="Motion blur in exported video. 180° looks like film."
          min={0}
          max={360}
          step={5}
          reset={180}
        />
      )}
      <More id="effects">
        <LevelRow
          enabled="effects.halation.enabled"
          path="effects.halation.amount"
          label="Halation"
          title="Red glow around bright edges, as on film"
          min={0}
          max={1}
          reset={0.25}
        />
        <LevelRow
          enabled="effects.chromatic.enabled"
          path="effects.chromatic.amount"
          label="Colour fringe"
          title="Chromatic aberration towards the corners"
          min={0}
          max={1}
          reset={0.15}
        />
        <NumberRow path="effects.temperature" label="Warmth" {...tone} />
        <NumberRow path="effects.tint" label="Tint" title="Green to magenta" {...tone} />
      </More>
    </Section>
  )
}
