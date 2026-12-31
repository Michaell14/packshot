import type { DeviceFamily } from '@packshot/core'
import type { DeviceBuilder } from '../contracts'

/** Each family is its own chunk. Nothing is downloaded until a shot needs it. */
const loaders: Record<DeviceFamily, () => Promise<{ build: DeviceBuilder }>> = {
  flat: () => import('./flat'),
  phone: () => import('./phone'),
  foldable: () => import('./foldable'),
  tablet: () => import('./tablet'),
  laptop: () => import('./laptop'),
  watch: () => import('./watch'),
  display: () => import('./display'),
}

/** Milliseconds after which a module that did not arrive is asked for again. */
const RETRY = 3000

const ready = new Map<DeviceFamily, DeviceBuilder>()
const pending = new Map<DeviceFamily, Promise<DeviceBuilder>>()

export const builderFor = (family: DeviceFamily) => ready.get(family)

export function loadBuilder(family: DeviceFamily): Promise<DeviceBuilder> {
  let p = pending.get(family)
  if (!p) {
    p = loaders[family]().then((m) => {
      ready.set(family, m.build)
      return m.build
    })
    // A dropped connection should not cost the device for the rest of the session.
    p.catch(() => setTimeout(() => pending.delete(family), RETRY))
    pending.set(family, p)
  }
  return p
}
