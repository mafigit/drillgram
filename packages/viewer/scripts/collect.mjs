// The viewer as the package carries it: the build of apps/web (`build:viewer`), with the
// licence and the notice of the parts that are under other terms (fonts, icons).
import { access, cp, rm } from 'node:fs/promises'

const from = (path) => new URL(`../../../${path}`, import.meta.url)
const dist = new URL('../dist/', import.meta.url)
await rm(dist, { recursive: true, force: true })
await cp(from('apps/web/dist-viewer/'), dist, { recursive: true })
await cp(from('LICENSE'), new URL('LICENSE', dist))
await cp(from('NOTICE'), new URL('NOTICE', dist))

// No package without the notices its licences ask for (apps/web/licences.vite.ts, tech-icons.vite.ts).
for (const notice of ['THIRD-PARTY-NOTICES.txt', 'tech-icons/NOTICE.txt']) {
  await access(new URL(notice, dist)).catch(() => {
    throw new Error(`The viewer's build has no ${notice}: it may not be passed on without it.`)
  })
}
