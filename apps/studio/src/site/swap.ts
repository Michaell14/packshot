/**
 * Puts another file into a `<picture>`, once it has arrived. Until then, and if it never does, the one before stays up.
 * `name` turns the address of any version into that of the new one. Returns whether it is up.
 */
export async function swap(picture: HTMLElement, name: (file: string) => string, wanted: () => boolean): Promise<boolean> {
  const turn = (el: HTMLElement) => {
    for (const from of el.querySelectorAll<HTMLSourceElement | HTMLImageElement>('source, img')) {
      if (from.srcset) from.srcset = name(from.srcset)
      if (from.getAttribute('src')) from.src = name(from.src)
    }
  }
  const next = picture.cloneNode(true) as HTMLElement
  const image = next.querySelector('img')!
  image.loading = 'eager'
  turn(next)
  const arrived = await image.decode().then(() => true, () => false)
  if (!arrived || !wanted()) return false
  turn(picture)
  return true
}
