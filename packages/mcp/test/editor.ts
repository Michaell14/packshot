import { randomFillSync } from 'node:crypto'
import {
  BRIDGE_PROTOCOL,
  type BridgeRequest,
  type EditorMessage,
  type FileInfo,
  type Project,
  type ServerMessage,
  createProject,
  newNonce,
  packChunk,
  proofOf,
  readPairing,
  runCommand,
  unpackChunk,
} from '@packshot/core'
import { WebSocket } from 'ws'

/** Reads port and code out of a pairing link. */
export function readLink(text: string) {
  return readPairing(/\S+#connect=\S+/.exec(text)![0])!
}

export function openSocket(port: number, headers: Record<string, string> = { origin: 'http://localhost:5173' }) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, { headers })
  const opened = new Promise<boolean>((ok) => {
    socket.once('open', () => ok(true))
    socket.once('error', () => ok(false))
  })
  const closed = new Promise<number>((ok) => socket.once('close', ok))
  return { socket, opened, closed }
}

/** Stands in for the browser: same protocol and commands, pretend pictures. */
export class FakeEditor {
  project: Project = createProject({ name: 'Test' })
  requests: BridgeRequest[] = []
  cancelled: number[] = []
  files: { info: FileInfo; bytes: Buffer }[] = []
  client = ''
  /** Answers instead of the default behaviour. Return undefined to stay silent. */
  answer?: (request: BridgeRequest) => EditorMessage | undefined
  readonly closed: Promise<number>
  private waiting = new Map<number, { request: BridgeRequest; info: FileInfo; parts: Uint8Array[] }>()

  private constructor(
    readonly socket: WebSocket,
    closed: Promise<number>,
  ) {
    this.closed = closed
  }

  static async connect(link: string, token = readLink(link).token): Promise<FakeEditor> {
    const { socket, opened, closed } = openSocket(readLink(link).port)
    await opened
    const editor = new FakeEditor(socket, closed)
    const nonce = newNonce()
    const welcomed = new Promise<void>((ok) => {
      socket.on('message', (data: Buffer, binary: boolean) => {
        if (binary) return editor.chunk(data)
        const message = JSON.parse(data.toString()) as ServerMessage
        if (message.type === 'challenge') void editor.prove(message, token, nonce)
        else if (message.type === 'welcome') {
          editor.client = message.client
          ok()
        } else if (message.type === 'cancel') editor.cancelled.push(message.id)
        else editor.receive(message)
      })
    })
    editor.send({ type: 'hello', protocol: BRIDGE_PROTOCOL, nonce })
    await Promise.race([welcomed, closed])
    return editor
  }

  /** Whether the server showed that it knows the code. */
  trusted = false

  private async prove(challenge: { nonce: string; proof: string }, token: string, nonce: string) {
    this.trusted = challenge.proof === (await proofOf('server', token, challenge.nonce, nonce))
    this.send({ type: 'proof', proof: await proofOf('editor', token, nonce, challenge.nonce) })
  }

  send(message: EditorMessage) {
    this.socket.send(JSON.stringify(message))
  }

  sendFile(id: number, info: FileInfo, bytes: Buffer, chunk = 1000) {
    for (let at = 0; at < bytes.byteLength; at += chunk) this.socket.send(packChunk(id, bytes.subarray(at, at + chunk)))
    this.send({ type: 'result', id, summary: `${info.name} is ready.`, file: info })
  }

  private chunk(data: Buffer) {
    const { id, bytes } = unpackChunk(data)
    const upload = this.waiting.get(id)!
    upload.parts.push(Buffer.from(bytes))
    const all = Buffer.concat(upload.parts)
    if (all.byteLength < upload.info.size) return
    this.waiting.delete(id)
    this.files.push({ info: upload.info, bytes: all })
    const asset = { id: 'media1', kind: 'image' as const, name: upload.info.name, mime: upload.info.mime, src: '', width: 1200, height: 800, duration: 0, bytes: all.byteLength }
    this.project = { ...this.project, assets: [...this.project.assets, asset] }
    const request = upload.request as Extract<BridgeRequest, { op: 'command' }>
    this.handle({ ...request, input: { ...request.input, source: asset.id } })
  }

  private receive(request: BridgeRequest) {
    this.requests.push(request)
    if (request.op === 'command' && request.file)
      this.waiting.set(request.id, { request, info: request.file, parts: [] })
    else this.handle(request)
  }

  handle(request: BridgeRequest) {
    const { id } = request
    if (this.answer) {
      const message = this.answer(request)
      if (message) this.send(message)
      return
    }
    if (request.op !== 'command') {
      const bytes = randomFillSync(Buffer.alloc(5000))
      const mime = request.op === 'video' ? 'video/mp4' : 'image/png'
      this.files.push({ info: { name: request.op, mime, size: bytes.byteLength }, bytes })
      this.send({ type: 'progress', id, value: 0.5, label: 'Rendering' })
      return this.sendFile(id, { name: request.op, mime, size: bytes.byteLength }, bytes)
    }
    try {
      const { project, summary, ids } = runCommand(this.project, request.name, request.input)
      this.project = project
      this.send({ type: 'result', id, summary, ids })
    } catch (error) {
      this.send({ type: 'error', id, message: (error as Error).message })
    }
  }
}
