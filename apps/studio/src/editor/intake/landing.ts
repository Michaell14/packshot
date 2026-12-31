import {
  type Asset,
  type DeviceInstance,
  type Project,
  type ScreenSettings,
  type Shot,
  type Size,
  cloneShot,
  closestFinish,
  createDevice,
  exchangeDevice,
  fitLength,
  freeName,
  goTogether,
  isCounted,
  isTurned,
  projectName,
  readable,
  renumbered,
  seated,
  setPath,
  sharpened,
  showMedia,
  standTogether,
  standsAt,
  suitFor,
  titleOf,
  windowFor,
} from '@packshot/core'
import type { Findings } from './inspect'

/** Where media goes and what changes with it, so that a file makes a good picture by itself. Pure. */

export interface Item {
  asset: Asset
  /** What a look at the picture told. Recordings have none. */
  findings?: Findings
}

/** What the person may want to know, or take back. */
export interface Landing {
  project: Project
  /** Shots that show the new media, in the order it was given. */
  shots: string[]
  /** Those of them that were not there before. */
  added: string[]
  /** Devices that were exchanged or turned to suit what they show. */
  changed: { deviceId: string; from: DeviceInstance; to: DeviceInstance }[]
  /** Devices nobody chose, as they are now. What lands on them next may exchange them again. */
  follow: DeviceInstance[]
  cropped: Findings['kind'][]
}

const FULL = { x: 0, y: 0, w: 1, h: 1 }
const same = (a: Pick<Asset, 'width' | 'height'> | undefined, b: Asset) => a?.width === b.width && a.height === b.height

/** Size of the part of a picture that is shown. */
export function shownSize({ width, height, density }: Size, crop: ScreenSettings['crop'] = FULL): Size {
  return { width: Math.round(width * crop.w), height: Math.round(height * crop.h), density }
}

/** Fills the screen or shows the whole picture on ground of its own colour, whichever loses nothing. */
function framed(device: DeviceInstance, { asset, findings }: Item): Partial<ScreenSettings> {
  const crop = findings?.crop ?? FULL
  if (findings?.kind === 'logo')
    return { crop, fit: 'contain', zoom: 0.6, background: findings.light ? '#0b0b0c' : '#ffffff', reflection: 0.6 }
  // What was cut away took the colours of the edge with it.
  const seen = findings && [findings.edge]
  const sides = findings?.crop ? seen : (asset.sides ?? seen)
  return seated({ ...asset, size: asset, crop, sides, device })
}

interface Rules {
  aspect: number
  /** Whether a device may be exchanged for one that suits the media. */
  free(device: DeviceInstance): boolean
  /** Whether a device shows a picture of the person's own. One file may take its place, several never do. */
  taken?(device: DeviceInstance): boolean
  /** Leaves the shot alone and makes new ones in its look, right after it or at the end. */
  fresh?: 'next' | 'last'
}

/** Puts one picture or recording on a device. A shot that nobody named is called after it. */
function show(shot: Shot, id: string, item: Item, assets: Asset[], { aspect, free, taken }: Rules): Shot {
  const { asset, findings } = item
  const now = shot.devices.find((d) => d.id === id)!
  const before = assets.find((a) => a.id === now.screen.assetId)
  const suit = free(now) && findings?.kind !== 'logo' && suitFor(shownSize(asset, findings?.crop), now)
  const swapped = suit ? sharpened(exchangeDevice(shot, id, suit, aspect), now.model, suit.model) : shot
  const fitted = fitLength(showMedia(swapped, id, 'screen', asset, before), asset, before)
  // Nobody reads a sample. Their own words are what people check first.
  const shown = taken?.(now) === false ? readable(fitted, id, aspect) : fitted
  // A new version of the same picture keeps the framing somebody gave it.
  if (same(before, asset)) return shown
  const device = shown.devices.find((d) => d.id === id)!
  // Bars around the last picture say nothing about this one. Any other fit was somebody's choice.
  const { fit } = now.screen
  const frame = framed(device, item)
  const next = { ...device.screen, ...frame, ...(frame.fit === 'cover' && (fit === 'width' || fit === 'fill') && { fit }) }
  const framedShot = setPath(shown, `devices.${id}.screen`, next)
  // A window that nobody painted for the page before is as light or dark as this one.
  const untouched = !before || !!before.src || windowFor(device.model, before) === device.finish
  const finish = untouched && windowFor(device.model, asset)
  return finish ? setPath(framedShot, `devices.${id}.finish`, finish) : framedShot
}

/** Deals media out to devices: each gets the first that suits it, and what suits none goes round in order. */
function deal(devices: DeviceInstance[], items: Item[]): Map<string, Item> {
  const left = [...items]
  const out = new Map<string, Item>()
  for (const d of devices) {
    const at = left.findIndex(({ asset, findings }) => !suitFor(shownSize(asset, findings?.crop), d))
    if (at >= 0) out.set(d.id, left.splice(at, 1)[0])
  }
  for (const d of devices) if (!out.has(d.id) && left.length) out.set(d.id, left.shift()!)
  return out
}

const withAssets = (project: Project, items: Item[]): Asset[] => {
  const known = [...project.assets]
  for (const { asset } of items) if (!known.some((a) => a.id === asset.id)) known.push(asset)
  return known
}

/** A shot called after the file it shows, unless somebody gave it a name. `was` is the file it showed. */
function called(shot: Shot, { name }: Asset, others: readonly Shot[], was?: Asset): Shot {
  const own = !isCounted(shot.name) && !(was && titleOf(was.name) && shot.name.startsWith(titleOf(was.name)))
  const title = titleOf(name)
  return own || !title ? shot : { ...shot, name: freeName(title, others) }
}

/**
 * Puts media on the devices of a shot, `lead` before the others. What is left
 * over goes to copies of the shot, right after it. A copy starts from the shot
 * as it was, so every picture gets the device and pose that suit it best. One
 * file may replace a picture. Several leave those of the person's alone.
 */
export function land(project: Project, shotId: string, items: Item[], rules: Rules, lead?: string): Landing {
  const index = project.shots.findIndex((s) => s.id === shotId)
  const landing: Landing = { project, shots: [], added: [], changed: [], follow: [], cropped: [] }
  if (index < 0 || !items.length) return landing
  const known = withAssets(project, items)

  const original = project.shots[index].devices.length
    ? project.shots[index]
    : { ...project.shots[index], devices: [createDevice({})] }
  const several = items.length > 1
  const open = original.devices.filter((d) => !several || !rules.taken?.(d))
  const aside = !!rules.fresh || !open.length
  const others = project.shots.filter((s) => s.id !== shotId || aside)
  const left = [...items]
  const filled: Shot[] = []
  while (left.length) {
    const copy = aside || filled.length > 0
    const start = copy
      ? cloneShot({
          ...original,
          // Devices that nothing is left for show what the first shot shows.
          devices: original.devices.map((d, i) => (i < left.length ? d : (filled[0] ?? original).devices[i])),
        })
      : original
    const places = copy ? start.devices : open
    const first = places.find((d) => !copy && d.id === lead)
    const order = first ? [first, ...places.filter((d) => d !== first)] : places
    const batch = left.splice(0, order.length)
    const dealt = first ? new Map([[first.id, batch[0]], ...deal(order.slice(1), batch.slice(1))]) : deal(order, batch)
    // The rules know the devices of the shot people see, not those of its copies.
    const seen = new Map(start.devices.map((d, i) => [d.id, original.devices[i]]))
    const free = (d: DeviceInstance) => rules.free(seen.get(d.id) ?? d)
    let shot = start
    for (const [id, item] of dealt) {
      shot = show(shot, id, item, known, { ...rules, free })
      const from = start.devices.find((d) => d.id === id)!
      const to = shot.devices.find((d) => d.id === id)!
      if (free(from)) landing.follow.push(to)
      if (from.model !== to.model || isTurned(from) !== isTurned(to)) landing.changed.push({ deviceId: id, from, to })
      if (item.findings?.crop && to.screen.crop === item.findings.crop) landing.cropped.push(item.findings.kind)
    }
    const [[id, { asset }]] = dealt
    const was = known.find((a) => a.id === start.devices.find((d) => d.id === id)!.screen.assetId)
    // Copies are new, whatever the shot they were made from is called.
    const named = called(copy ? { ...shot, name: 'Shot 1' } : shot, asset, [...others, ...filled], was)
    filled.push(named)
    if (copy) landing.added.push(named.id)
  }
  landing.shots = filled.map((s) => s.id)
  const shots =
    rules.fresh === 'last'
      ? [...project.shots, ...filled]
      : project.shots.toSpliced(aside ? index + 1 : index, aside ? 0 : 1, ...filled)
  const name = projectName(project.name, items[0].asset.name)
  landing.project = { ...project, name, assets: known, shots: renumbered(shots) }
  return landing
}

/**
 * Puts a website and a phone screenshot into one picture, the phone in front.
 * With one item, the other is what the shot shows. Null when the two are not
 * made for hardware of different sizes, or the shot is a group already.
 */
export function landTogether(project: Project, shotId: string, items: Item[], rules: Rules): Landing | null {
  const index = project.shots.findIndex((s) => s.id === shotId)
  const shot = project.shots[index]
  if (shot?.devices.length !== 1 || items.length > 2) return null
  const [device] = shot.devices
  const taken = !!rules.taken?.(device)
  const there = project.assets.find((a) => a.id === device.screen.assetId)
  if (items.length === 1 && (!taken || !there)) return null
  if (items.some((i) => i.findings?.kind === 'logo')) return null
  const sizeOf = ({ asset, findings }: Item) => shownSize(asset, findings?.crop)
  const sizes = items.map(sizeOf)
  if (items.length === 1) sizes.unshift(shownSize(there!, device.screen.crop))
  if (!goTogether(sizes[0], sizes[1])) return null

  const known = withAssets(project, items)
  // Two files leave a picture that is already there alone and get a shot of their own.
  const aside = items.length === 2 && taken
  const start = aside ? { ...cloneShot(shot), name: 'Shot 1' } : shot
  // The larger screen stays where the camera is, and the other joins it.
  const [near, far] = items.length === 1 ? [items[0]] : items.toSorted((a, b) => standsAt(sizeOf(b)) - standsAt(sizeOf(a)))
  const own: Rules = { ...rules, free: () => rules.free(device) }
  const others = project.shots.filter((s) => s !== shot || aside)
  const base = far ? called(show(start, start.devices[0].id, far, known, own), far.asset, others, there) : start
  const [first] = base.devices
  const bare = createDevice({})
  const suit = suitFor(sizeOf(near), bare) ?? bare
  const { model, orientation } = suit
  const added = createDevice({ model, orientation, finish: closestFinish(first, model), look: first.look })
  // Shown on its own first, so it takes over the length and sound of a recording like any other device.
  const alone = show({ ...base, devices: [added] }, added.id, near, known, { ...rules, free: () => false })
  const next = { ...standTogether(base, alone.devices[0], rules.aspect), duration: alone.duration }
  const shots = project.shots.toSpliced(aside ? index + 1 : index, aside ? 0 : 1, next)
  return {
    project: { ...project, name: projectName(project.name, items[0].asset.name), assets: known, shots: renumbered(shots) },
    shots: [next.id],
    added: aside ? [next.id] : [],
    changed: [],
    follow: rules.free(device) ? next.devices : [alone.devices[0]],
    cropped: [],
  }
}
