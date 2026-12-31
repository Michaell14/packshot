/** Pictures of a still that the compositor mixes. All have the same size and viewpoint. */
export interface Plates {
  /** The devices over black, screens off, with the lamp in evenly spaced places around them. */
  lights: HTMLImageElement[]
  /** What white paper under and behind the devices adds to that. */
  bounce: HTMLImageElement
  /** White where the devices are. */
  matte: HTMLImageElement
}

export async function loadPicture(src: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

interface Addresses {
  lights: string[]
  bounce: string
  matte: string
}

/** Loads them all. `onLoad` hears after each one which share of them is there. */
export async function loadPlates(urls: Addresses, onLoad: (share: number) => void = () => {}): Promise<Plates> {
  const all = [urls.matte, urls.bounce, ...urls.lights]
  let there = 0
  const [matte, bounce, ...lights] = await Promise.all(
    all.map(async (url) => {
      const picture = await loadPicture(url)
      onLoad(++there / all.length)
      return picture
    }),
  )
  return { lights, bounce, matte }
}
