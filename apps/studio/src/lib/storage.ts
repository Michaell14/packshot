/** localStorage that never throws: private windows and sandboxed frames may forbid it. */
export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(`packshot:${key}`)
    } catch {
      return null
    }
  },
  /** False when it could not be kept. Fine for preferences, which are best effort. */
  set(key: string, value: string): boolean {
    try {
      localStorage.setItem(`packshot:${key}`, value)
      return true
    } catch {
      return false
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(`packshot:${key}`)
    } catch {
      /* Then nothing was stored either. */
    }
  },
  /** Every key that starts with `prefix`. */
  keys(prefix: string): string[] {
    try {
      const own = `packshot:${prefix}`
      return Object.keys(localStorage)
        .filter((k) => k.startsWith(own))
        .map((k) => k.slice('packshot:'.length))
    } catch {
      return []
    }
  },
}
