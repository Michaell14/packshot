/** Keeps the most recently used entries and disposes the rest. */
export class Cache<T extends { dispose(): void }> {
  private entries = new Map<string, T>()

  constructor(private limit: number) {}

  get(key: string, make: () => T): T {
    let entry = this.entries.get(key)
    if (entry) this.entries.delete(key)
    else entry = make()
    // A Map iterates in insertion order, so re-inserting marks the entry as fresh.
    this.entries.set(key, entry)
    if (this.entries.size > this.limit) {
      const [oldest, stale] = this.entries.entries().next().value!
      stale.dispose()
      this.entries.delete(oldest)
    }
    return entry
  }

  dispose() {
    for (const e of this.entries.values()) e.dispose()
    this.entries.clear()
  }
}
