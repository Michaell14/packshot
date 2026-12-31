import { type Pairing, createId } from '@packshot/core'

/**
 * Open tabs of the editor find each other here. A link from an AI tool opens a
 * new tab, while the work it is meant for is in one that is open already.
 */

export interface OtherTab {
  id: string
  /** Name of the project in it. */
  name: string
}

type Message =
  | { type: 'who'; from: string }
  | { type: 'here'; to: string; tab: OtherTab; seen: number }
  | { type: 'take'; to: string; pairing: Pairing }

/** Milliseconds for the others to answer. The page is still loading meanwhile. */
const PATIENCE = 250

const me = createId('tab')
// Frames without storage have no channel either, and are alone then.
const channel = open()
let answer: ((tab: OtherTab, seen: number) => void) | undefined
/** When this tab was last in front. */
let hiddenAt = 0

function open(): BroadcastChannel | null {
  try {
    return new BroadcastChannel('packshot:tabs')
  } catch {
    return null
  }
}

const post = (message: Message) => channel?.postMessage(message)

interface Self {
  /** Name of the project that is open here. */
  name(): string
  /** Another tab hands over the connection to an AI tool. */
  take(pairing: Pairing): void
}

/** From now on other tabs can find this one. */
export function listen({ name, take }: Self) {
  if (!channel) return
  addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now()
  })
  channel.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.type === 'who') {
      const seen = document.hidden ? hiddenAt : Date.now()
      post({ type: 'here', to: data.from, tab: { id: me, name: name() }, seen })
    } else if (data.to !== me) return
    else if (data.type === 'here') answer?.(data.tab, data.seen)
    else take(data.pairing)
  }
}

/** The tab somebody worked in last, besides this one. */
export function findOther(): Promise<OtherTab | null> {
  if (!channel) return Promise.resolve(null)
  return new Promise((found) => {
    let best: { tab: OtherTab; seen: number } | null = null
    answer = (tab, seen) => {
      if (!best || seen > best.seen) best = { tab, seen }
    }
    setTimeout(() => {
      answer = undefined
      found(best?.tab ?? null)
    }, PATIENCE)
    post({ type: 'who', from: me })
  })
}

export const handTo = (tab: OtherTab, pairing: Pairing) => post({ type: 'take', to: tab.id, pairing })
