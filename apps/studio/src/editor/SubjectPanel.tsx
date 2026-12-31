import type { ComponentType } from 'react'
import { DevicesSection } from './subject/DevicesSection'
import { LayersSection } from './subject/LayersSection'
import { MediaSection } from './subject/MediaSection'

export const SUBJECT_SECTIONS: { title: string; Section: ComponentType }[] = [
  { title: 'Media', Section: MediaSection },
  { title: 'Devices', Section: DevicesSection },
  { title: 'Layers', Section: LayersSection },
]

/** What is in the shot. */
export const SubjectPanel = () => SUBJECT_SECTIONS.map(({ title, Section }) => <Section key={title} />)
