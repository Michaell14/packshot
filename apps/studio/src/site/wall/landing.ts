import { across, column, type Nail, row } from './hang'
import type { View } from './views'

/**
 * The link to all pictures is the last thing on the wall and hangs there like a picture, as wide as its line of large
 * letters. `ALL_SIZE` is what that line measures in ems: from the left end of its S to the right end of its 7, and from the
 * top of the capital to the foot of the letters.
 */
export const ALL = 'all'
export const ALL_SIZE = { w: 3.723, h: 0.71 }

/**
 * The wall on the landing page, hung by hand: large next to small, near next to far, warm next to cold. No screen is in
 * more than two pictures of the whole page, and those that have a section of their own do not come back here. Every
 * group fills the wall from edge to edge. Names are template ids. The order of the wide one is the order for keyboards
 * and screen readers.
 */
export const LANDING: Record<View, Nail[]> = {
  wide: [
    across(row('house-of-cards', column(row('neon-canal', 'madder-steps'), 'before-sunrise'))),
    across(row('tide-glide', column('half-in-shadow', 'printed-word'), 'turn-the-dial')),
    across(row('under-the-tree', column('both-sides', 'lights-out'), column('sky-to-seabed', ALL))),
  ],
  mid: [
    across('house-of-cards'),
    across(row('neon-canal', column('before-sunrise', row('madder-steps', 'half-in-shadow')))),
    across('turn-the-dial'),
    across(row('tide-glide', 'both-sides', 'printed-word')),
    across(row('under-the-tree', column('sky-to-seabed', 'lights-out'))),
    across(ALL),
  ],
  slim: [
    across('house-of-cards'),
    across(row('neon-canal', 'madder-steps')),
    across('before-sunrise'),
    across(row('tide-glide', column('printed-word', 'half-in-shadow'))),
    across('turn-the-dial'),
    across(row('both-sides', 'under-the-tree')),
    across('sky-to-seabed'),
    across('lights-out'),
    across(ALL),
  ],
}

/**
 * Films that hang here with another moment than in the gallery, in seconds. This one is a laptop on a desk there. Here
 * its screen from close by is the picture, which is also where the film begins.
 */
export const MOMENTS: Record<string, number> = { 'turn-the-dial': 1.6 }
