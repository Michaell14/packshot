import type { Rect } from './detail'

/**
 * Where something happens in a recording. Found by comparing small pictures of
 * it, a few for every second: what looks different afterwards is worth a visit
 * of the camera, a pointer that passes is not. Of a page that stays without
 * anything happening on it, what stands out most is.
 */

/** A small picture of a recording. All of them are of one size, with four bytes for a pixel. */
export interface Look {
  time: number
  pixels: Uint8ClampedArray
}

/** With the part that changes, in fractions of the picture. */
export interface Moment extends Rect {
  /** The last second at which nothing has happened yet. */
  from: number
  /** From here on nothing moves any more. */
  to: number
  /** Nothing happens there. It is what stands out on a page that stays for a while. */
  still?: boolean
}

/** Difference in one colour that counts. Compression makes smaller ones. */
const VISIBLE = 18
/** Share of the picture that has to change. A pointer is smaller. */
const LITTLE = 0.002
/** Share of the picture above which a change is another page, which nobody shows by going closer. */
const PAGE = 0.45
/** So is one that is less, but spreads this far: words on white that were scrolled, or a drawer from top to bottom. */
const WHOLE = 0.75
const HIGH = 0.9
/** Looks without a change that end a moment. */
const CALM = 2
/** Seconds after which something that never rests is taken as several moments. */
const LONGEST = 3.5
/** Share of the changes that may be new when things are as they were before. */
const BACK = 0.2
/** Share of the picture in which two looks at the same page may differ. */
const ALIKE = 0.02
/** Share of the changes with which a part has begun to change. */
const BEGUN = 0.08
/** Seconds that have to be left at the end for the camera to show anything. */
const LAST = 1
/** Pixels on a side of the blocks that are put together to parts. */
const BLOCK = 8

/** The pixels that two looks do not share. */
function changes(a: Look, b: Look): { mask: Uint8Array; count: number } {
  const [p, q] = [a.pixels, b.pixels]
  const mask = new Uint8Array(p.length / 4)
  let count = 0
  for (let i = 0; i < p.length; i += 4) {
    if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) <= VISIBLE) continue
    mask[i / 4] = 1
    count++
  }
  return { mask, count }
}

/** How many of some pixels two looks do not share. */
function countIn(mask: Uint8Array, a: Look, b: Look): number {
  const other = changes(a, b).mask
  return mask.reduce((n, on, i) => n + (on & other[i]), 0)
}

interface Part {
  left: number
  top: number
  right: number
  bottom: number
  count: number
}

/** The part of a picture where most of the changes are close together. Bounds in pixels. */
function largestPart(mask: Uint8Array, width: number): Part {
  const height = mask.length / width
  const [across, down] = [Math.ceil(width / BLOCK), Math.ceil(height / BLOCK)]
  const blocks = Array.from({ length: across * down }, () => ({ left: width, top: height, right: 0, bottom: 0, count: 0 }))
  mask.forEach((on, i) => {
    if (!on) return
    const [x, y] = [i % width, Math.floor(i / width)]
    join(blocks[Math.floor(y / BLOCK) * across + Math.floor(x / BLOCK)], { left: x, top: y, right: x + 1, bottom: y + 1, count: 1 })
  })
  let best = blocks[0]
  const seen = new Set<number>()
  blocks.forEach(({ count }, first) => {
    if (!count || seen.has(first)) return
    const part: Part = { left: width, top: height, right: 0, bottom: 0, count: 0 }
    const open = [first]
    seen.add(first)
    while (open.length) {
      const at = open.pop()!
      join(part, blocks[at])
      const [bx, by] = [at % across, Math.floor(at / across)]
      // Words of a line have space between them, and still are one part. What is above it is often something else.
      for (let y = Math.max(0, by - 1); y <= Math.min(down - 1, by + 1); y++)
        for (let x = Math.max(0, bx - 2); x <= Math.min(across - 1, bx + 2); x++) {
          const next = y * across + x
          if (!blocks[next].count || seen.has(next)) continue
          seen.add(next)
          open.push(next)
        }
    }
    if (part.count > best.count) best = part
  })
  return best
}

const isIn = ({ left, top, right, bottom }: Part, x: number, y: number) => x >= left && x < right && y >= top && y < bottom

function join(to: Part, from: Part) {
  to.left = Math.min(to.left, from.left)
  to.top = Math.min(to.top, from.top)
  to.right = Math.max(to.right, from.right)
  to.bottom = Math.max(to.bottom, from.bottom)
  to.count += from.count
}

interface Found extends Moment {
  /** How much it is worth a visit. */
  worth: number
  /** The pixels that change there. */
  mask: Uint8Array
}

/** A page, from when it has come to rest until it goes. */
interface Page {
  from: number
  to: number
  /** The first look at it, also when it comes back. */
  look: Look
  /** What is new on it. */
  part: Rect
}

const ALL: Rect = { x: 0, y: 0, w: 1, h: 1 }

/** The parts of a recording that change and the pages it shows, both in their order. `width` is that of the looks. */
function happenings(looks: readonly Look[], width: number): { parts: Found[]; pages: Page[] } {
  const parts: Found[] = []
  const last = looks.at(-1)!.time
  /** What the last look shows is there until the next one would have been. */
  const over = last + looks[1].time - looks[0].time
  const pages: Page[] = [{ from: looks[0].time, to: over, look: looks[0], part: ALL }]
  const size = looks[0].pixels.length / 4
  const height = size / width
  const differ = (a: number, b: number) => {
    const { mask, count } = changes(looks[a], looks[b])
    // A pointer that moves is two small changes: where it was and where it is.
    return count > LITTLE * size && largestPart(mask, width).count > LITTLE * size
  }
  /** Looks at which nothing moved, up to the one before the moment in hand. */
  const rests: number[] = []
  let calm = 0
  for (let i = 1; i < looks.length; i++) {
    if (!differ(calm, i)) continue
    let end = i
    while (end + CALM < looks.length && differ(end, end + CALM) && looks[end].time - looks[i].time < LONGEST) end++
    // What was there and is gone again, such as a menu, is seen in the middle of it.
    const after = differ(calm, end) ? end : Math.floor((i + end) / 2)
    const { mask, count } = changes(looks[calm], looks[after])
    const part = largestPart(mask, width)
    // Something that goes away leaves what was there before it came, and nobody has to see that again.
    const back = after === end && rests.some((r) => countIn(mask, looks[r], looks[end]) < BACK * count)
    const area = framed(
      {
        x: part.left / width,
        y: part.top / height,
        w: (part.right - part.left) / width,
        h: (part.bottom - part.top) / height,
      },
      CLOSEST,
      CLOSEST,
    )
    rests.push(calm)
    if (count >= PAGE * size || area.w * area.h >= WHOLE || area.h >= HIGH) {
      pages.at(-1)!.to = looks[i - 1].time
      const look = pages.find((p) => changes(p.look, looks[end]).count < ALIKE * size)?.look ?? looks[end]
      pages.push({ from: looks[end].time, to: over, look, part: area })
    } else if (!back && part.count > LITTLE * size && looks[i - 1].time <= last - LAST) {
      // Other things may have moved before this part did.
      const own = mask.map((on, k) => Number(on && isIn(part, k % width, Math.floor(k / width))))
      let first = i
      while (first < after && countIn(own, looks[calm], looks[first]) < BEGUN * part.count) first++
      // The largest change first, as long as it is not everywhere.
      const worth = Math.sqrt(Math.min(part.count / size, 0.2)) * (1.3 - area.w * area.h)
      parts.push({ from: looks[first - 1].time, to: looks[end].time, ...area, worth, mask: own })
    }
    i = calm = end
  }
  return { parts, pages }
}

/** Room around what changes, so that it can be seen what it belongs to. */
const AROUND = 0.04
/** The camera goes no closer than to this share of a side. */
const CLOSEST = 0.3
/** Seconds from one visit to the next, and to that of the next page, which is something new. */
const APART = 2.4
const NEXT = 1.6
/** Seconds for which a page has to stay to be looked at up close. Up to a look more has gone by unseen. */
const STAYS = 1.25
/** Seconds the camera is there after the page, so that both arrive in one move. */
const SETTLES = 0.5
/** What begins above this is cut off by the edge. */
const CUT = 0.01
/** What a page on which nothing happens is worth at most: less than a menu that opens, more than a number that changes. */
const STILL = 0.2

const overlap = (a: Moment, b: Moment) => {
  const side = (x: 'x' | 'y', w: 'w' | 'h') => Math.max(0, Math.min(a[x] + a[w], b[x] + b[w]) - Math.max(a[x], b[x]))
  const both = side('x', 'w') * side('y', 'h')
  return both / (a.w * a.h + b.w * b.h - both)
}

/** What the camera shows of a part: with room around it, large enough and inside the picture. */
function framed({ x, y, w, h }: Rect, widest: number, tallest: number): Rect {
  const side = (at: number, size: number, least: number) => {
    const full = Math.min(1, Math.max(least, size + 2 * AROUND))
    return [Math.min(1 - full, Math.max(0, at + size / 2 - full / 2)), full]
  }
  const [[left, wide], [top, high]] = [side(x, w, widest), side(y, h, tallest)]
  return { x: left, y: top, w: wide, h: high }
}

/** The same for a block, which ends where it ends and needs less around it. `shape` is width over height. */
const closeUp = (block: Rect, shape: number) =>
  // A line of type is as low as it is, so it is its width that tells how close the camera gets.
  framed(block, block.h > CLOSEST ? 0 : CLOSEST * Math.max(1, 1 / shape), 0)

/** A change this wide says little about where to look: the camera would show the screen as it did before. */
const WIDE = 0.8
/** Share of a block that has to change for it to be what happens there. */
const CHANGED = 0.12

/**
 * What stands out in a wide change, such as a list that fills or a page whose numbers count up. Null where it is all one
 * thing. `mask` has the pixels that change, in rows of `width`.
 */
function heart(blocks: readonly Rect[], part: Rect, mask: Uint8Array, width: number): Rect | null {
  const height = mask.length / width
  const changed = ({ x, y, w, h }: Rect) => {
    const [x0, x1, y0, y1] = [x * width, (x + w) * width, y * height, (y + h) * height].map(Math.round)
    let count = 0
    for (let row = y0; row < y1; row++) for (let i = x0; i < x1; i++) count += mask[row * width + i]
    return count / Math.max(1, (x1 - x0) * (y1 - y0))
  }
  const within = (b: Rect) => b.x >= part.x && b.y >= part.y && b.x + b.w <= part.x + part.w && b.y + b.h <= part.y + part.h
  return blocks.find((b) => b.w < WIDE * part.w && within(b) && changed(b) >= CHANGED) ?? null
}

/** The block of a page to show: of what is new on it if there is one, and with its head on. */
function best(blocks: readonly Rect[], { x, y, w, h }: Rect): Rect | undefined {
  // Where a page was scrolled, what lies at the top edge is only the end of something.
  const whole = blocks.filter((b) => b.y > CUT)
  const isNew = (b: Rect) => b.x >= x && b.y >= y && b.x + b.w <= x + w && b.y + b.h <= y + h
  return whole.find(isNew) ?? whole[0] ?? blocks[0]
}

/**
 * The moments of a recording that are worth a visit, in their order. `blocksAt` finds what stands out at a time, the
 * strongest first. It is asked about pages on which nothing happens. The camera goes close to none of those before
 * `since`, which leaves the time until then to a headline.
 */
export async function findMoments(
  looks: readonly Look[],
  width: number,
  blocksAt: (time: number) => Promise<readonly Rect[]>,
  { most = 4, since = 0 } = {},
): Promise<Moment[]> {
  if (looks.length < 2) return []
  const { parts, pages } = happenings(looks, width)
  const over = pages.at(-1)!.to
  const visits = [
    ...parts.map(({ worth, mask, ...part }) => ({ worth, from: part.from, part, page: null, mask })),
    ...pages.flatMap((page) => {
      const from = Math.max(since, page.from + SETTLES)
      const stay = page.to - from + SETTLES
      return stay < STAYS || from > over - LAST ? [] : [{ worth: (STILL * stay) / (stay + 1), from, part: null, page, mask: null }]
    }),
  ]
  const chosen: Moment[] = []
  const visited = ({ look }: Page) =>
    pages.some((p) => p.look === look && chosen.some((c) => c.from >= p.from && c.from <= p.to))
  const shape = (width * width * 4) / looks[0].pixels.length
  for (const { from, part, page, mask } of visits.sort((a, b) => b.worth - a.worth)) {
    if (chosen.length === most) break
    if (chosen.some((c) => Math.abs(c.from - from) < (page ? NEXT : APART))) continue
    if (part) {
      const block = part.w < WIDE ? null : heart(await blocksAt(part.to), part, mask, width)
      chosen.push(block ? { ...part, ...closeUp(block, shape) } : part)
    } else if (!visited(page)) {
      const block = best(await blocksAt((page.from + page.to) / 2), page.part)
      if (block) chosen.push({ from, to: from + SETTLES, ...closeUp(block, shape), still: true })
    }
  }
  return chosen
    .sort((a, b) => a.from - b.from)
    .reduce<Moment[]>((kept, next) => {
      const last = kept.at(-1)
      // The same place again soon after: the camera stays there. On another page it is something else.
      if (last && !next.still && next.from - last.to < APART && overlap(last, next) > 0.6) last.to = next.to
      else kept.push(next)
      return kept
    }, [])
}
