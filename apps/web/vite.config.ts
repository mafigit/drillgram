import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import vueDevTools from 'vite-plugin-vue-devtools'
import { VitePWA } from 'vite-plugin-pwa'
import { techIcons } from './tech-icons.vite.ts'
import { thirdPartyNotices } from './licences.vite.ts'
import { signalling } from './signal.vite.ts'

/** The build that runs without a server (`build:browser`, `dev:browser`). */
const browserOnly = process.env.VITE_BROWSER_ONLY === '1'
/**
 * The viewer (J80, `build:viewer`, `dev:viewer`): `viewer.html` and `embed.js`, files for any
 * static host, under any path: every address is relative, the views are after "#".
 */
const viewer = process.env.VITE_VIEWER === '1'
/**
 * Whether the app opens workspaces on the core in Rust (#119): every build does, and this is the one
 * place that says so. `VITE_CORE_LOG=0` in the environment of a build goes back to the model in
 * TypeScript, which reads and writes the same logs. Not the viewer, which changes nothing; and a unit test
 * asks for the core itself. Vite hands it to the app (`src/lib/coreFlag.ts`).
 */
if (viewer) process.env.VITE_CORE_LOG = '0'
else process.env.VITE_CORE_LOG ||= process.env.VITEST === undefined ? '1' : '0'
/**
 * Which canvas a diagram is on: the one that paints it (components/canvas/whichCanvas.ts, #119), in every build
 * of the app, and this is the one place that says so. `VITE_DISPLAY_CANVAS=0` goes back to Vue Flow, for one
 * release more: `whichCanvas.flow.ts` stands in that file's place, and neither build holds anything of the other.
 * On the one that paints the core moves what is in a hand, in the workspace's log: so without the log on the
 * core it is Vue Flow. The viewer, which moves nothing, has it only where it is asked for (#105).
 */
const painted = viewer ? process.env.VITE_DISPLAY_CANVAS === '1' : process.env.VITE_DISPLAY_CANVAS !== '0' && process.env.VITE_CORE_LOG === '1'
/** What a canvas needs of the core (VITE_CORE_CANVAS): always with the one that is edited by it; with Vue Flow only where it is asked for. */
const edits = painted && !viewer
if (process.env.VITEST === undefined) {
  process.env.VITE_DISPLAY_CANVAS = painted ? '1' : '0'
  if (edits) process.env.VITE_CORE_CANVAS = '1'
  else process.env.VITE_CORE_CANVAS ||= '0'
}
/**
 * The build holds the core (packages/core, its small build): where workspaces open on it, or it runs
 * beside the model (VITE_CORE_BESIDE, #111), and for the tests. In any other,
 * `src/lib/coreFile.none.ts` stands in its place, and packages/core need not be built.
 */
const core = !viewer && (process.env.VITE_CORE_LOG === '1' || process.env.VITE_CORE_BESIDE === '1' || process.env.VITEST !== undefined)
/** It holds the core's canvas build too, and the tests do. In any other `src/lib/canvasFile.none.ts` stands in its file's place. */
const canvas = process.env.VITE_CORE_CANVAS === '1' || process.env.VITEST !== undefined

/** `embed.js` as it is, under that name: a page of somebody else's loads it by its address. */
const embed = (): Plugin => ({
  name: 'drillgram-viewer-embed',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'embed.js', source: readFileSync(new URL('./src/viewer/embed.js', import.meta.url)) })
  },
  // The public folder's `_redirects` are the Cloudflare site's: a host that reads that file
  // (Cloudflare, Netlify, GitLab Pages) would take them for the site the viewer is put in.
  async closeBundle() {
    await rm(new URL('./dist-viewer/_redirects', import.meta.url), { force: true })
  },
  configureServer(server) {
    server.middlewares.use('/embed.js', (_, answer) => {
      answer.setHeader('Content-Type', 'text/javascript')
      answer.end(readFileSync(new URL('./src/viewer/embed.js', import.meta.url)))
    })
  },
})

/**
 * The page's fonts (assets/fonts/, #118) come with the page: the Latin faces of Geist at the three
 * weights every page writes in are asked for beside its scripts, not once its first text is laid
 * out, so the app's first texts are drawn and measured in them, not in a stand-in that is swapped
 * a moment later (labelSize.ts and the cards measure again when a face comes, but a text that
 * moves is a jump). The other faces load when a text needs them.
 */
const PRELOADED_FONTS = /\/assets\/fonts\/geist-latin-(400|500|600)\.woff2$/
const fontPreload = (): Plugin => {
  let base = '/'
  return {
    name: 'drillgram-font-preload',
    apply: 'build',
    configResolved(config) {
      base = config.base
    },
    transformIndexHtml: {
      order: 'post',
      handler(_, { bundle }) {
        return Object.values(bundle ?? {})
          .filter((output) => output.type === 'asset' && (output.originalFileNames ?? []).some((name) => PRELOADED_FONTS.test(`/${name}`)))
          .map((font) => ({ tag: 'link', attrs: { rel: 'preload', href: `${base}${font.fileName}`, as: 'font', type: 'font/woff2', crossorigin: '' }, injectTo: 'head' as const }))
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue({
      // GitHub's markdown-toolbar-element (components/MarkdownField.vue): custom elements, not Vue's.
      template: { compilerOptions: { isCustomElement: (tag) => tag === 'markdown-toolbar' || tag.startsWith('md-') } },
    }),
    tailwindcss(),
    vueDevTools(),
    techIcons(),
    fontPreload(),
    // THIRD-PARTY-NOTICES.txt: the licences of the packages in the build.
    thirdPartyNotices(),
    // Shared sessions need a meeting point for browsers: the Worker on Cloudflare, this here.
    ...(browserOnly ? [signalling()] : []),
    ...(viewer ? [embed()] : []),
    // The viewer is no app to install: no service worker, no manifest.
    !viewer && VitePWA({
      registerType: 'prompt',
      injectRegister: false, // registered by ReloadPrompt.vue via virtual:pwa-register/vue
      workbox: {
        // wasm: the layout engine must work offline too.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm}'],
        // A file past workbox's 2 MiB is left out of the copy and the build fails. The small build
        // of the core, where a build holds it, has a budget below that (packages/core/js/__tests__/small.spec.ts).
        // A page is asked of the site first; the copy answers only when no network does (J138).
        // A proxy in front that signs people in (Envoy with SSO) sees every page load then: its
        // sign-in that ran out is renewed by a link or a reload, as on a site without a copy,
        // and a page is never of an earlier deploy than the server. So the copy does not answer
        // the site's root itself either (precacheAndRoute's directoryIndex).
        // vite-plugin-pwa answers every page from the copy unless told not to.
        navigateFallback: null,
        directoryIndex: '',
        // The icon library is thousands of files: only the icons a diagram shows are kept for
        // offline use, as they are fetched.
        // The core's canvas build is past the 2 MiB: in the copy only where a diagram is edited by it.
        globIgnores: ['tech-icons/**', ...(edits ? [] : ['assets/drillgram_canvas-*.wasm'])],
        ...(edits && { maximumFileSizeToCacheInBytes: 5 * 2 ** 20 }),
        runtimeCaching: [
          {
            // The server's own addresses are not the app's: single sign-on sends the browser
            // there. Nor is a text file of the site (THIRD-PARTY-NOTICES.txt, "About this site").
            urlPattern: ({ request, url }) => request.mode === 'navigate' && !url.pathname.startsWith('/api/') && !url.pathname.endsWith('.txt'),
            handler: 'NetworkOnly',
            options: { precacheFallback: { fallbackURL: 'index.html' } },
          },
          {
            urlPattern: /\/tech-icons\/[a-z0-9-]+\.svg$/,
            handler: 'CacheFirst',
            options: { cacheName: 'tech-icons', expiration: { maxEntries: 600 } },
          },
        ],
      },
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'logo.svg'],
      manifest: {
        name: 'Drillgram',
        short_name: 'Drillgram',
        description: 'Architecture diagrams you can drill into',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#1e293b',
        background_color: '#1e293b',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  // The dev server gives out the app; the API is the server's (apps/server), started beside it,
  // and so are the agent's relay (/mcp, the tab's socket under /api) and the rooms of shared
  // sessions (/signal). The app without a server (`dev:browser`, `build:browser`) asks nobody.
  server: browserOnly
    ? {}
    : {
        proxy: Object.fromEntries(
          ['/api', '/mcp', '/signal'].map((path) => [path, { target: process.env.DRILLGRAM_API ?? 'http://localhost:8080', ws: true }]),
        ),
      },
  // Without a server the site says who runs it: the imprint and the privacy policy are pages
  // of that build alone. Who runs a server for others says their own.
  base: viewer ? './' : '/',
  build: {
    // A font is a file of its own, never put inside the stylesheet: the small subsets of the page's
    // fonts (Cyrillic Extended, Symbols 2, 3 KB) would be in every page's CSS, needed or not.
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
    ...(viewer
      ? { rolldownOptions: { input: ['viewer.html'] } }
      : browserOnly
        ? { rolldownOptions: { input: ['index.html', 'imprint.html', 'privacy.html'] } }
        : {}),
  },
  resolve: {
    alias: {
      ...(core ? {} : { '@/lib/coreFile': fileURLToPath(new URL('./src/lib/coreFile.none.ts', import.meta.url)) }),
      ...(canvas ? {} : { '@/lib/canvasFile': fileURLToPath(new URL('./src/lib/canvasFile.none.ts', import.meta.url)) }),
      ...(painted || process.env.VITEST !== undefined ? {} : { '@/components/canvas/whichCanvas': fileURLToPath(new URL('./src/components/canvas/whichCanvas.flow.ts', import.meta.url)) }),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
