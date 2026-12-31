import { afterEach, describe, expect, it, vi } from 'vitest'

const pairing = { port: 7421, token: 'a'.repeat(22) }
const channels: BroadcastChannel[] = []

vi.stubGlobal(
  'BroadcastChannel',
  class extends BroadcastChannel {
    constructor(name: string) {
      super(name)
      channels.push(this)
    }
  },
)

/** A tab is a page of its own, with its own copy of every module. `leave` puts it in the background at a time. */
async function tab(name: string) {
  let leave = () => {}
  vi.stubGlobal('addEventListener', (_: string, then: () => void) => (leave = then))
  vi.resetModules()
  const tabs = await import('@/editor/connect/tabs')
  const take = vi.fn()
  tabs.listen({ name: () => name, take })
  return {
    ...tabs,
    take,
    leave: (at: number) => {
      vi.stubGlobal('document', { hidden: true })
      const clock = vi.spyOn(Date, 'now').mockReturnValue(at)
      leave()
      clock.mockRestore()
    },
  }
}

afterEach(() => {
  for (const c of channels.splice(0)) c.close()
})

describe('tabs of the editor', () => {
  it('hands a connection to the tab somebody worked in last', async () => {
    const film = await tab('Launch film')
    const old = await tab('Old draft')
    const opened = await tab('Launch film copy')
    old.leave(1000)
    film.leave(2000)
    const found = await opened.findOther()
    expect(found?.name).toBe('Launch film')
    opened.handTo(found!, pairing)
    await vi.waitFor(() => expect(film.take).toHaveBeenCalledWith(pairing))
    expect(old.take).not.toHaveBeenCalled()
    expect(opened.take).not.toHaveBeenCalled()
  })

  it('finds nobody when it is the only one', async () => {
    const only = await tab('Launch film')
    expect(await only.findOther()).toBeNull()
  })
})
