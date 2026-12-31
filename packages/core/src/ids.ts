const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/** Short, URL-safe, collision-resistant enough for ids inside one project. */
export function createId(prefix = ''): string {
  const bytes = new Uint8Array(8)
  globalThis.crypto.getRandomValues(bytes)
  let out = ''
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length]
  return prefix ? `${prefix}_${out}` : out
}
