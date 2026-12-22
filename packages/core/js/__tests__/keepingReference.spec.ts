// apps/web's own specs of what keeps workspaces without a server, every case as it is, on the core
// (#120): `browserServer` and `folderServer` with the tables the server's tests play too
// (log.json, home.json), the outbox, and the lists of Home. Where those files take a function from
// its module, they are given js/keeping.ts's.
import { readFile } from 'node:fs/promises'
import { describe, vi } from 'vitest'
import { Stored } from './sideBySide'

vi.mock('../../../../apps/web/src/lib/browserServer', async (original) => {
  const { loadCore } = await import('../index')
  const { browserServer } = await import('../keeping')
  const core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  type Keep = Parameters<typeof browserServer>
  return { ...(await original<object>()), browserServer: (storage?: Keep[1], keep?: Keep[2]) => browserServer(core, storage, keep ?? (() => {})) }
})
vi.mock('../../../../apps/web/src/lib/folderServer', async (original) => {
  const { loadCore } = await import('../index')
  const { folderServer } = await import('../keeping')
  const core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  type Keep = Parameters<typeof folderServer>
  return { ...(await original<object>()), folderServer: (folder: Keep[1], storage: Keep[2], locks: Keep[3]) => folderServer(core, folder, storage, locks) }
})
vi.mock('../../../../apps/web/src/lib/outbox', async (original) => {
  const { loadCore } = await import('../index')
  const { storedOutbox } = await import('../keeping')
  const core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  return { ...(await original<object>()), storedOutbox: (id: string, storage?: Storage) => storedOutbox(core, id, storage) }
})
vi.mock('../../../../apps/web/src/lib/homeLists', async (original) => {
  const { loadCore } = await import('../index')
  const { homeLists } = await import('../keeping')
  const core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  return { ...(await original<object>()), ...homeLists(core) }
})

vi.stubGlobal('localStorage', new Stored())
vi.stubGlobal('window', globalThis)

describe('browserServer.spec.ts', async () => void (await import('../../../../apps/web/src/lib/__tests__/browserServer.spec')))
describe('folderServer.spec.ts', async () => void (await import('../../../../apps/web/src/lib/__tests__/folderServer.spec')))
describe('homeScenarios.spec.ts', async () => void (await import('../../../../apps/web/src/lib/__tests__/homeScenarios.spec')))
describe('homeLists.spec.ts', async () => void (await import('../../../../apps/web/src/lib/__tests__/homeLists.spec')))
describe('outbox.spec.ts', async () => void (await import('../../../../apps/web/src/lib/__tests__/outbox.spec')))
describe('logScenarios.spec.ts', async () => void (await import('../../../../apps/web/src/lib/__tests__/logScenarios.spec')))
