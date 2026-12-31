import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadMedia } from '../src/media'
import { createOutput } from '../src/output'

/** Paths follow the rules of Windows, and every one that reaches the disk is written down. */
const touched = vi.hoisted((): string[] => [])
vi.mock('node:path', async (load) => (await load<typeof import('node:path')>()).win32)
vi.mock('node:fs/promises', () => {
  const missing = async (path: string) => {
    touched.push(path)
    throw Object.assign(new Error('Missing'), { code: 'ENOENT' })
  }
  const realpath = async (path: string) => void touched.push(path) ?? path
  return { stat: missing, open: missing, mkdir: missing, realpath }
})

const WORK = 'C:\\work'

beforeEach(() => void touched.splice(0))

describe('network paths on Windows', () => {
  const foreign = [
    '\\\\evil.example\\share\\a.png',
    '//evil.example/share/a.png',
    '\\\\?\\UNC\\evil.example\\share\\a.png',
    '\\\\wsl$\\..\\evil.example\\a.png',
    '\\\\wsl.localhost.evil.example\\share\\a.png',
  ]

  it.each(foreign)('does not touch %s', async (path) => {
    await expect(loadMedia(path, ['image'], WORK)).rejects.toThrow('is on another computer')
    expect(touched).toEqual([])
    await expect(createOutput(WORK, path, ['.png'])).rejects.toThrow('is on another computer')
    expect(touched).toEqual([WORK])
  })

  it('does not leave a network folder the person works in', async () => {
    const team = '\\\\nas\\team\\work'
    await expect(loadMedia('.\\a.png', ['image'], team)).rejects.toThrow('no readable file')
    expect(touched).toEqual([`${team}\\a.png`])
    await expect(loadMedia('..\\..\\..\\other\\a.png', ['image'], team)).rejects.toThrow('is on another computer')
  })

  it.each(['\\\\wsl.localhost\\Ubuntu\\home\\me\\a.png', '\\\\wsl$\\Ubuntu\\a.png', 'Z:\\shots\\a.png'])(
    'reads %s',
    async (path) => {
      await expect(loadMedia(path, ['image'], WORK)).rejects.toThrow('no readable file')
      expect(touched).toEqual([path])
    },
  )
})
