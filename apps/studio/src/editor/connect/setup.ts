import { DEFAULT_EDITOR, LINKS, sourceLinks } from '@packshot/core'
import { siteRoot } from '@/lib/paths'

export type ToolId = 'claude-code' | 'claude-desktop' | 'cursor' | 'other'

export interface Setup {
  id: ToolId
  name: string
  /** Where the text below goes. */
  hint: string
  config: string
}

/** The server links back to the published editor. Any other copy, such as a self-hosted one, has to name itself. */
const here = `${siteRoot}editor/`
const env = here === DEFAULT_EDITOR ? undefined : { PACKSHOT_EDITOR: here }

/** Where the server is after a build, in a copy that everybody keeps somewhere else. `packages/mcp/README.md` says the same. */
const BUILT = '/path/to/packshot/packages/mcp/dist/index.js'

/** Whether the server has to be built before any of this works. */
export const BUILD_FIRST = !LINKS.mcpPublished
const { tools } = sourceLinks()
/** Empty as long as the repository has no address. Then people only find it in their own copy. */
export const HOW_TO_BUILD = tools && `${tools}#set-up`

const start = BUILD_FIRST ? { command: 'node', args: [BUILT] } : { command: 'npx', args: ['-y', LINKS.mcp] }

const json = JSON.stringify({ mcpServers: { packshot: { ...start, ...(env && { env }) } } }, null, 2)
  // Short lists read better on one line.
  .replace(/\[\s+(.*?)\s+\]/s, (_, list: string) => `[${list.replace(/\s+/g, ' ')}]`)

export const SETUPS: Setup[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    hint: 'Run this in a terminal.',
    config: `claude mcp add --scope user packshot ${env ? `-e PACKSHOT_EDITOR=${here} ` : ''}-- ${BUILD_FIRST ? `node ${BUILT}` : `npx ${LINKS.mcp}`}`,
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    hint: 'Open Settings, Developer, Edit config. Add this, then restart Claude.',
    config: json,
  },
  { id: 'cursor', name: 'Cursor', hint: 'Add this to ~/.cursor/mcp.json.', config: json },
  { id: 'other', name: 'Other', hint: 'Works with any MCP client that starts local servers.', config: json },
]

export const EXAMPLE = 'Put this screenshot on an iPhone and light it like a product photo.'
