import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { techIcons } from '../../apps/web/tech-icons.vite.ts'

/** The specs of what the full and the small build of the core both answer (`loadBuild` in js/__tests__/builds.ts). */
const BOTH = ['differential', 'earlierVersions', 'groups', 'historiesBeside', 'history', 'landscapes', 'logBeside', 'navigate', 'property', 'ratchet', 'withoutChange', 'words', 'workspaceLog', 'workspaceLogReference', 'workspaceLogScenarios', 'workspaceLogShown']

export default defineConfig({
  // The session specs run apps/web's agent tools, which search the app's own icons (`virtual:tech-icons`).
  plugins: [techIcons()],
  // Its landscapes come from lib/landscapes.ts, which names the core's file by the app's alias.
  resolve: { alias: { '@': fileURLToPath(new URL('../../apps/web/src', import.meta.url)) } },
  test: {
    // The differential check walks a corpus of some 24,000 cases (173 MB of JSON) in one test.
    testTimeout: 120_000,
    projects: [
      { extends: true, test: { name: 'full', include: ['js/**/__tests__/**/*.spec.ts'], env: { DRILLGRAM_CORE_BUILD: 'full' } } },
      { extends: true, test: { name: 'small', include: BOTH.map((name) => `js/__tests__/${name}.spec.ts`), env: { DRILLGRAM_CORE_BUILD: 'small' } } },
    ],
  },
})
