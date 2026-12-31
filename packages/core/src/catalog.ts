import { DISPLAYS } from './devices/displays'
import { FLATS } from './devices/flat'
import { FOLDABLES } from './devices/foldables'
import { LAPTOPS } from './devices/laptops'
import { PHONES } from './devices/phones'
import { TABLETS } from './devices/tablets'
import type { DeviceInfo } from './devices/types'
import { WATCHES } from './devices/watches'

export type * from './devices/types'

/**
 * Every device the studio can render. Product names are used only to say which
 * hardware a mockup represents. Packshot is not affiliated with or endorsed by
 * any manufacturer, and no logos are modelled.
 */
export const DEVICES: DeviceInfo[] = [
  ...PHONES,
  ...FOLDABLES,
  ...TABLETS,
  ...LAPTOPS,
  ...WATCHES,
  ...DISPLAYS,
  ...FLATS,
]

const byId = new Map(DEVICES.map((d) => [d.id, d]))

export function deviceInfo(id: string): DeviceInfo {
  return byId.get(id) ?? DEVICES[0]
}

export const hasDevice = (id: string) => byId.has(id)
