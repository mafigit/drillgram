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
        // The core in Rust is past workbox's 2 MiB since its scene (2.2 MB, #116), and grows with
        // the text layout's fonts; a file past this is left out of the copy and the build fails.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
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
        globIgnores: ['tech-icons/**'],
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
  build: viewer
    ? { rolldownOptions: { input: ['viewer.html'] } }
    : browserOnly
      ? { rolldownOptions: { input: ['index.html', 'imprint.html', 'privacy.html'] } }
      : {},
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
