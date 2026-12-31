import { MathUtils } from 'three'

const { clamp } = MathUtils

/**
 * Lays a picture out again for another shape of frame: one subject, the
 * devices, and the things written around it. Knows nothing about cameras or
 * fonts. All lengths count in half the short side of the frame, because a
 * device keeps its size in that unit whatever the shape. The origin is the
 * middle of the frame and y points down.
 */

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Half the width and height of a frame. One of them is always 1. */
export interface Half {
  w: number
  h: number
}

/** How an item is set: its size against the original, and where its lines wrap, 0 for not at all. */
export interface Setting {
  scale: number
  w: number
  h: number
  wrap: number
}

export interface Item {
  box: Rect
  /** Edge the item hangs from: -1 left, 0 middle, 1 right. */
  hang: -1 | 0 | 1
  /** Share of the item that lies on the subject. */
  covers: number
  /** Points something out on the subject, so it stays with it instead of joining the text. */
  callout: boolean
  /** Sets the item as large as `grow` allows within a space. */
  fit(maxWidth: number, maxHeight: number, grow: number): Setting
}

export interface Placed extends Setting {
  /** Middle of the box. */
  x: number
  y: number
}

export interface Subject {
  x: number
  y: number
  scale: number
}

export interface Arrangement {
  subject: Subject | null
  /** In the order of the items. */
  items: Placed[]
}

/** Space every item keeps from the edge of the frame. */
const MARGIN = 0.14
const GAP = 0.14
/** Room text may take from a subject it shares the height with. */
const TEXT_SHARE = 0.4
/** The same for what only follows something else to its edge. */
const EDGE = 0.04
/** Changes of shape up to this one leave the picture alone, as long as nothing gets lost. */
const SLIGHT = 0.35

const widthOf = (r: Rect) => r.x1 - r.x0
const heightOf = (r: Rect) => r.y1 - r.y0
const midX = (r: Rect) => (r.x0 + r.x1) / 2
const midY = (r: Rect) => (r.y0 + r.y1) / 2
const around = (x: number, y: number, w: number, h: number): Rect => ({
  x0: x - w / 2,
  y0: y - h / 2,
  x1: x + w / 2,
  y1: y + h / 2,
})
const shared = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
const union = (rects: Rect[]): Rect => ({
  x0: Math.min(...rects.map((r) => r.x0)),
  y0: Math.min(...rects.map((r) => r.y0)),
  x1: Math.max(...rects.map((r) => r.x1)),
  y1: Math.max(...rects.map((r) => r.y1)),
})

/** Moves a span of `length` around `at` into -half..half less a margin. Longer spans are centred. */
const inside = (at: number, length: number, half: number, margin = MARGIN) => {
  const room = half - margin - length / 2
  return room <= 0 ? 0 : clamp(at, -room, room)
}

/** Shares the space left of a span out the way it was: off-centre stays off-centre, by as much as there is room. */
const balanced = (at: number, length: number, half: number, newLength: number, newHalf: number, margin = MARGIN) => {
  const slack = half - length / 2
  const lean = slack > 0.05 ? clamp(at / slack, -1, 1) : 0
  return inside(lean * Math.max(0, newHalf - newLength / 2), newLength, newHalf, margin)
}

/**
 * How large type gets in a frame. Tall ones are read on phones, and have the room. Banners are low, and shown
 * small above a profile.
 */
const loudness = ({ w, h }: Half) => 1 + 0.6 * clamp(h / w - 1, 0, 0.8) + 0.75 * clamp(w / h - 2, 0, 1)

/** How far a rectangle sticks out of the frame at its left, top, right and bottom. Negative inside. */
const beyond = (r: Rect, f: Half) => [-f.w - r.x0, -f.h - r.y0, r.x1 - f.w, r.y1 - f.h]

/* ---------------------------------------------------------------- roles */

/** What an item is to the picture. */
type Role = 'cover' | 'on' | 'corner' | 'free' | 'above' | 'below' | 'left' | 'right'

/** Share of an item that lies on the subject from which on it belongs there. */
export const ON = 0.35

function roleOf(item: Item, subject: Rect | null, frame: Half): Role {
  const { box } = item
  const [w, h] = [widthOf(box), heightOf(box)]
  if (w > 1.8 * frame.w && h > 1.8 * frame.h) return 'cover'
  if (subject && item.covers > ON) return 'on'
  const [left, top, right, bottom] = beyond(box, frame).map((v) => -v)
  const small = w < 0.7 * frame.w && h < 0.24 * frame.h
  if (small && Math.min(left, right) < 0.3 && Math.min(top, bottom) < 0.3) return 'corner'
  if (!subject) return 'free'
  const gaps: [Role, number][] = [
    ['above', subject.y0 - box.y1],
    ['below', box.y0 - subject.y1],
    ['left', subject.x0 - box.x1],
    ['right', box.x0 - subject.x1],
  ]
  const [role, gap] = gaps.reduce((a, b) => (b[1] > a[1] ? b : a))
  return item.callout && gap < 0.2 && /left|right/.test(role) ? 'on' : role
}

/* --------------------------------------------------------------- subject */

/** Where a subject leaves the frame on purpose, as shares of its size: left, top, right, bottom. */
function bleeds(subject: Rect, frame: Half) {
  const [w, h] = [widthOf(subject), heightOf(subject)]
  return beyond(subject, frame).map((v, i) => {
    const share = v / (i % 2 ? h : w)
    return share > 0.04 ? share : 0
  })
}

/** Width and height of the part of a subject that is in the frame. */
function seenOf(subject: Rect, frame: Half) {
  const [left, top, right, bottom] = bleeds(subject, frame)
  return [widthOf(subject) * (1 - left - right), heightOf(subject) * (1 - top - bottom)]
}

/** Whether a subject reaches past two opposite edges. It is a backdrop then, and text goes by the frame. */
export function spansFrame(subject: Rect, frame: Half): boolean {
  const [left, top, right, bottom] = bleeds(subject, frame)
  return !!(left && right) || !!(top && bottom)
}

/** Largest scale at which a subject looks at home: it fills about as much of the new frame as of the old one. */
function comfortable(subject: Rect, from: Half, to: Half): number {
  const [w, h] = seenOf(subject, from)
  const fill = Math.min(1, Math.max(w / from.w, h / from.h) / 2)
  const share = clamp(fill * 1.1, fill, 0.92)
  const contained = share * Math.min((2 * to.w) / w, (2 * to.h) / h)
  return Math.max(contained, Math.min(1, (0.86 * 2 * to.w) / w))
}

/* --------------------------------------------------------------- columns */

interface Column {
  /** Indices into the items, from the top. */
  members: number[]
  set: Setting[]
  /** Space above each member. */
  gaps: number[]
  width: number
  height: number
}

function column(members: number[], items: Item[], maxWidth: number, maxHeight: number, grow: number, frame: Half): Column {
  const order = members.toSorted((a, b) => midY(items[a].box) - midY(items[b].box))
  const boxes = order.map((i) => items[i].box)
  const total = boxes.reduce((sum, b) => sum + heightOf(b), 0)
  const wide = boxes.map((b, i) => (i ? clamp(b.y0 - boxes[i - 1].y1, 0.04, 0.3) : 0))
  const tight = Math.min(1, maxHeight / (total + wide.reduce((a, b) => a + b, 0)))
  const gaps = wide.map((g) => g * tight)
  const spaces = gaps.reduce((a, b) => a + b, 0)
  // Small print stays readable. The largest lines give way first.
  const heights = boxes.map((b) => heightOf(b) * grow)
  let level = Math.max(...heights, 0)
  for (let n = 0; n < 30 && heights.reduce((sum, h) => sum + Math.min(h, level), spaces) > maxHeight; n++) level *= 0.93
  const set = order.map((i, k) => {
    // What nearly spanned the old frame on purpose may span the new one as much.
    const share = widthOf(boxes[k]) / (2 * frame.w)
    const width = share > 0.86 ? maxWidth * Math.min(1.12, share / 0.86) : maxWidth
    return items[i].fit(width, heights[k] > level ? level : maxHeight, grow)
  })
  return {
    members: order,
    set,
    gaps,
    width: Math.max(0, ...set.map((s) => s.w)),
    height: spaces + set.reduce((sum, s) => sum + s.h, 0),
  }
}

/** Puts a column in place. `x` answers where the middle of a member goes. */
function pour(col: Column, top: number, x: (setting: Setting, index: number) => number, out: Placed[]) {
  let y = top
  col.members.forEach((index, k) => {
    const setting = col.set[k]
    y += col.gaps[k]
    out[index] = { ...setting, x: x(setting, index), y: y + setting.h / 2 }
    y += setting.h
  })
}

interface Plan {
  subject: Subject
  items: Placed[]
  /** How well subject and text come out. Larger is better. */
  score: number
}

interface Scene {
  subject: Rect
  items: Item[]
  roles: Role[]
  from: Half
  to: Half
  grow: number
  /** Height at the top of the frame that small print in a corner has for itself. */
  taken: number
}

const withRole = ({ roles }: Scene, ...wanted: Role[]) => roles.flatMap((r, i) => (wanted.includes(r) ? [i] : []))

function rate({ subject, from, to }: Scene, scale: number, columns: Column[]): number {
  const [w, h] = seenOf(subject, from)
  const share = Math.max((w * scale) / (2 * to.w), (h * scale) / (2 * to.h))
  const text = Math.min(1, ...columns.flatMap((c) => c.set.map((s) => s.scale)))
  return 1.25 * Math.log(Math.min(1, share)) + 0.8 * Math.log(text)
}

/** Text over the subject, and below it. */
function stacked(scene: Scene): Plan {
  const { subject, items, from, to, grow, taken } = scene
  const [w, h] = [widthOf(subject), heightOf(subject)]
  // Read first, so on top. Only a second group beside the subject goes below it.
  const [first, second]: Role[] = withRole(scene, 'left').length ? ['left', 'right'] : ['right', 'left']
  const upper = withRole(scene, 'above', first)
  const lower = withRole(scene, 'below', second)
  const roomX = 2 * (to.w - MARGIN)
  const roomY = TEXT_SHARE * 2 * to.h * (upper.length && lower.length ? 0.6 : 1)
  const above = column(upper, items, roomX, roomY, grow, from)
  const below = column(lower, items, roomX, roomY, grow, from)
  const margin = MARGIN + 0.1 * clamp(to.h / to.w - 1, 0, 1)
  const ceiling = Math.max(margin, taken)
  /** Room between a column and the subject. Where they overlapped a little, they still do. */
  const space = (members: number[], role: Role, gap: (b: Rect) => number) => {
    if (!members.length) return 0
    const own = members.flatMap((i) => (scene.roles[i] === role ? [{ gap: gap(items[i].box), i }] : []))
    if (!own.length) return GAP
    const least = own.reduce((a, b) => (b.gap < a.gap ? b : a))
    return clamp(least.gap, -0.4 * heightOf(items[least.i].box), 0.3)
  }
  const over = space(above.members, 'above', (b) => subject.y0 - b.y1)
  const under = space(below.members, 'below', (b) => b.y0 - subject.y1)
  const room = 2 * to.h - ceiling - margin - above.height - below.height - over - under
  const [left, top, right, bottom] = bleeds(subject, from)
  const widest = left || right ? Number.POSITIVE_INFINITY : (0.94 * 2 * to.w) / w
  let scale = Math.min(comfortable(subject, from, to), widest, room / h)
  let y: number
  let start: number
  const rising = bottom && !lower.length
  const hanging = top && !upper.length
  if (rising || hanging) {
    // It leaves the frame at one end. There it still does, unless that would leave most of the frame empty.
    const cut = rising ? bottom : top
    const reach = 2 * to.h - (rising ? ceiling + above.height + over : margin + below.height + under)
    const full = Math.min(widest, reach / (h * (1 - cut)))
    const seen = h * (1 - cut) * full
    if (seen > 0.65 * reach) {
      scale = full
      const middle = to.h - seen + (h * scale) / 2
      y = rising ? middle : -middle
      const spare = (reach - seen) * ((rising ? over : under) < 0 ? 1 : 0.5)
      start = rising ? -to.h + ceiling + spare : 0
      const placed = place(start, -middle + (h * scale) / 2 + under + spare)
      return { subject: { x: across(), y, scale }, items: placed, score: rate(scene, scale, [above, below]) }
    }
  }
  const spare = Math.max(0, room - h * scale)
  const loose = above.members.length && below.members.length ? 0.1 : 0.14
  const [gapOver, gapUnder] = [above, below].map((c) => (c.members.length ? spare * loose : 0))
  start = -to.h + ceiling + (spare - gapOver - gapUnder) / 2
  const head = start + above.height + over + gapOver
  y = head + (h * scale) / 2
  return {
    subject: { x: across(), y, scale },
    items: place(start, head + h * scale + under + gapUnder),
    score: rate(scene, scale, [above, below]),
  }

  function across(): number {
    if (left || right) {
      // With the text out of the way it reaches across, and still leaves the frame where it did.
      const size = w * scale
      const x = Math.max(1.6 * MARGIN - to.w, to.w + 0.04 * size - size) + size / 2
      return right ? x : -x
    }
    const beside = withRole(scene, 'left', 'right').length
    return beside ? 0 : balanced(midX(subject), w, from.w, w * scale, to.w, 0.05)
  }

  function place(upperTop: number, lowerTop: number): Placed[] {
    const placed: Placed[] = []
    const x = (s: Setting, i: number) => {
      const { box, hang } = items[i]
      // Text that stood beside the subject starts at the margin now, or in the middle.
      if (/left|right/.test(scene.roles[i])) return hang * (to.w - MARGIN - s.w / 2)
      const anchor = hang < 0 ? box.x0 : hang > 0 ? box.x1 : midX(box)
      return inside((anchor * to.w) / from.w - (hang * s.w) / 2, s.w, to.w)
    }
    pour(above, upperTop, x, placed)
    pour(below, lowerTop, x, placed)
    return placed
  }
}

/** Text next to the subject. */
function sideBySide(scene: Scene): Plan {
  const { subject, items, from, to, grow } = scene
  const [w, h] = [widthOf(subject), heightOf(subject)]
  const beside = withRole(scene, 'left', 'right').length > 0
  const [left, top, right, bottom] = bleeds(subject, from)
  const written = withRole(scene, 'above', 'below')
  // Text comes first, unless the subject reaches into the frame from there.
  const lefts = beside ? withRole(scene, 'left') : left ? [] : written
  const rights = beside ? withRole(scene, 'right') : left ? written : []
  const others = beside ? written : []
  const flanks = lefts.length && rights.length ? 2 : 1
  // Whatever stood above or below goes with the text it is closest to.
  ;(lefts.length ? lefts : rights).push(...others)
  const inner = 2 * (to.w - MARGIN)
  const gap = 0.2
  const cut = Math.max(top, bottom)
  const tallest = cut ? (2 * to.h - 0.2) / (h * (1 - cut)) : (0.86 * 2 * to.h) / h
  // A square is too narrow for a large subject and large type. Both give a little.
  // In almost the same frame it keeps the share it had.
  const alike = Math.abs(Math.log(to.w / from.w)) < 0.2 && from.w > 1.3
  const had = alike ? Math.min(0.64, seenOf(subject, from)[0] / (2 * from.w)) : 0
  const part = flanks > 1 ? 0.44 : Math.max(had, 0.4 + 0.18 * clamp(to.w - 1, 0, 0.8))
  const widest = (inner * part) / (w * (1 - Math.max(left, right)))
  const wished = beside ? comfortable(subject, from, to) : Math.max(tallest, comfortable(subject, from, to))
  const scale = Math.min(wished, tallest, widest)
  const size = w * scale
  const seen = size * (1 - Math.max(left, right))
  const room = (inner - seen - gap * flanks) / flanks
  const columns = [lefts, rights].map((c) => column(c, items, room, 2 * (to.h - MARGIN), grow, from))
  const used = columns.reduce((sum, c) => sum + (c.members.length ? c.width + gap : 0), seen)
  const spare = Math.max(0, inner - used)
  const lead = right ? 0 : spare * 0.32
  const apart = (spare - 2 * lead) / flanks

  let x = -to.w + MARGIN + (left && !right ? 0 : lead)
  if (columns[0].members.length) x += columns[0].width + gap + apart
  const middle = right ? to.w + right * size - size / 2 : left ? -to.w - left * size + size / 2 : x + size / 2
  const y = cut
    ? Math.sign(bottom - top) * (to.h + cut * h * scale - (h * scale) / 2)
    : beside
      ? balanced(midY(subject), h, from.h, h * scale, to.h, 0.05)
      : 0

  const placed: Placed[] = []
  for (const [i, col] of columns.entries()) {
    if (!col.members.length) continue
    const centre = i
      ? Math.min(to.w - MARGIN - col.width / 2, middle + size / 2 + gap + apart + col.width / 2)
      : Math.max(-to.w + MARGIN + col.width / 2, middle - size / 2 - gap - apart - col.width / 2)
    const home = midY(union(col.members.map((m) => items[m].box)))
    const at = inside(beside ? (home * to.h) / from.h : 0, col.height, to.h)
    pour(col, at - col.height / 2, (s, m) => centre + (items[m].hang * (col.width - s.w)) / 2, placed)
  }
  return { subject: { x: middle, y, scale }, items: placed, score: rate(scene, scale, columns) }
}

/* ------------------------------------------------------------------ rest */

/** Everything at the same spot of the frame and the same size. */
function untouched(subject: Rect | null, items: Item[], roles: Role[], from: Half, to: Half): Arrangement {
  const [kx, ky] = [to.w / from.w, to.h / from.h]
  const at = subject && alone(subject, from, to, 1)
  return {
    subject: at,
    items: items.map(({ box, hang }, i) => {
      const [w, h] = [widthOf(box), heightOf(box)]
      const same = { scale: 1, w, h, wrap: -1 }
      if (roles[i] === 'on' && subject && at) {
        return { ...same, x: at.x + midX(box) - midX(subject), y: at.y + midY(box) - midY(subject) }
      }
      const anchor = midX(box) + (hang * w) / 2
      return { ...same, x: anchor * kx - (hang * w) / 2, y: midY(box) * ky }
    }),
  }
}

/** Whether nothing leaves the frame or runs into something else that did not do so before. */
function holds(
  subject: Rect | null,
  items: Item[],
  from: Half,
  to: Half,
  { subject: at, items: placed }: Arrangement,
  change: number,
) {
  // A hair closer to the edge is no reason to lay everything out again.
  const give = 0.02 + change / 4
  const kept = (before: Rect, after: Rect, margin: number) => {
    const now = beyond(after, to)
    return beyond(before, from).every((v, i) => now[i] <= Math.max(v, -margin) + give)
  }
  const boxes = placed.map((p) => around(p.x, p.y, p.w, p.h))
  const device = subject && at && around(at.x, at.y, widthOf(subject), heightOf(subject))
  if (subject && device && !kept(subject, device, 0.03)) return false
  return items.every(({ box }, i) => {
    if (!kept(box, boxes[i], MARGIN)) return false
    const size = widthOf(box) * heightOf(box)
    if (subject && device) {
      const [was, is] = [shared(box, subject), shared(boxes[i], device)]
      // Text half hidden by a device belongs there as much as text beside it.
      if (is > was + give * size || (was > 0.04 * size && is < was / 2)) return false
    }
    return items.every((o, k) => k <= i || shared(boxes[i], boxes[k]) <= shared(box, o.box) + give * size)
  })
}

/** Moves items that now touch apart, keeps the group where it was and all of it in the frame. */
function settle(members: number[], items: Item[], placed: Placed[], to: Half) {
  const order = members.toSorted((a, b) => midY(items[a].box) - midY(items[b].box))
  let pushed = 0
  order.forEach((i, k) => {
    const p = placed[i]
    p.y += pushed
    for (const j of order.slice(0, k)) {
      const q = placed[j]
      const apart = items[i].box.y0 - items[j].box.y1
      if (apart < -0.02 || Math.abs(p.x - q.x) > (p.w + q.w) / 2) continue
      const missing = q.y + q.h / 2 + clamp(apart, 0.04, 0.3) - (p.y - p.h / 2)
      if (missing <= 0) continue
      p.y += missing
      pushed += missing
    }
  })
  if (!order.length) return
  const boxes = order.map((i) => around(placed[i].x, placed[i].y, placed[i].w, placed[i].h))
  const { y0, y1 } = union(boxes)
  const middle = (y0 + y1) / 2 - pushed / 2
  const shift = inside(middle, y1 - y0, to.h) - (y0 + y1) / 2
  for (const i of order) placed[i].y += shift
}

/** How far apart two edges may be for the eye to see one line. */
export const LINE = 0.02

/**
 * Items that hang from one line keep one, whatever moved each of them: small print stays in its corner by another rule
 * than a headline finds its margin, and a name over the first letter of a headline is there for a reason. The largest
 * of them says where the line is.
 */
export function aligned(items: Item[], placed: Placed[], to: Half): Placed[] {
  const line = ({ x0, x1 }: Rect, hang: number) => (x0 + x1) / 2 + (hang * (x1 - x0)) / 2
  // What is written on the subject goes with that.
  const order = items.flatMap((item, i) => (item.covers > ON ? [] : [i]))
  order.sort((a, b) => placed[b].w * placed[b].h - placed[a].w * placed[a].h)
  const next = [...placed]
  const done = new Set<number>()
  for (const [k, i] of order.entries()) {
    if (done.has(i)) continue
    const { hang, box } = items[i]
    const at = next[i].x + (hang * next[i].w) / 2
    for (const j of order.slice(k + 1)) {
      if (done.has(j) || Math.abs(line(items[j].box, hang) - line(box, hang)) > LINE) continue
      const x = at - (hang * next[j].w) / 2
      if (Math.abs(x) + next[j].w / 2 > to.w - EDGE) continue
      next[j] = { ...next[j], x }
      done.add(j)
    }
  }
  return next
}

/** Room between small print and the words under it, for its height. */
const UNDER = 0.7

/** Height at the top of the frame that words have to leave to small print which they were under, and now run into. */
function takenBy(items: Item[], placed: Placed[], to: Half): number {
  const boxes = placed.map((p) => around(p.x, p.y, p.w, p.h))
  const ends = items.flatMap(({ box, covers }, i) => {
    const isMet = items.some((o, k) => o.box.y0 > box.y1 && o.covers <= ON && shared(boxes[i], boxes[k]) > 0)
    return covers <= ON && isMet ? [boxes[i].y1 + UNDER * heightOf(boxes[i]) + to.h] : []
  })
  return Math.max(0, ...ends)
}

export function arrange(subject: Rect | null, items: Item[], from: Half, to: Half): Arrangement {
  const laid = (taken: number) => {
    const arranged = laidOut(subject, items, from, to, taken)
    return { ...arranged, items: aligned(items, arranged.items, to) }
  }
  const first = laid(0)
  const taken = takenBy(items, first.items, to)
  return taken ? laid(taken) : first
}

function laidOut(subject: Rect | null, items: Item[], from: Half, to: Half, taken: number): Arrangement {
  const focus = subject && spansFrame(subject, from) ? null : subject
  const roles = items.map((item) => roleOf(item, focus, from))
  const easy = untouched(focus, items, roles, from, to)
  const change = Math.abs(Math.log((to.w * from.h) / (to.h * from.w)))
  if (change < SLIGHT && holds(focus, items, from, to, easy, change)) return easy

  const grow = Math.max(1, loudness(to) / loudness(from))
  const placed: Placed[] = []
  let at: Subject | null = null
  if (focus) {
    const scene: Scene = { subject: focus, items, roles, from, to, grow, taken }
    const written = withRole(scene, 'above', 'below', 'left', 'right').length
    const plans = [stacked(scene), ...(written && to.w >= to.h ? [sideBySide(scene)] : [])]
    const best = plans.reduce((a, b) => (b.score > a.score ? b : a))
    at = best.subject
    best.items.forEach((p, i) => {
      placed[i] = p
    })
    if (!written) at = alone(focus, from, to, at.scale)
  }

  const [kx, ky] = [to.w / from.w, to.h / from.h]
  items.forEach((item, i) => {
    const { box, hang } = item
    const [w, h] = [widthOf(box), heightOf(box)]
    const role = roles[i]
    if (role === 'cover') {
      const scale = Math.max(kx, ky)
      placed[i] = { x: midX(box) * kx, y: midY(box) * ky, scale, w: w * scale, h: h * scale, wrap: -1 }
    } else if (role === 'corner') {
      const s = item.fit(1.2 * to.w, 0.5 * to.h, Math.sqrt(grow))
      const [sx, sy] = [Math.sign(midX(box)), Math.sign(midY(box))]
      const [dx, dy] = [from.w - Math.max(box.x1, -box.x0), from.h - Math.max(box.y1, -box.y0)]
      placed[i] = { ...s, x: sx * (to.w - dx - s.w / 2), y: sy * (to.h - dy - s.h / 2) }
    } else if (role === 'on' && at && focus) {
      const share = clamp(w / from.w / 2, 1 - MARGIN / to.w, 0.98)
      const s = item.fit(2 * to.w * share, 2 * (to.h - MARGIN), clamp(at.scale, 0.75, Math.max(grow, 1.2)))
      const x = at.x + (midX(box) - midX(focus)) * at.scale
      const y = at.y + (midY(box) - midY(focus)) * at.scale
      const edge = share > 1 - MARGIN / to.w ? to.w * (1 - share) : MARGIN
      placed[i] = { ...s, x: inside(x, s.w, to.w, edge), y: inside(y, s.h, to.h) }
    } else if (role === 'free') {
      const s = item.fit(2 * (to.w - MARGIN), 2 * (to.h - MARGIN), grow)
      const anchor = midX(box) + (hang * w) / 2
      placed[i] = { ...s, x: inside(anchor * kx - (hang * s.w) / 2, s.w, to.w), y: inside(midY(box) * ky, s.h, to.h) }
    }
  })
  const free = roles.flatMap((r, i) => (r === 'free' ? [i] : []))
  settle(free, items, placed, to)
  return { subject: at, items: placed }
}

/** Share of the frame around a subject from which on where it stands in it is meant. */
const LOOSE = 0.4

/** A subject with nothing around it keeps its spot, and is seen as much as before. */
function alone(subject: Rect, from: Half, to: Half, scale: number): Subject {
  const [w, h] = [widthOf(subject) * scale, heightOf(subject) * scale]
  const [left, top, right, bottom] = bleeds(subject, from)
  const along = (at: number, size: number, before: number, after: number, old: number, half: number) => {
    if (before || after) return (after ? 1 : -1) * (half + Math.max(before, after) * size - size / 2)
    // What fills the frame is hardly off its middle, however close to an edge it comes.
    const meant = clamp((1 - size / scale / 2 / old) / LOOSE, 0, 1)
    return balanced(at * meant, size / scale, old, size, half, 0.04)
  }
  return {
    scale,
    x: along(midX(subject), w, left, right, from.w, to.w),
    y: along(midY(subject), h, top, bottom, from.h, to.h),
  }
}
