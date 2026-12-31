import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  BRIDGE_CHUNK,
  BRIDGE_CLOSE,
  BRIDGE_PROTOCOL,
  type BridgeRequest,
  type CommandIds,
  type EditorMessage,
  type FileInfo,
  LINKS,
  type ServerMessage,
  newNonce,
  packChunk,
  pairingLink,
  proofOf,
  unpackChunk,
} from '@packshot/core'
import { WebSocket, WebSocketServer } from 'ws'
import type { Config } from './config'
import type { MediaFile } from './media'
import { sameToken, trusted } from './pairing'

const PORTS_TO_TRY = 20
/** Files travel in chunks, so no single message needs more. */
const MAX_MESSAGE = 4 * 1024 * 1024
const HELLO_WITHIN = 5_000
/** A page reload drops the connection for a moment. Worth waiting for, also on a slow computer. */
const RELOAD_GRACE = 12_000
const HEARTBEAT = 20_000
/** A timer that is this late did not run while the computer slept. */
const NAP = 2_000
/** Bytes waiting for the disk before the editor is asked to pause. */
const MAX_BACKLOG = 8 * 1024 * 1024

export interface Reply {
  summary: string
  ids?: CommandIds
  file?: FileInfo
}

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never

interface RequestOptions {
  /** Sent along with the request. */
  file?: MediaFile
  /** Receives the file that comes back, in order. */
  onChunk?(bytes: Uint8Array): void | Promise<void>
  onProgress?(value: number, label?: string): void
  signal?: AbortSignal
}

interface Pending {
  settle(outcome: Reply | Error): void
  touch(): void
  options: RequestOptions
  received: number
  /** Progress so far. Editors repeat it as a sign of life, clients only hear about increases. */
  progress: number
  /** Chunks are written one after another. */
  writing: Promise<void>
}

/** The editor is missing or went away. The message tells the model what to say to the person. */
export class NotConnected extends Error {}

/**
 * A WebSocket server on this machine that one open editor connects to. It
 * trusts nobody: the page has to come from an allowed origin and present the
 * code this process made up when it started.
 */
export class EditorBridge {
  private server!: WebSocketServer
  private editor: WebSocket | null = null
  private pending = new Map<number, Pending>()
  private nextId = 1
  private lostAt = 0
  /** The person ended the last connection on purpose. */
  private left = false
  /** An editor of another version was here, which the link alone does not help against. */
  private mismatch = false
  private arrivals = new Set<() => void>()
  private heartbeat?: NodeJS.Timeout
  port = 0

  constructor(
    private config: Config,
    /** Name of the AI client, shown in the editor. */
    private client: () => string,
  ) {}

  get connected() {
    return this.editor?.readyState === WebSocket.OPEN
  }

  get link() {
    return pairingLink(this.config.editor, { port: this.port, token: this.config.token })
  }

  /* ---------------------------------------------------------- listening */

  /** Every AI client starts its own server, so a taken port just means trying the next one. */
  async listen(): Promise<void> {
    const { port } = this.config
    const ports = Array.from({ length: PORTS_TO_TRY }, (_, i) => port + i).filter((p) => p < 65536)
    for (const candidate of [...ports, 0]) {
      try {
        this.server = await this.open(candidate)
        this.port = (this.server.address() as AddressInfo).port
        this.server.on('connection', (socket) => this.greet(socket))
        this.heartbeat = setInterval(() => this.editor?.ping(), HEARTBEAT)
        this.heartbeat.unref()
        return
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException
        if (code !== 'EADDRINUSE' && code !== 'EACCES') throw error
      }
    }
  }

  private open(port: number): Promise<WebSocketServer> {
    return new Promise((ok, fail) => {
      const server = new WebSocketServer({
        host: '127.0.0.1',
        port,
        maxPayload: MAX_MESSAGE,
        perMessageDeflate: false,
        verifyClient: ({ req }: { req: Parameters<typeof trusted>[0] }) => trusted(req, this.port, this.config.origins),
      })
      server.once('error', fail)
      server.once('listening', () => {
        server.off('error', fail)
        server.on('error', (error) => process.stderr.write(`${LINKS.mcp}: ${error.message}\n`))
        ok(server)
      })
    })
  }

  close() {
    clearInterval(this.heartbeat)
    // Editors then know that waiting for this server is pointless.
    for (const socket of this.server?.clients ?? []) socket.close(BRIDGE_CLOSE.stopped, 'The server stopped')
    this.server?.close()
  }

  /* ------------------------------------------------------------ pairing */

  /** Nothing is accepted from a socket until both sides have shown that they know the code. */
  private greet(socket: WebSocket) {
    socket.on('error', () => socket.terminate())
    const late = setTimeout(() => socket.close(BRIDGE_CLOSE.badToken, 'No pairing code'), HELLO_WITHIN)
    socket.once('close', () => clearTimeout(late))
    const { token } = this.config
    const nonce = newNonce()
    socket.once('message', async (data, binary) => {
      const hello = binary ? null : parse(data.toString())
      if (hello?.type !== 'hello') return socket.close(BRIDGE_CLOSE.badMessage, 'Expected a greeting')
      if (hello.protocol !== BRIDGE_PROTOCOL) {
        this.mismatch = true
        return socket.close(BRIDGE_CLOSE.oldProtocol, 'Different versions')
      }
      if (typeof hello.nonce !== 'string') return socket.close(BRIDGE_CLOSE.badMessage, 'Expected a greeting')
      socket.once('message', async (data, binary) => {
        const answer = binary ? null : parse(data.toString())
        const known =
          answer?.type === 'proof' &&
          typeof answer.proof === 'string' &&
          sameToken(answer.proof, await proofOf('editor', token, hello.nonce, nonce))
        if (!known) return socket.close(BRIDGE_CLOSE.badToken, 'Wrong pairing code')
        clearTimeout(late)
        if (socket.readyState === WebSocket.OPEN) this.adopt(socket)
      })
      const proof = await proofOf('server', token, nonce, hello.nonce)
      socket.send(JSON.stringify({ type: 'challenge', nonce, proof } satisfies ServerMessage))
    })
  }

  /** The newest editor wins, so opening the link in another tab moves the session there. */
  private adopt(socket: WebSocket) {
    const previous = this.editor
    if (previous) {
      this.drop(previous, 'moved')
      previous.close(BRIDGE_CLOSE.replaced, 'Another editor took over')
    }
    this.editor = socket
    this.left = this.mismatch = false
    socket.on('message', (data, binary) => this.receive(socket, data as Buffer, binary))
    socket.on('close', (code) => this.drop(socket, code === BRIDGE_CLOSE.left ? 'left' : 'lost'))
    this.send({ type: 'welcome', protocol: BRIDGE_PROTOCOL, client: this.client() })
    for (const arrived of this.arrivals) arrived()
  }

  private drop(socket: WebSocket, why: 'left' | 'lost' | 'moved' = 'lost') {
    if (this.editor !== socket) return
    this.editor = null
    this.left = why === 'left'
    this.lostAt = this.left ? 0 : Date.now()
    const error = new NotConnected(
      {
        left: this.invitation(),
        lost: `The editor disconnected before it finished, most likely because the tab was closed or reloaded. It comes back by itself after a reload, so call get_project to see where things stand. If that fails, the tab is gone. ${this.invitation()}`,
        moved:
          'The person moved this session to another tab of the editor before this was done. Call get_project: that tab may hold another project.',
      }[why],
    )
    for (const p of [...this.pending.values()]) p.settle(error)
  }

  /** What to do when no editor is connected. */
  invitation() {
    if (this.left)
      return `The person disconnected the editor, or connected it to another AI tool. Ask whether you should go on. If so, they can open this link and allow the connection: ${this.link}`
    const open = `Ask the person to open this link in their browser and choose Allow: ${this.link}`
    return this.mismatch
      ? `The editor they opened is of another version than this server, so the two cannot work together. Ask the person to reload that page. If it still does not connect, ${LINKS.mcp} is the older one: they update it, or build it again from the newest copy of the repository, and restart this AI tool. ${open}`
      : open
  }

  /** Resolves when an editor is there, or throws an invitation to connect one. */
  async ready(): Promise<void> {
    if (this.connected) return
    // Closing takes a round trip, during which the socket is already useless.
    const closing = this.editor
    if (closing) {
      await Promise.race([once(closing, 'close'), sleep(1000)])
      this.drop(closing)
    }
    const grace = this.lostAt + RELOAD_GRACE - Date.now()
    if (grace > 0)
      await new Promise<void>((done) => {
        const finish = () => {
          clearTimeout(timer)
          this.arrivals.delete(finish)
          done()
        }
        const timer = setTimeout(finish, grace)
        this.arrivals.add(finish)
      })
    if (!this.connected) throw new NotConnected(this.left ? this.invitation() : `No editor is connected. ${this.invitation()}`)
  }

  /* ----------------------------------------------------------- requests */

  private send(message: ServerMessage) {
    this.editor?.send(JSON.stringify(message))
  }

  async request(body: WithoutId<BridgeRequest>, options: RequestOptions = {}): Promise<Reply> {
    await this.ready()
    options.signal?.throwIfAborted()
    const id = this.nextId++
    return new Promise<Reply>((ok, fail) => {
      const cancel = (reason: Error) => {
        this.send({ type: 'cancel', id })
        entry.settle(reason)
      }
      const { patience } = this.config
      let heard = Date.now()
      const giveUp = () => {
        // This computer slept, and the editor with it. Both have only just woken up.
        if (Date.now() - heard > patience * 1000 + NAP) return entry.touch()
        // A suspended tab may still do what it was asked when it wakes up, before it hears that nobody waits any more.
        const next =
          body.op === 'command' ? 'call get_project before you try again, it may have happened after all' : 'try again'
        cancel(
          new Error(
            `The editor did not answer for ${patience} seconds, so ${body.op === 'command' ? body.name : body.op} was given up. Its tab may be suspended: ask the person to bring it to the front, then ${next}.`,
          ),
        )
      }
      const timer = setTimeout(giveUp, patience * 1000)
      const onAbort = () => cancel(new Error('Cancelled.'))
      const entry: Pending = {
        options,
        received: 0,
        // Below zero, so the first sign of life is passed on with what it waits for.
        progress: -1,
        writing: Promise.resolve(),
        touch: () => {
          heard = Date.now()
          timer.refresh()
        },
        settle: (outcome) => {
          if (!this.pending.delete(id)) return
          clearTimeout(timer)
          options.signal?.removeEventListener('abort', onAbort)
          if (outcome instanceof Error) fail(outcome)
          else entry.writing.then(() => ok(outcome), fail)
        },
      }
      this.pending.set(id, entry)
      options.signal?.addEventListener('abort', onAbort)
      const { file } = options
      this.send({
        type: 'request',
        id,
        ...body,
        ...(file && { file: { name: file.name, mime: file.mime, size: file.size } }),
      } as ServerMessage)
      if (file) this.upload(id, file, entry).catch((error: Error) => cancel(error))
    })
  }

  private async upload(id: number, file: MediaFile, entry: Pending) {
    const socket = this.editor
    let sent = 0
    for await (const block of file.read()) {
      for (let at = 0; at < block.byteLength; at += BRIDGE_CHUNK) {
        if (!this.pending.has(id) || !socket) return
        const slice = block.subarray(at, at + BRIDGE_CHUNK)
        await new Promise<void>((ok, fail) => socket.send(packChunk(id, slice), (e) => (e ? fail(e) : ok())))
        sent += slice.byteLength
        entry.touch()
      }
    }
    if (sent !== file.size) throw new Error(`"${file.name}" changed while it was being read. Try again.`)
  }

  private receive(socket: WebSocket, data: Buffer, binary: boolean) {
    if (binary) return this.receiveChunk(socket, data)
    const message = parse(data.toString())
    if (!message) return socket.close(BRIDGE_CLOSE.badMessage, 'Not JSON')
    if (message.type === 'hello' || message.type === 'proof') return
    const entry = this.pending.get(message.id)
    if (!entry) return
    entry.touch()
    if (message.type === 'progress') {
      if (message.value > entry.progress) entry.options.onProgress?.(message.value, message.label)
      entry.progress = Math.max(entry.progress, message.value)
    } else if (message.type === 'error') entry.settle(new Error(message.message))
    else if (message.type === 'result') {
      if ((message.file?.size ?? 0) !== entry.received)
        entry.settle(new Error('The file arrived incomplete. Try again.'))
      else entry.settle({ summary: message.summary, ids: message.ids, file: message.file })
    }
  }

  private backlog = 0

  private receiveChunk(socket: WebSocket, data: Buffer) {
    if (data.byteLength < 4) return
    const { id, bytes } = unpackChunk(data)
    const entry = this.pending.get(id)
    if (!entry?.options.onChunk) return
    entry.touch()
    entry.received += bytes.byteLength
    this.backlog += bytes.byteLength
    if (this.backlog > MAX_BACKLOG) socket.pause()
    entry.writing = entry.writing
      .then(() => entry.options.onChunk!(bytes))
      .finally(() => {
        this.backlog -= bytes.byteLength
        if (this.backlog <= MAX_BACKLOG && socket.isPaused) socket.resume()
      })
    entry.writing.catch((error: Error) => entry.settle(error))
  }
}

function parse(text: string): EditorMessage | null {
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' && typeof value.type === 'string' ? value : null
  } catch {
    return null
  }
}
