import { LINKS } from '../links'
import type { CommandIds } from './types'

/**
 * What the MCP server and the editor say to each other over a local
 * WebSocket. Text frames carry the JSON below. Binary frames carry file bytes
 * in either direction: a four byte request id, big endian, then a slice of the
 * file. The side that sends a file states its size first or last, never in
 * between, so the other side knows when it has everything.
 */
export const BRIDGE_PROTOCOL = 2

/** Editor the MCP server links to unless PACKSHOT_EDITOR says otherwise. */
export const DEFAULT_EDITOR = `${LINKS.studio || 'http://127.0.0.1:5173/'}editor/`

/** What an editor needs to reach one particular server. */
export interface Pairing {
  port: number
  /** Made up by the server when it starts. */
  token: string
}

/** The fragment never reaches a web server, so the code stays between the browser and this machine. */
export const pairingLink = (editor: string, { port, token }: Pairing) =>
  `${editor.replace(/#.*/, '')}#connect=${port}.${token}`

/** Reads a pairing from a link, its fragment, or just `7421.code`. */
export function readPairing(text: string): Pairing | null {
  const match = /(?:^|#connect=)(\d{1,5})\.([\w-]{16,64})$/.exec(text.trim())
  const port = Number(match?.[1])
  return match && port > 0 && port < 65536 ? { port, token: match[2] } : null
}

/**
 * Shows that one side knows the code without saying it. Both sides ask for
 * this before they trust each other: a port on this machine may have been
 * taken over by another program since the link was made, and the editor would
 * otherwise do whatever that program says. `mine` and `theirs` are random
 * texts, so an answer overheard once is worth nothing later.
 */
export async function proofOf(
  side: 'server' | 'editor',
  token: string,
  mine: string,
  theirs: string,
): Promise<string> {
  const text = new TextEncoder()
  const how = { name: 'HMAC', hash: 'SHA-256' }
  const key = await crypto.subtle.importKey('raw', text.encode(token), how, false, ['sign'])
  const signed = await crypto.subtle.sign('HMAC', key, text.encode(`${side} ${mine} ${theirs}`))
  return hex(new Uint8Array(signed))
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

/** A random text for `proofOf`. */
export const newNonce = () => hex(crypto.getRandomValues(new Uint8Array(16)))

/** Bytes of file per binary frame. */
export const BRIDGE_CHUNK = 512 * 1024

export interface FileInfo {
  name: string
  mime: string
  size: number
}

export interface PreviewInput {
  /** Seconds. Relative to `shot` when one is given, to the whole project otherwise. */
  time?: number
  shot?: string
  width?: number
  /** Another format to lay the picture out for, like "9:16". The project keeps its own. */
  ratio?: string
  /** Fewer samples, for whoever only wants to see where things are. */
  quick?: boolean
}

export type BridgeRequest = { id: number } & (
  | { op: 'command'; name: string; input: Record<string, unknown>; file?: FileInfo }
  | { op: 'preview'; input: PreviewInput }
  | { op: 'image' | 'video'; input: Record<string, unknown> }
)

/** The order of things: hello, challenge, proof, welcome. Then requests. */
export type ServerMessage =
  | { type: 'challenge'; nonce: string; proof: string }
  | { type: 'welcome'; protocol: number; client: string }
  | ({ type: 'request' } & BridgeRequest)
  | { type: 'cancel'; id: number }

export type EditorMessage =
  | { type: 'hello'; protocol: number; nonce: string }
  | { type: 'proof'; proof: string }
  | { type: 'result'; id: number; summary: string; ids?: CommandIds; file?: FileInfo }
  | { type: 'error'; id: number; message: string }
  | { type: 'progress'; id: number; value: number; label?: string }

/** Close codes in the range WebSocket reserves for applications. */
export const BRIDGE_CLOSE = {
  /** The person chose to disconnect. Anything else may be a reload. */
  left: 4000,
  /** The server ends, and its code with it. */
  stopped: 4001,
  badToken: 4401,
  replaced: 4409,
  badMessage: 4400,
  oldProtocol: 4426,
} as const

export function packChunk(id: number, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(4 + bytes.byteLength)
  new DataView(out.buffer).setUint32(0, id)
  out.set(bytes, 4)
  return out
}

export function unpackChunk(frame: Uint8Array): { id: number; bytes: Uint8Array } {
  return { id: new DataView(frame.buffer, frame.byteOffset).getUint32(0), bytes: frame.subarray(4) }
}
