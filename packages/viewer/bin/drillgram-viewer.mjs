#!/usr/bin/env node
// Copies the viewer into a folder of your site: npx drillgram-viewer public/drillgram
import { cp, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const target = process.argv[2]
if (!target || target.startsWith('-')) {
  console.error('Usage: drillgram-viewer <folder>\nCopies viewer.html, embed.js and their files into <folder>.')
  process.exit(2)
}
const dist = fileURLToPath(new URL('../dist/', import.meta.url))
try {
  await stat(new URL('../dist/embed.js', import.meta.url))
} catch {
  console.error('drillgram-viewer: this copy of the package has no viewer in it (dist/). Build it first: pnpm run build:package')
  process.exit(1)
}
await cp(dist, target, { recursive: true })
console.log(`The viewer is in ${target}. In a page beside that folder:
  <script src="${basename(target)}/embed.js"></script>
  <div data-drillgram="architecture.json" style="height: 600px"></div>`)
