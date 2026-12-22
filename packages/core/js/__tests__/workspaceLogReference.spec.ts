// apps/web's own spec of `WorkspaceLog`, every case of it as it is, on the core's log (#120): where
// that file takes the class from its module, it is given js/workspaceLog.ts's.
import { readFile } from 'node:fs/promises'
import { vi } from 'vitest'

vi.mock('../../../../apps/web/src/lib/workspaceLog', async (original) => {
  const { loadCore } = await import('../index')
  const { WorkspaceLog } = await import('../workspaceLog')
  const core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  type Deps = Parameters<typeof WorkspaceLog.open>[1]
  return { ...(await original<object>()), WorkspaceLog: { open: (deps: Deps) => WorkspaceLog.open(core, deps) } }
})

await import('../../../../apps/web/src/lib/__tests__/workspaceLog.spec')
