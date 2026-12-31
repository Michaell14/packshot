import { RIG_PRESETS } from '@packshot/core'
import { currentShot, useEditor } from '@/store/store'
import { Section } from '@/ui'
import { useValue } from '../controls'
import { unitOf } from '../units'
import { StudioPlan } from './plan/StudioPlan'

function PlanState() {
  const lens = useValue<number>('camera.lens')
  const rig = useValue<string>('lighting.rig')
  const written = useEditor((x) => unitOf('camera.lens', currentShot(x)))!
  const name = RIG_PRESETS.find((r) => r.id === rig)?.name
  return `${written(lens)}${name ? `, ${name}` : ''}`
}

/** All of the studio in one drawing. What follows it in the panel are its parts. */
export const PlanSection = () => (
  <Section title="From above" state={<PlanState />}>
    <StudioPlan />
  </Section>
)
