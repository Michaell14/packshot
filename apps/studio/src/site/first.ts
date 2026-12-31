import { picker } from './drop'
import { whenWorn } from './print/wearing'

/** The first screen takes a screenshot at once, and says in its small print what has become of it. */

export interface First {
  take: (file: File) => void
  remove: () => void
  /** Somebody is choosing a file, so whatever is going to show it can load. */
  soon: () => void
}

export function mountFirst({ take, remove, soon }: First) {
  const act = document.querySelector<HTMLElement>('.scene-picture .act')!
  const link = act.querySelector<HTMLAnchorElement>('.try')!
  const line = act.querySelector<HTMLElement>('small')!
  const [ask, print] = [link.textContent, line.textContent]

  // Without scripts it is a link to the photograph further down.
  link.role = 'button'
  const open = picker(take)
  link.addEventListener('click', (e) => {
    e.preventDefault()
    soon()
    open()
  })
  link.addEventListener('keydown', (e) => {
    if (e.key !== ' ') return
    e.preventDefault()
    link.click()
  })

  const back = document.createElement('button')
  Object.assign(back, { type: 'button', className: 'text-button', textContent: 'Remove it' })
  back.addEventListener('click', () => {
    remove()
    link.focus({ preventScroll: true })
  })
  const below = document.createElement('a')
  Object.assign(below, { href: '#print', textContent: 'on a laptop' })

  whenWorn((own) => {
    link.textContent = own ? 'Try another screenshot' : ask
    if (!own) line.textContent = print
    else if (own.kind === 'phone') line.replaceChildren('Scroll to see the studio it stands in. ', back)
    else line.replaceChildren('Yours is wide, so it is ', below, '. ', back)
  })
}
