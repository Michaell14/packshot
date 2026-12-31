import { type Canvas, sameShape } from '@packshot/core'

export interface CanvasSize {
  name: string
  /** What the list says instead, where only people who build websites know the name. */
  label?: string
  width: number
  height: number
  /** Taken at exactly this many pixels and at no other size. */
  exact?: true
}

/** Shapes people know by name. */
const SHAPES: CanvasSize[] = [
  { name: 'Widescreen 16:9', width: 1920, height: 1080 },
  { name: 'Desktop 16:10', width: 1920, height: 1200 },
  { name: 'Classic 4:3', width: 1600, height: 1200 },
  { name: 'Square 1:1', width: 1440, height: 1440 },
  { name: 'Portrait 4:5', width: 1440, height: 1800 },
  { name: 'Story 9:16', width: 1080, height: 1920 },
]

/** Places with a size of their own, as each of them asks for it. */
const PLACES: CanvasSize[] = [
  { name: 'App Store, iPhone 6.9″', width: 1320, height: 2868, exact: true },
  { name: 'App Store, iPad 13″', width: 2064, height: 2752, exact: true },
  { name: 'Product Hunt', width: 1270, height: 760 },
  { name: 'Dribbble', width: 2800, height: 2100 },
  { name: 'YouTube thumbnail', width: 1280, height: 720 },
  { name: 'Open Graph', label: 'Link preview', width: 1200, height: 630 },
  { name: 'X post', width: 1600, height: 900 },
  { name: 'X header', width: 1500, height: 500 },
  { name: 'LinkedIn cover', width: 1584, height: 396 },
]

export const SIZES = [...SHAPES, ...PLACES]

/** The list, in the order it is read. */
export const SIZE_GROUPS = [
  { title: 'Shapes', sizes: SHAPES },
  { title: 'Places', sizes: PLACES },
]

/** "9:16", for the shapes people know by name. */
export const ratioName = (aspect: number): string | undefined =>
  SHAPES.find(({ width, height }) => sameShape(width / height, aspect))
    ?.name.split(' ')
    .at(-1) ?? (sameShape(aspect, 3) ? '3:1' : undefined)

/** Whether a canvas is for a place that refuses every other size. */
export const isExact = ({ width, height }: Pick<Canvas, 'width' | 'height'>) =>
  PLACES.some((s) => s.exact && s.width === width && s.height === height)
