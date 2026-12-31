import { type Plugin, runnerImport } from 'vite'
import type { Page } from './parts'

const SLOT = /<!-- site:([\w-]+) -->/g
const PROJECTS = 'virtual:device-projects'

/**
 * Fills `<!-- site:name -->` in the pages of the website, so everything from the header to the pictures of
 * the gallery is plain HTML when it reaches a browser. What only a script needs of it, the projects of the devices, is
 * a module that loads with the script.
 */
export function sitePages(): Plugin {
  let root = ''
  return {
    name: 'packshot-site',
    configResolved(config) {
      root = config.root
    },
    resolveId: (id) => (id === PROJECTS ? `\0${PROJECTS}` : null),
    async load(id) {
      if (id !== `\0${PROJECTS}`) return null
      const { module } = await runnerImport<typeof import('../shots/line-up')>(`${root}/src/site/shots/line-up.ts`)
      return `export default ${JSON.stringify(module.alone())}`
    },
    transformIndexHtml: {
      order: 'pre',
      async handler(html, { path, server }) {
        if (!html.includes('<!-- site:')) return html
        // Nobody shares a page of the development server, and whoever works on the editor reloads it all the time.
        if (server && path.startsWith('/editor/')) return html
        const name = path.startsWith('/editor/') ? 'editor' : path.startsWith('/templates/') ? 'gallery' : 'landing'
        // Loaded here and not with the config, which Node reads without a bundler and which every page waits for.
        const file = name === 'editor' ? 'social' : 'parts'
        const { module } = await runnerImport<Pick<typeof import('./parts'), 'PARTS'>>(`${root}/src/site/build/${file}.ts`)
        const page: Page = {
          root: name === 'landing' ? './' : '../',
          name,
          title: html.match(/<title>(.+?)<\/title>/)![1],
          description: html.match(/name="description"\s+content="(.+?)"/)![1],
        }
        return html.replaceAll(SLOT, (_, name: string) => {
          if (!module.PARTS[name]) throw new Error(`No part of the site is called "${name}"`)
          return module.PARTS[name](page)
        })
      },
    },
  }
}
