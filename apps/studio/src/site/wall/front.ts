import { across, column, type Nail, row } from './hang'
import type { View } from './views'

/** The heading of the page and what to do here. It hangs between the first pictures, so that they come first. */
export const WORDS = 'words'
/** Width by height. The words need more room the narrower they are. */
export const WORDS_RATIO: Record<View, number> = { wide: 1.7, mid: 1.12, slim: 1.38 }

/**
 * The first collection of the gallery, hung by hand because it fills the first screen: five pictures in five colours at
 * once, and none of them large on the landing page, where most people come from. Names are template ids.
 */
export const FRONT: Record<View, Nail[]> = {
  wide: [
    across(row(column(WORDS, 'house-of-cards'), column('field-kit', row('two-lenses', 'blue-link-card')))),
    across(row(column('sky-to-seabed', row('half-in-shadow', 'one-afternoon')), column('printed-word', 'crown'))),
    across(row(column('first-snow', 'turn-the-dial'), 'sundial')),
  ],
  mid: [
    across('field-kit'),
    across(row(WORDS, 'house-of-cards')),
    across(row('two-lenses', 'blue-link-card')),
    across(row(column('printed-word', 'crown'), column('one-afternoon', 'half-in-shadow'))),
    across('sky-to-seabed'),
    across(row('sundial', 'first-snow')),
    across('turn-the-dial'),
  ],
  slim: [
    across('field-kit'),
    across(WORDS),
    across(row('house-of-cards', 'two-lenses')),
    across('blue-link-card'),
    across(row('printed-word', 'half-in-shadow')),
    across('one-afternoon'),
    across('sky-to-seabed'),
    across(row('sundial', column('first-snow', 'crown'))),
    across('turn-the-dial'),
  ],
}
