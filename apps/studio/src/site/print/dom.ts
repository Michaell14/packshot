type Handler = (e: never) => void
type Props = Record<string, string | number | boolean | Handler | undefined>
type Child = Node | string

function fill<T extends Element>(node: T, props: Props, children: Child[]): T {
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === 'function') node.addEventListener(name, value as unknown as EventListener)
    else if (value === true) node.setAttribute(name, '')
    else if (value !== false && value !== undefined) node.setAttribute(name, String(value))
  }
  node.append(...children)
  return node
}

/** Makes an element. Functions among the props listen to the event of that name. */
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]) =>
  fill(document.createElement(tag), props, children)

/** An icon on a 20 unit grid, drawn with one path. */
export function icon(path: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  return fill(svg, { viewBox: '0 0 20 20', class: 'hands-icon', 'aria-hidden': 'true' }, [fill(line, { d: path }, [])])
}

/** Finds a part of the markup a piece mounts onto. */
export function part<T extends Element = HTMLElement>(root: Element, selector: string): T {
  const found = root.querySelector<T>(selector)
  if (!found) throw new Error(`The markup has no ${selector}`)
  return found
}

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

interface Connection {
  saveData?: boolean
}
export const thrifty = () => !!(navigator as { connection?: Connection }).connection?.saveData

/** Runs `then` once, when the element is about a screen away. */
export function near(element: Element, then: () => void): () => void {
  const watch = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      watch.disconnect()
      then()
    },
    { rootMargin: '90% 0px' },
  )
  watch.observe(element)
  return () => watch.disconnect()
}

/** Counts from 0 to 1 with a soft start and end. Returns a way to stop. */
export function glide(ms: number, step: (k: number) => void): () => void {
  if (calm() || ms <= 0) {
    step(1)
    return () => {}
  }
  let raf = 0
  let start = 0
  const tick = (now: number) => {
    start ||= now
    const x = Math.min(1, (now - start) / ms)
    step(x * x * (3 - 2 * x))
    if (x < 1) raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(raf)
}

/** When the page has nothing better to do. Safari has no say in that. */
export const idle = (then: () => void) =>
  'requestIdleCallback' in window ? requestIdleCallback(then, { timeout: 2000 }) : setTimeout(then, 200)
