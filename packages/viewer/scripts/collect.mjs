// The viewer as the package carries it: the build of apps/web (`build:viewer`), with the
// licence and the notice of the parts that are under other terms (fonts, icons).
import { cp, rm } from 'node:fs/promises'

const from = (path) => new URL(`../../../${path}`, import.meta.url)
const dist = new URL('../dist/', import.meta.url)
await rm(dist, { recursive: true, force: true })
await cp(from('apps/web/dist-viewer/'), dist, { recursive: true })
await cp(from('LICENSE'), new URL('LICENSE', dist))
await cp(from('NOTICE'), new URL('NOTICE', dist))
