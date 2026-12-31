import { type LookupAddress, type LookupOptions, lookup } from 'node:dns'
import type { IncomingMessage } from 'node:http'
import { get } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { basename } from 'node:path'

/**
 * Downloads media for the editor. The browser could not: most image hosts do
 * not send CORS headers. Because an AI picks the address, private networks
 * are out of reach.
 */

const REDIRECTS = 5
/** Silence on the line before a server is given up. */
const SILENCE = 30_000
/** Enough for a gigabyte at 15 Mbit/s. Without it, a server that sends a byte now and then would never be done. */
const LONGEST = 10 * 60_000

const reserved = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const)
  reserved.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [
  // This computer, nothing at all, and the old way to write an IPv4 address in an IPv6 one.
  ['::', 96],
  // Ways through a translator or a tunnel to an IPv4 address, which may be a private one.
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const)
  reserved.addSubnet(net, bits, 'ipv6')

/** IPv4 addresses mapped into IPv6 are matched by the IPv4 rules. */
export const isPrivate = (address: string) => reserved.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')

/** This computer has no way to the address. The browser may have one, for example through a proxy. */
export class UnreachableError extends Error {}

const NO_ROUTE = /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT)$/
/** Companies that look into traffic sign it themselves. Their browsers know that signature, and Node does not. */
const UNKNOWN_SIGNATURE =
  /^(SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_GET_ISSUER_CERT|UNABLE_TO_GET_ISSUER_CERT_LOCALLY|UNABLE_TO_VERIFY_LEAF_SIGNATURE)$/

const refused = (host: string) => new Error(`${host} is on a private network, and only public addresses can be used. Save the file to disk and pass its path`)

/** Checked while connecting, so a name cannot resolve to something else a moment later. */
function publicLookup(
  host: string,
  options: LookupOptions,
  done: (error: Error | null, address: string | LookupAddress[], family?: number) => void,
) {
  lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error, [])
    if (found.some((a) => isPrivate(a.address))) return done(refused(host), [])
    if (options.all) done(null, found)
    else done(null, found[0].address, found[0].family)
  })
}

function request(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) && isPrivate(host)) throw refused(host)
  const headers = { accept: 'image/*,video/*,audio/*' }
  return new Promise((ok, fail) => {
    const req = get(url, { lookup: publicLookup, timeout: SILENCE, headers, signal }, ok)
    req.on('timeout', () => req.destroy(new Error('it took too long to answer')))
    req.on('error', fail)
  })
}

/** What to call the file behind an address. A lone % is allowed there and stands for itself. */
function nameOf({ pathname, hostname }: URL): string {
  const name = basename(pathname)
  try {
    return decodeURIComponent(name) || hostname
  } catch {
    return name
  }
}

export interface Download {
  name: string
  /** Bytes the server announced, 0 when it did not say. */
  announced: number
  /** Leaving the loop over it ends the download. */
  body: AsyncIterable<Buffer>
}

/** Resolves once the server starts to send, so the caller can stop as soon as the content is not what it needs. */
export async function download(source: string, cancel?: AbortSignal): Promise<Download> {
  const limit = AbortSignal.timeout(LONGEST)
  const signal = cancel ? AbortSignal.any([cancel, limit]) : limit
  const explain = ({ message, code = '' }: NodeJS.ErrnoException) => {
    if (cancel?.aborted) return new Error('Cancelled.')
    const reason = limit.aborted ? `it was not done after ${LONGEST / 60_000} minutes` : message
    const Failure = (NO_ROUTE.test(code) || UNKNOWN_SIGNATURE.test(code)) && !limit.aborted ? UnreachableError : Error
    return new Failure(`Could not download ${source}: ${reason}.`)
  }
  async function* received(res: IncomingMessage) {
    try {
      yield* res as AsyncIterable<Buffer>
    } catch (error) {
      throw explain(error as Error)
    }
  }
  let url = new URL(source)
  try {
    for (let hop = 0; hop <= REDIRECTS; hop++) {
      if (url.protocol !== 'https:') throw new Error('only https addresses are supported')
      const res = await request(url, signal)
      const status = res.statusCode ?? 0
      if (status === 200)
        return { name: nameOf(url), announced: Number(res.headers['content-length'] ?? 0), body: received(res) }
      res.destroy()
      if (status < 300 || status >= 400 || !res.headers.location) throw new Error(`the server answered ${status}`)
      url = new URL(res.headers.location, url)
    }
    throw new Error('it redirects too many times')
  } catch (error) {
    throw explain(error as Error)
  }
}
