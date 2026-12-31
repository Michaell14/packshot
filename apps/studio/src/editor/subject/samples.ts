import { type Asset, SAMPLES, sampleAsset, versionFor } from '@packshot/core'

const assets = new Map(SAMPLES.map((s) => [s.id, sampleAsset(s)]))
const originals = SAMPLES.filter((s) => !s.of)

/** Bundled screens people can try before they have their own at hand. */
export const samples = originals.map((s) => assets.get(s.id)!)

interface Size {
  width: number
  height: number
}

/** Only watches have so few pixels. What was drawn for them looks lost anywhere else. */
const tiny = ({ width, height }: Size) => Math.max(width, height) < 600

/** Every sample as it was drawn for a screen of this shape, best match first. */
export function samplesFor(screen: Size): Asset[] {
  const off = (a: Size) =>
    Math.abs(Math.log(a.width / a.height / (screen.width / screen.height))) + (tiny(a) === tiny(screen) ? 0 : 9)
  return originals.map((s) => assets.get(versionFor(s, screen).id)!).sort((a, b) => off(a) - off(b))
}
