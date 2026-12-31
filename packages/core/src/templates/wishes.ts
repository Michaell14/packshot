import { createProject } from '../create'
import type { DeviceFamily } from '../devices/types'
import type { Asset, Project } from '../schema'
import { type Size, familyFor } from '../suit'
import { type Place, agrees, ownScreens, placesOf, shown } from './places'
import { type Template, exchanges } from './types'

/** Which of somebody's pictures a template has a place for, in words. */

const PHONE = 'phone picture'
const KIND: Partial<Record<DeviceFamily, string>> = {
  phone: PHONE,
  tablet: 'tablet picture',
  watch: 'watch picture',
}

/** What to call a picture of this size, or one that would do on a screen of this size. */
export function pictureName(size: Size): string {
  const wide = size.width > size.height * 1.2
  return KIND[familyFor(size)] ?? (wide ? 'wide picture' : size.height > size.width * 2 ? 'long page' : 'square picture')
}

const HARDWARE: Record<DeviceFamily, string> = {
  phone: 'phone',
  foldable: 'phone',
  tablet: 'tablet',
  laptop: 'laptop',
  watch: 'watch',
  display: 'display',
  flat: 'window',
}

export interface Wish {
  /** The kind of picture, as `pictureName` says it. */
  picture: string
  /** What it would be on, in a word. */
  on: string
}

export interface Wishes {
  /** Places that nothing of theirs was made for. */
  open: Wish[]
  /** Something of theirs has a place. */
  suits: boolean
}

/** What a template would still like to have, given the pictures in a project. Nothing when there are none. */
export function wishesOf(template: Template, project: Project): Wishes {
  const own = ownScreens(project).map(shown)
  if (!own.length) return { open: [], suits: true }
  const places = placesOf(createProject(template.project).shots, exchanges(template))
  const lacking = places.filter((p) => !own.some((size) => agrees(size, p)))
  const wish = ({ size, family, phone }: Place): Wish => ({
    picture: phone ? PHONE : pictureName(size),
    on: HARDWARE[family],
  })
  return { open: lacking.map(wish), suits: lacking.length < places.length || !places.length }
}

/** Pictures of theirs that were on a screen and are on none after a template was applied. */
export function leftOut(before: Project, after: Project): Asset[] {
  const there = new Set(ownScreens(after).map((o) => o.asset.id))
  return ownScreens(before).flatMap(({ asset }) => (there.has(asset.id) ? [] : [asset]))
}
