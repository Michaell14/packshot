import type { ProjectInput } from '@packshot/core'

type Studio = typeof import('./studio-link')

export interface Work {
  /** What the studio is to open. `id` is where it finds the file, if there is one. */
  project: (id: string | undefined, studio: Studio) => ProjectInput
  /** The visitor's own file, which no address can carry. */
  file?: () => File | null
  /** What they have just seen, as an address. The studio shows it until it has a picture of its own. */
  picture?: () => string
  /** The file could not be stored, so the studio will open without it. */
  onLost?: () => void
}

/**
 * Keeps a link into the studio pointing at what the visitor made. The code that packs a project loads when they reach
 * for the link, not before, and only then is their file stored for the studio.
 */
export function handoff(link: HTMLAnchorElement, { project, file = () => null, picture, onLost = () => {} }: Work) {
  const plain = link.href.replace(/#.*$/, '')
  let studio: Studio | null = null
  let kept: { file: File; id: string | undefined } | null = null

  const point = () => {
    const own = file()
    if (!studio || (own && kept?.file !== own)) return false
    link.href = plain + studio.studioHash(project(own ? kept?.id : undefined, studio), own)
    return true
  }
  async function pack() {
    studio ??= await import('./studio-link')
    const own = file()
    if (own && kept?.file !== own) {
      const id = await studio.keep(own).catch(() => undefined)
      kept = { file: own, id }
      if (!id) onLost()
    }
    point()
  }
  const reach = () => void pack().catch(() => {})
  for (const type of ['pointerenter', 'focus', 'touchstart']) link.addEventListener(type, reach, { passive: true })
  link.addEventListener('pointerdown', point)
  link.addEventListener('click', (e) => {
    // `leavePictures` reads it when the click has come up to the page.
    if (picture) link.dataset.picture = picture()
    if (point()) return
    // Quicker than the download. The studio still opens if that fails, only without the project.
    e.preventDefault()
    const elsewhere = e.ctrlKey || e.metaKey || e.shiftKey
    const tab = elsewhere ? window.open('', '_blank') : window
    void pack()
      .catch(() => {})
      .then(() => tab?.location.assign(link.href))
  })
}
