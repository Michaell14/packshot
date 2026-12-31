import { vi } from 'vitest'

// Devices draw keycaps and engravings on a canvas, which only matters to those who look at them.
const pen = {
  measureText: () => ({ width: 1 }),
  getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
}
const context = new Proxy(pen, { get: (o, k) => Reflect.get(o, k) ?? (() => {}), set: () => true })
vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
vi.stubGlobal('Path2D', class {})
vi.stubGlobal('FontFace', class { load = () => Promise.reject(new Error('No fonts here')) })
