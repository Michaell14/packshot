import { type RequestListener, type ServerResponse, createServer } from 'node:http'
import type { RequestOptions } from 'node:https'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UnreachableError, isPrivate } from '../src/download'
import { loadMedia } from '../src/media'

const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(8000, 7)])

/** Every public address leads to a server of this test. */
const port = vi.hoisted(() => ({ current: 0 }))
/** What goes wrong before an answer, by its code. */
const trouble = vi.hoisted(() => ({ code: '' }))
vi.mock('node:https', async () => {
  const { get } = await import('node:http')
  return {
    get: (url: URL, { lookup: _, ...options }: RequestOptions, done: () => void) => {
      const request = get(`http://127.0.0.1:${port.current}${url.pathname}`, options, done)
      if (trouble.code) request.destroy(Object.assign(new Error('no way'), { code: trouble.code }))
      return request
    },
  }
})

const cleanup: (() => unknown)[] = []
afterEach(async () => {
  for (const undo of cleanup.splice(0)) await undo()
})

async function serve(answer: RequestListener) {
  const server = createServer(answer).listen(0, '127.0.0.1')
  await new Promise((ok) => server.once('listening', ok))
  port.current = (server.address() as AddressInfo).port
  cleanup.push(() => server.closeAllConnections(), () => server.close())
}

const hungUp = (res: ServerResponse) => new Promise((ok) => res.once('close', () => ok(!res.writableFinished)))

async function read(file: Awaited<ReturnType<typeof loadMedia>>) {
  const parts: Uint8Array[] = []
  for await (const part of file!.read()) parts.push(part)
  return Buffer.concat(parts)
}

describe('downloads', () => {
  it.each([
    ['nothing at all', '::'],
    ['this computer', '::1'],
    ['an IPv4 address in its old form', '::192.168.1.1'],
    ['a mapped IPv4 address', '::ffff:192.168.1.1'],
    ['a translator', '64:ff9b::c0a8:101'],
    ['a translator of the local network', '64:ff9b:1::c0a8:101'],
    ['a 6to4 tunnel', '2002:c0a8:101::1'],
    ['a unique local address', 'fd12::1'],
    ['a link-local address', 'fe80::1'],
    ['a site-local address', 'fec0::1'],
  ])('stay away from %s', (_, address) => expect(isPrivate(address)).toBe(true))

  it.each(['93.184.216.34', '2606:4700::1111', '2a00:1450:4001:81b::200e', '::ffff:93.184.216.34'])('may use %s', (address) =>
    expect(isPrivate(address)).toBe(false),
  )

  it.each([
    ['ENOTFOUND', true],
    ['SELF_SIGNED_CERT_IN_CHAIN', true],
    ['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', true],
    ['CERT_HAS_EXPIRED', false],
  ])('after %s the browser may try: %s', async (code, may) => {
    await serve((_, res) => res.end(PNG))
    trouble.code = code
    cleanup.push(() => (trouble.code = ''))
    const error = await loadMedia('https://example.com/a.png', ['image'], '/').catch((e) => e)
    expect(error.message).toContain('Could not download https://example.com/a.png: no way.')
    expect(error instanceof UnreachableError).toBe(may)
  })

  it('names the file after its address, percent signs included', async () => {
    await serve((_, res) => res.end(PNG))
    const file = await loadMedia('https://example.com/sale/100%-off.png', ['image'], '/')
    expect(file).toMatchObject({ name: '100%-off.png', kind: 'image', mime: 'image/png', size: PNG.length })
    expect((await read(file)).equals(PNG)).toBe(true)
  })

  it('stops as soon as the content is not media', async () => {
    let gone: Promise<unknown>
    await serve((_, res) => {
      gone = hungUp(res)
      res.write(Buffer.alloc(8000, 'text '))
    })
    await expect(loadMedia('https://example.com/a.png', ['image'], '/')).rejects.toThrow('does not contain media')
    expect(await gone!).toBe(true)
  })

  it('refuses what the server says is too large without waiting for it', async () => {
    await serve((_, res) => {
      res.writeHead(200, { 'content-length': 200 * 1024 * 1024 })
      res.write(PNG)
    })
    await expect(loadMedia('https://example.com/a.png', ['image', 'video'], '/')).rejects.toThrow('larger than 100 MB')
  })

  it.each([
    ['before the answer', () => {}],
    ['in the middle', (res: ServerResponse) => void res.write(PNG)],
  ])('ends when the call is cancelled %s', async (_, answer) => {
    const abort = new AbortController()
    let gone: Promise<unknown>
    await serve((_, res) => {
      gone = hungUp(res)
      answer(res)
      setTimeout(() => abort.abort(), 50)
    })
    await expect(loadMedia('https://example.com/a.png', ['image'], '/', abort.signal)).rejects.toThrow('Cancelled.')
    expect(await gone!).toBe(true)
  })

  it('does not wait forever for a server that only trickles', async () => {
    const late = new AbortController()
    vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(late.signal)
    await serve((_, res) => {
      res.write(PNG)
      setTimeout(() => late.abort(), 50)
    })
    await expect(loadMedia('https://example.com/a.png', ['image'], '/')).rejects.toThrow('not done after 10 minutes')
  })
})

describe('data URLs', () => {
  it('takes a percent sign that is no escape as it is', async () => {
    const svg = '<svg width="100%" fill="#fff"><text>Größe</text></svg>'
    for (const body of [svg, encodeURIComponent(svg), svg.replaceAll('#', '%23')])
      expect((await read(await loadMedia(`data:image/svg+xml;utf8,${body}`, ['image'], '/'))).toString()).toBe(svg)
  })

  it('reads escaped bytes that are no text', async () => {
    const escaped = [...PNG].map((b) => `%${b.toString(16).padStart(2, '0')}`).join('')
    expect((await read(await loadMedia(`data:image/png,${escaped}`, ['image'], '/'))).equals(PNG)).toBe(true)
    const base64 = encodeURIComponent(PNG.toString('base64'))
    expect((await read(await loadMedia(`data:image/png;base64,${base64}`, ['image'], '/'))).equals(PNG)).toBe(true)
  })
})

describe('sound', () => {
  const voice = `data:audio/mp4;base64,${Buffer.from('\0\0\0\x18ftypmp42\0\0\0\0isommp42').toString('base64')}`

  it('is believed to be sound in a container that is usually film', async () => {
    expect(await loadMedia(voice, ['audio'], '/')).toMatchObject({ kind: 'audio', mime: 'audio/mp4' })
    await expect(loadMedia(voice, ['image'], '/')).rejects.toThrow('is video, this needs image')
  })
})
