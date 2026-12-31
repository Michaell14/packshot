import { SIZES } from '../../editor/studio/sizes'

/** Places people post pictures in, from the widest to the tallest, under the names and at the sizes the editor offers. */
const NAMED: [id: string, name: string, inEditor: string][] = [
  ['open-graph', 'Link preview', 'Open Graph'],
  ['widescreen', 'Widescreen', 'Widescreen 16:9'],
  ['dribbble', 'Dribbble', 'Dribbble'],
  ['square', 'Square', 'Square 1:1'],
  ['portrait', 'Portrait', 'Portrait 4:5'],
  ['story', 'Story', 'Story 9:16'],
  ['app-store', 'App Store', 'App Store, iPhone 6.9″'],
]

export interface Format {
  id: string
  name: string
  width: number
  height: number
}

export const FORMATS: Format[] = NAMED.map(([id, name, inEditor]) => {
  const size = SIZES.find((s) => s.name === inEditor)
  if (!size) throw new Error(`The editor has no size called "${inEditor}"`)
  return { id, name, width: size.width, height: size.height }
})
