import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { LINKS } from '@packshot/core'
import { EditorBridge } from './bridge'
import { VERSION, readConfig } from './config'
import { createServer } from './tools'

/** Standard output belongs to the MCP protocol, so everything for people goes to standard error. */
const log = (line: string) => process.stderr.write(`${LINKS.mcp}: ${line}\n`)

async function main() {
  const config = readConfig()
  const bridge = new EditorBridge(config, () => server.getClientVersion()?.name ?? 'AI tool')
  const server = createServer(VERSION, bridge, config)
  await bridge.listen()
  log(`ready on 127.0.0.1:${bridge.port}. Connect the editor: ${bridge.link}`)

  const stop = () => {
    bridge.close()
    process.exit(0)
  }
  // The client ends a session by closing the pipe. Staying alive would leave the port taken.
  process.stdin.on('end', stop).on('close', stop)
  process.on('SIGINT', stop).on('SIGTERM', stop).on('SIGHUP', stop)
  await server.connect(new StdioServerTransport())
}

main().catch((error: Error) => {
  log(error.message)
  process.exit(1)
})
