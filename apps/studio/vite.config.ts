import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { type Plugin, defineConfig } from 'vite'
import { sitePages } from './src/site/build/pages.ts'

const page = (p: string) => resolve(import.meta.dirname, p)

/**
 * The entry of the editor opens the project before it imports the app. This
 * lets the browser fetch both together, instead of finding the app only once
 * the entry has run.
 */
const preloadApp = (): Plugin => ({
  name: 'preload-app',
  transformIndexHtml: {
    order: 'post',
    handler(_html, { bundle = {}, chunk: entry }) {
      const chunks = Object.values(bundle).filter((c) => c.type === 'chunk')
      const app = chunks.find((c) => c.facadeModuleId === page('src/editor/App.tsx'))
      if (!app || entry?.facadeModuleId !== page('editor/index.html')) return
      const seen = new Set<string>()
      const styles = new Set<string>()
      const visit = (fileName: string) => {
        const chunk = chunks.find((c) => c.fileName === fileName)
        if (!chunk || seen.has(fileName)) return
        seen.add(fileName)
        chunk.imports.forEach(visit)
        for (const css of chunk.viteMetadata?.importedCss ?? []) styles.add(css)
      }
      visit(entry.fileName)
      const known = new Set([...seen, ...styles])
      visit(app.fileName)
      const link = (rel: string) => (file: string) => ({
        tag: 'link',
        attrs: { rel, crossorigin: true, href: `../${file}` },
        injectTo: 'head' as const,
      })
      const fresh = (files: Set<string>) => [...files].filter((file) => !known.has(file))
      return [...fresh(seen).map(link('modulepreload')), ...fresh(styles).map(link('stylesheet'))]
    },
  },
})

export default defineConfig(({ mode }) => ({
  // Relative URLs, so a build works on any host and under any path.
  base: './',
  plugins: [react(), preloadApp(), sitePages()],
  resolve: { alias: { '@': page('src') }, dedupe: ['three', 'react', 'react-dom'] },
  // One worker loads the renderer piece by piece, as the page does.
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      // The worker brings the fonts of the renderer once more, under the same names and with the same content.
      checks: { filenameConflict: false },
      output: {
        // Large libraries get a file and a name of their own. They change less often than the app, so they stay cached.
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three[\\/]/ },
            // Playing a video needs only what reads files. Whatever is left over writes them.
            { name: 'mediabunny', test: /mediabunny[\\/].*[\\/](input-format|input|media-sink|decode|source)\.js$/, priority: 1 },
            { name: 'mediabunny-write', test: /node_modules[\\/]mediabunny[\\/].*(?<!index)\.js$/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'data', test: /node_modules[\\/](zod|immer|zustand)[\\/]/ },
            { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/ },
          ],
        },
      },
      input: {
        site: page('index.html'),
        editor: page('editor/index.html'),
        templates: page('templates/index.html'),
        ...(mode === 'harness' ? { harness: page('harness.html') } : {}),
      },
    },
  },
  // Listed up front, because finding one late reloads the page and can load a second copy of three.
  optimizeDeps: {
    entries: ['index.html', 'editor/index.html', 'templates/index.html', 'harness.html', 'src/engine/**/*.ts'],
    include: ['three', 'three/addons/utils/BufferGeometryUtils.js', 'mediabunny', 'fflate'],
  },
  server: { host: '127.0.0.1' },
}))
