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
      async handler(html, { path }) {
        if (!html.includes('<!-- site:')) return html
        // Loaded here and not with the config, which Node reads without a bundler and which every page waits for.
        const { module } = await runnerImport<typeof import('./parts')>(`${root}/src/site/build/parts.ts`)
        const gallery = path.startsWith('/templates/')
        const page: Page = {
          root: gallery ? '../' : './',
          name: gallery ? 'gallery' : 'landing',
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
