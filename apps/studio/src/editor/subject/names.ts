import { type DeviceInfo, type DeviceInstance, deviceInfo } from '@packshot/core'

/** How devices are called and told apart, in the panel and by those who listen to it. */

/** Two of the same model are counted: "iPhone 17 Pro, 2 of 2". */
export function deviceName(device: DeviceInstance, all: readonly DeviceInstance[]): string {
  const { name } = deviceInfo(device.model)
  const same = all.filter((d) => d.model === device.model)
  return same.length > 1 ? `${name}, ${same.findIndex((d) => d.id === device.id) + 1} of ${same.length}` : name
}

/** What the makers call the size: inches of a screen, or millimetres of a watch. */
const SIZES: Record<string, string> = {
  'iphone-18-pro': '6.3 inch',
  'iphone-18-pro-max': '6.9 inch',
  'iphone-17-pro': '6.3 inch',
  'iphone-17-pro-max': '6.9 inch',
  'iphone-17': '6.3 inch',
  'iphone-air': '6.5 inch',
  'galaxy-s26-ultra': '6.9 inch',
  'pixel-10-pro': '6.3 inch',
  'ipad-pro-13': '13 inch',
  'ipad-pro-11': '11 inch',
  'ipad-air-13': '13 inch',
  'ipad-air-11': '11 inch',
  'macbook-pro-14': '14.2 inch',
  'macbook-pro-16': '16.2 inch',
  'macbook-air-13': '13.6 inch',
  'macbook-neo': '13 inch',
  'ultrabook-14': '14 inch',
  'apple-watch-ultra-3': '49 mm',
  'apple-watch-series-11': '46 mm',
  'pixel-watch-4': '45 mm',
  'studio-display': '27 inch',
  'studio-display-xdr': '27 inch',
  'monitor-32': '32 inch',
  tv: '65 inch',
}

const divisor = (a: number, b: number): number => (b ? divisor(b, a % b) : a)

/** What the picture of a model does not show: its size and year, or the shape of a plain screen. */
export function deviceNote({ id, family, size, screen, year }: DeviceInfo): string {
  const known = [SIZES[id], year].filter(Boolean).join(', ')
  if (SIZES[id]) return known
  if (family === 'foldable') return [`Opens to ${Math.round(size[0])} × ${Math.round(size[1])} mm`, year].filter(Boolean).join(', ')
  const by = divisor(screen.width, screen.height)
  const [w, h] = [screen.width / by, screen.height / by]
  return w < 30 && h < 30 ? `${w} to ${h}` : `${screen.width} × ${screen.height}`
}
