// The site of Drillgram's own diagram (J198, https://mafigit.github.io/drillgram/): the viewer as
// `build:viewer` made it, the diagram beside it, and a front page that opens the one with the other.
//   node deploy/pages/site.mjs <folder>
// .github/workflows/pages.yml publishes that folder; J198 opens it.
import { access, cp, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const folder = process.argv[2]
if (!folder) throw new Error('Say the folder to write the site to.')

await mkdir(folder, { recursive: true })
await cp(join(root, 'apps/web/dist-viewer'), folder, { recursive: true })
await cp(join(root, 'docs/diagram/viewer.json'), join(folder, 'diagram.json'))
await cp(join(root, 'deploy/pages/index.html'), join(folder, 'index.html'))
for (const file of ['LICENSE', 'NOTICE']) await cp(join(root, file), join(folder, file))

// As for the viewer's package: nothing is passed on without the notices its licences ask for.
for (const notice of ['THIRD-PARTY-NOTICES.txt', 'tech-icons/NOTICE.txt']) {
  await access(join(folder, notice)).catch(() => {
    throw new Error(`The viewer's build has no ${notice}: it may not be passed on without it.`)
  })
}
