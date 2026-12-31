/**
 * Every public address and package name of Packshot, in one place.
 *
 * `studio` is trusted: pairing links open there, the MCP server accepts
 * connections from its origin and the browser extension hands captures to it.
 * So it must be an address that this project controls, with a slash at the
 * end. If it is empty, everything keeps to the editor on this computer. The
 * extension has no build step and repeats it in `apps/extension/shared.js`,
 * which a test keeps in step.
 */
export const LINKS = {
  /**
   * Where the code is, without a slash at the end. People build and run what
   * they find there on their own computers, so it must be an address that the
   * project holds. If it is empty, no page links to the source, the guide or
   * the issues. The `package.json` of the root and of `packages/mcp` name it
   * as well, which the same test keeps in step.
   */
  repository: 'https://github.com/Michaell14/packshot',
  studio: 'https://michaell14.github.io/packshot/',
  /** Name of the MCP server on npm. */
  mcp: 'packshot-mcp',
  /**
   * Whether this project has put that package on npm. Until then anybody
   * could register the name, and `npx` with it would run their code on the
   * computer of everyone who copies the command. The website and the editor
   * show how to build the server instead.
   */
  mcpPublished: false,
}

const inRepository = (path: string) => LINKS.repository && LINKS.repository + path

/** What people look for in the repository. All of it is empty as long as that has no address. */
export const sourceLinks = () => ({
  source: inRepository(''),
  guide: inRepository('/blob/main/docs/GUIDE.md'),
  /** How to set up and use the MCP server. */
  tools: inRepository('/blob/main/packages/mcp/README.md'),
  issues: inRepository('/issues'),
})
