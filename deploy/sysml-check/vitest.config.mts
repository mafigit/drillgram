// Runs read.check.ts in the app's image of the check (apps/web/e2e/Dockerfile), started from
// apps/web by deploy/sysml-check/check: the official examples are no files of the repository, so
// this is no test of `pnpm test`. Imports nothing: vitest is apps/web's, found from there.
export default {
  test: {
    root: new URL('.', import.meta.url).pathname,
    include: ['read.check.ts'],
    testTimeout: 600_000,
  },
}
