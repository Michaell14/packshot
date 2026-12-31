import {
  BRIDGE_CLOSE,
  BRIDGE_PROTOCOL,
  LINKS,
  type EditorMessage,
  type Pairing,
  type ServerMessage,
  newNonce,
  proofOf,
  readPairing,
} from '@packshot/core'
import { create } from 'zustand'
import { dismiss, notify } from '@/lib/notices'
import { useEditor } from '@/store/store'
import type { Requests } from './requests'
import { type OtherTab, findOther, handTo, listen } from './tabs'

/**
 * The connection to an AI tool on this computer.
 *
 * A pairing link names a local port and a one-time code. Nothing connects
 * until the person agrees. After that the tab keeps the pairing, so a reload
 * or a hiccup reconnects by itself, and closing the tab forgets it.
 *
 * A link opens a new tab. When the editor is open in another one already, the
 * work is there, so this tab makes sure that the tool answers and then hands
 * the pairing over. That way the person sees what the browser may ask.
 */

export interface AgentAction {
  id: number
  title: string
  /** What came of it, once done. */
  detail?: string
  state: 'waiting' | 'running' | 'done' | 'failed'
  /** How far it has come, 0 to 1, for what takes a while. */
  progress?: number
  at: number
  stop(): void
}

interface ConnectState {
  status: 'off' | 'connecting' | 'online' | 'waiting'
  /** A link that was opened and waits for a yes. */
  offer: Pairing | null
  /** Where the editor is open already, for a link that opened this tab. */
  other: OtherTab | null
  /** The tab that has the connection now, after it was tried out here. */
  moved: { tab: OtherTab; pairing: Pairing } | null
  /** Whether the latest actions are on show. They leave the picture in sight. */
  panel: boolean
  client: string
  /** Why there is no connection, in words. */
  problem: string | null
  /** A pairing that may work again once the tool is reachable. */
  again: Pairing | null
  actions: AgentAction[]
}

export const useConnect = create<ConnectState>()(() => ({
  status: 'off',
  offer: null,
  other: null,
  moved: null,
  panel: false,
  client: 'AI tool',
  problem: null,
  again: null,
  actions: [],
}))

const set = useConnect.setState

/* --------------------------------------------------------------- actions */

const KEEP = 8
let actionId = 0

/** Adds a line to the list of what the AI asked for. Returns a function that says how it goes. */
export function logAction(title: string, stop: () => void) {
  const id = ++actionId
  const action: AgentAction = { id, title, state: 'waiting', at: Date.now(), stop }
  set((s) => ({ actions: [action, ...s.actions].slice(0, KEEP) }))
  return (state: AgentAction['state'], detail?: string, progress?: number) =>
    set((s) => ({ actions: s.actions.map((a) => (a.id === id ? { ...a, state, detail, progress } : a)) }))
}

/* --------------------------------------------------------------- pairing */

const MEMORY = 'packshot:pairing'

/** Session storage lasts as long as the tab, and may be blocked altogether. */
function remember(pairing: Pairing | null) {
  try {
    if (pairing) sessionStorage.setItem(MEMORY, `${pairing.port}.${pairing.token}`)
    else sessionStorage.removeItem(MEMORY)
  } catch {
    /* A reload will ask again. */
  }
}

function recall(): Pairing | null {
  try {
    return readPairing(sessionStorage.getItem(MEMORY) ?? '')
  } catch {
    return null
  }
}

/** `look` finds out where the link belongs. False when there is no link. */
function takeLink(look: () => Promise<OtherTab | null>) {
  if (!location.hash.startsWith('#connect=')) return false
  const offer = readPairing(location.hash)
  // The code should not end up in bookmarks, history or a shared address.
  history.replaceState(history.state, '', location.pathname + location.search)
  void look().then((other) => {
    if (offer) set({ offer, other, moved: null, problem: null })
    else set({ problem: 'That link is incomplete. Ask your AI tool for it again.' })
    useEditor.getState().open('connect')
  })
  return true
}

/** Picks up a link this page was opened with, or the pairing from before a reload. */
function start() {
  listen({ name: () => useEditor.getState().project.name || 'Untitled', take: (pairing) => connect(pairing) })
  // A link that is opened in this very tab is meant for it.
  addEventListener('hashchange', () => takeLink(async () => null))
  if (takeLink(findOther)) return
  const known = recall()
  if (known) connect(known)
}

/** Yes to the link that was opened, for the tab that has the work in it or for this one. */
export function allowOffer({ here = false } = {}) {
  const { offer, other } = useConnect.getState()
  if (offer) connect(offer, here ? null : other)
}

/** Takes the connection back from the tab it went to. */
export function takeBack() {
  const { moved } = useConnect.getState()
  if (moved) connect(moved.pairing)
}

/** Nothing is left to answer in the dialog. */
export const settle = () => set({ offer: null, moved: null })

export const hidePanel = () => set({ panel: false })

export const percent = (progress: number) => `${Math.floor(progress * 100)}%`

/** Opens what there is to see: the latest actions, or how to connect. */
export function showConnect() {
  if (isLive()) set({ panel: true })
  else useEditor.getState().open('connect')
}

/* ------------------------------------------------------------ connection */

/** Seconds between attempts. The first few are quick, for a page reload or a restarting tool. */
const BACKOFF = [0.5, 1, 2, 4, 8, 15, 30, 30, 30, 30]
/** Without ever having connected, a few attempts are enough to know. */
const FIRST_ATTEMPTS = 3

const GONE = 'The AI tool has stopped. If you started it again, ask it for a new link.'
const UNREACHABLE =
  'No answer from the AI tool. Check that it is still running, that it was set up for the editor at this address, and that your browser lets this page access other apps on this device.'
const BLOCKED =
  'Your browser keeps this page from reaching your AI tool. Click the icon left of the address, switch on "Apps on device" and try again.'
/** A tool that was started again often gets the port it had, but it always has another code. */
const STRANGER =
  'That link is from before your AI tool was started again, or another program has its port. Nothing was shared. Ask your AI tool for a new link.'

const PROBLEM: Record<number, string> = {
  [BRIDGE_CLOSE.stopped]: GONE,
  [BRIDGE_CLOSE.badToken]: 'That link belongs to an earlier session. Ask your AI tool for a new one.',
  [BRIDGE_CLOSE.replaced]: 'Another tab took over the connection.',
  [BRIDGE_CLOSE.oldProtocol]: `This page and ${LINKS.mcp} are different versions. Reload the page. If that does not help, update ${LINKS.mcp} and restart your AI tool.`,
  [BRIDGE_CLOSE.badMessage]: 'The AI tool did not understand this page. Reload it and try again.',
}

let socket: WebSocket | null = null
let retry: ReturnType<typeof setTimeout> | undefined
/** Goes up whenever a connection is started or given up, so late callbacks know they are stale. */
let turn = 0

function hangUp() {
  turn++
  clearTimeout(retry)
  socket?.close(BRIDGE_CLOSE.left)
  socket = null
}

const isLive = () => ['online', 'waiting'].includes(useConnect.getState().status)

/** `to` is the tab that takes over once the tool has answered. */
export function connect(pairing: Pairing, to: OtherTab | null = null) {
  hangUp()
  remember(pairing)
  dismiss(NOTICE)
  set({ status: 'connecting', offer: null, other: null, moved: null, panel: false, problem: null, again: null })
  dial(pairing, 0, false, to)
}

export function disconnect() {
  hangUp()
  remember(null)
  set({ status: 'off', offer: null, panel: false, problem: null })
}

const NOTICE = 'connect'

/** The connection is over. The dialog says why, and without it a notice does. */
function lose(problem: string, again: Pairing | null = null) {
  hangUp()
  remember(null)
  set({ status: 'off', panel: false, problem, again })
  if (useEditor.getState().dialog === 'connect') return
  const open = () => useEditor.getState().open('connect')
  const retry = () => {
    if (again) connect(again)
    open()
  }
  const action = again ? { label: 'Try again', onSelect: retry } : { label: 'Connect AI', onSelect: open }
  notify({ id: NOTICE, text: problem, actions: [action], seconds: 12 })
}

/** The dialog has done its part, unless it asks about another link. What follows is shown beside the picture. */
function arrive(client: string) {
  const asked = useEditor.getState().dialog === 'connect' && !useConnect.getState().offer
  if (asked) useEditor.getState().open(null)
  set((s) => ({ status: 'online', client, problem: null, panel: s.panel || asked }))
}

/** Milliseconds for the other tab to take over. After that this one keeps the connection. */
const HANDOVER = 4000

/** `known` is true once this pairing has worked, which makes it worth waiting for. */
function dial(pairing: Pairing, attempt: number, known: boolean, to: OtherTab | null = null) {
  const mine = turn
  const ws = new WebSocket(`ws://127.0.0.1:${pairing.port}`)
  ws.binaryType = 'arraybuffer'
  socket = ws
  // Commands, schemas and export code only load for people who use them. The greeting does not wait for that.
  const requests = import('./requests').then((m) => new m.Requests(ws))
  requests.catch(() => {
    // The site was updated since this tab opened, so the old files are gone.
    if (turn === mine) lose('Reload this page, then open the link again.')
  })
  const then = (use: (r: Requests) => void) => void requests.then(use, () => {})
  const send = (message: EditorMessage) => ws.send(JSON.stringify(message))
  const nonce = newNonce()
  let greeted = false
  let proven = false
  ws.onopen = () => send({ type: 'hello', protocol: BRIDGE_PROTOCOL, nonce })
  /** The first message has to show that this is the server the link came from. Until then nothing it says counts. */
  const greet = async (data: string | ArrayBuffer) => {
    const again = greeted
    greeted = true
    const answer = await answerTo(data, pairing.token, nonce).catch(() => null)
    if (turn !== mine) return
    if (answer && !again) {
      proven = true
      return send({ type: 'proof', proof: answer })
    }
    lose(STRANGER)
  }
  ws.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
    if (!proven) return void greet(data)
    if (typeof data !== 'string') return then((r) => r.receiveChunk(new Uint8Array(data)))
    const message = JSON.parse(data) as ServerMessage
    if (message.type === 'challenge') return
    if (message.type !== 'welcome') return then((r) => r.receive(message))
    known = true
    attempt = 0
    const client = clientName(message.client)
    if (!to) return arrive(client)
    set({ client })
    handTo(to, pairing)
    setTimeout(() => {
      to = null
      if (turn === mine && ws.readyState === WebSocket.OPEN) arrive(client)
    }, HANDOVER)
  }
  ws.onclose = ({ code }) => {
    then((r) => r.stop())
    if (turn !== mine) return
    if (to && code === BRIDGE_CLOSE.replaced) {
      disconnect()
      // This tab has done its part, so what it shows is of no concern.
      dismiss('copy')
      return set({ moved: { tab: to, pairing } })
    }
    const problem = PROBLEM[code]
    if (problem) return lose(problem)
    if (attempt >= (known ? BACKOFF.length : FIRST_ATTEMPTS)) {
      if (known) return lose(GONE, pairing)
      return void isBlocked().then((blocked) => {
        if (turn === mine) lose(blocked ? BLOCKED : UNREACHABLE, pairing)
      })
    }
    if (known) set({ status: 'waiting' })
    retry = setTimeout(() => dial(pairing, attempt + 1, known, to), BACKOFF[attempt] * 1000)
  }
}

/** Chrome asks once before a page may reach a program on the same computer. After a no it fails without a word. */
const isBlocked = async () => {
  try {
    const { state } = await navigator.permissions.query({ name: 'loopback-network' as PermissionName })
    return state === 'denied'
  } catch {
    // Other browsers do not know the name.
    return false
  }
}

/** Checks the proof of the server and returns the one it wants from us, or null for anyone else. */
export async function answerTo(data: string | ArrayBuffer, token: string, nonce: string): Promise<string | null> {
  if (typeof data !== 'string') return null
  const message = JSON.parse(data) as ServerMessage
  if (message.type !== 'challenge' || typeof message.nonce !== 'string') return null
  if (message.proof !== (await proofOf('server', token, message.nonce, nonce))) return null
  return proofOf('editor', token, nonce, message.nonce)
}

const NAMES: Record<string, string> = {
  'claude-code': 'Claude Code',
  'claude-ai': 'Claude',
  'cursor-vscode': 'Cursor',
  codex: 'Codex',
}

/** Tools introduce themselves with a package name. Anything unknown is shown as it is, within reason. */
const clientName = (name: string) => NAMES[name] ?? (name.slice(0, 32) || 'AI tool')

// Runs with the page, not with a component, so a link works whatever is on screen.
start()
