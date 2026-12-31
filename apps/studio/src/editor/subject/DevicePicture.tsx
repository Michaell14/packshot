import type { DeviceInfo } from '@packshot/core'

/** Made by `devices/render.mjs`, one for each finish. */
const FILES = import.meta.glob<string>('./devices/*.webp', { eager: true, query: '?url&no-inline', import: 'default' })

/** What a device looks like, in its first finish or in the one it has. */
export function DevicePicture({ info, finish }: { info: DeviceInfo; finish?: string }) {
  const known = info.finishes.find((f) => f.id === finish) ?? info.finishes[0]
  return <img src={FILES[`./devices/${info.id}.${known.id}.webp`]} alt="" loading="lazy" decoding="async" draggable={false} />
}
