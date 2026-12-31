import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_EDITOR, LINKS, sourceLinks } from '../src'

const root = join(import.meta.dirname, '../../..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')

/** Files that cannot import the constant and repeat it. */
describe('addresses outside the code', () => {
  it('names the server like its package does', () => {
    expect(JSON.parse(read('packages/mcp/package.json')).name).toBe(LINKS.mcp)
    expect(read('packages/mcp/README.md')).toContain(`npx ${LINKS.mcp}`)
  })

  it('tells nobody to run a package that is not published', () => {
    const commands = read('packages/mcp/README.md').match(/^```\w*\n[^]*?^```$/gm)!.join('\n')
    expect(commands.includes(`npx ${LINKS.mcp}`)).toBe(LINKS.mcpPublished)
  })

  it('says where the source is', () => {
    for (const file of ['package.json', 'packages/mcp/package.json'])
      expect(JSON.parse(read(file)).repository?.url ?? '').toBe(LINKS.repository && `git+${LINKS.repository}.git`)
  })

  it('sends captures of the extension to the published studio', () => {
    const web = /web: '(.*)'/.exec(read('apps/extension/shared.js'))![1]
    expect(web).toBe(LINKS.studio && DEFAULT_EDITOR)
  })

  it('says which editor the server opens', () => {
    expect(read('packages/mcp/README.md')).toContain(`| \`PACKSHOT_EDITOR\` | \`${DEFAULT_EDITOR}\` |`)
  })
})

describe('what people look for in the repository', () => {
  const { repository } = LINKS
  afterEach(() => {
    LINKS.repository = repository
  })

  it('is linked nowhere before the repository has an address', () => {
    LINKS.repository = ''
    expect(Object.values(sourceLinks()).filter(Boolean)).toEqual([])
  })

  it('is there', () => {
    LINKS.repository = 'https://code.example/packshot'
    const files = Object.values(sourceLinks()).flatMap((link) => link.split('/blob/main/').slice(1))
    expect(files).toHaveLength(2)
    for (const file of files) expect(read(file)).toMatch(/^# /)
  })
})
