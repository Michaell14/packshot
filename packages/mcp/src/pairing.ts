import { createHash, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

const LOOPBACK = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

/** Compares digests, so neither content nor length leaks through timing. */
export function sameToken(a: string, b: string): boolean {
  const digest = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(digest(a), digest(b))
}

/**
 * Any web page can try to open a socket to localhost, so everything is
 * refused unless a browser says it comes from the editor. Checking `Host` as
 * well stops pages that point their own domain at 127.0.0.1.
 */
export function trusted(req: IncomingMessage, port: number, origins: readonly string[]): boolean {
  const { origin, host } = req.headers
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false
  return typeof origin === 'string' && (origins.includes(origin) || LOOPBACK.test(origin))
}
