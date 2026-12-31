import type { ProjectInput } from '../schema'

export type TemplateCategory = 'phone' | 'tablet' | 'laptop' | 'display' | 'watch' | 'flat' | 'multi'

export interface Template {
  id: string
  name: string
  /** One plain sentence: what it looks like and what it is good for. */
  description: string
  collection?: string
  category: TemplateCategory
  /** `video` templates carry animation and open in video mode. */
  kind: 'image' | 'video'
  /** Moment that represents the template in the gallery, in project time. */
  poster?: number
  tags: string[]
  /** A full project. Screens point at bundled samples until people add their own media. */
  project: ProjectInput
}

export interface TemplateCollection {
  id: string
  name: string
  description: string
}

/** Up close the hardware is the subject: an edge, a crown, a row of keys. Elsewhere it makes way for what a picture was made for. */
export const exchanges = ({ tags }: Template) => !tags.includes('macro')
