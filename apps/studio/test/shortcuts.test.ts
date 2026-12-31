import { expect, it, vi } from 'vitest'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
const listens = { addEventListener: () => {} }
vi.stubGlobal('document', { ...listens, documentElement: listens })
vi.stubGlobal('window', listens)
vi.stubGlobal('navigator', { platform: 'Win32' })

const { busy } = await import('@/editor/shortcuts')

/** As much of an element as is asked for: whether it, or something around it, fits one of the parts of a selector. */
const on = (...fits: string[]) =>
  ({
    matches: (selector: string) => fits.includes(selector),
    closest: (selector: string) => (selector.split(',').some((part) => fits.includes(part.trim())) ? {} : null),
  }) as unknown as EventTarget

it('leaves a slider its own keys, and nothing else', () => {
  const grip = on('[role=slider]')
  for (const key of ['arrows', 'home', 'end', 'pageup', 'pagedown']) expect(busy(grip, key)).toBe(true)
  for (const key of ['mod+z', 'mod+shift+z', ' ', 'd', '2', 'delete', 'mod+s']) expect(busy(grip, key)).toBe(false)
})

it('keeps out of fields, menus and dialogs', () => {
  for (const place of [['textarea'], ['[role=menu]'], ['[role=dialog]', '[data-dialog]']])
    for (const key of ['mod+z', 'd', 'arrows']) expect(busy(on(...place), key)).toBe(true)
  expect(busy(null, 'mod+z')).toBe(false)
})
