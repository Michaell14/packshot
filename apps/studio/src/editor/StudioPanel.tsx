import type { ComponentType } from 'react'
import { BackdropSection } from './studio/BackdropSection'
import { CameraSection } from './studio/CameraSection'
import { EffectsSection } from './studio/EffectsSection'
import { FocusSection } from './studio/FocusSection'
import { LightSection } from './studio/LightSection'
import { PlanSection } from './studio/PlanSection'
import { SetSection } from './studio/SetSection'
import { SharedLook } from './studio/SharedLook'

export const STUDIO_SECTIONS: { title: string; Section: ComponentType }[] = [
  { title: 'Camera', Section: CameraSection },
  { title: 'Focus', Section: FocusSection },
  { title: 'Backdrop', Section: BackdropSection },
  { title: 'Light', Section: LightSection },
  { title: 'Set', Section: SetSection },
  { title: 'Effects', Section: EffectsSection },
]

/** How the shot is taken. */
export const StudioPanel = () => (
  <>
    <PlanSection />
    {STUDIO_SECTIONS.map(({ title, Section }) => (
      <Section key={title} />
    ))}
    <SharedLook />
  </>
)
