import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** The package as npm unpacks it, with a viewer of one file in its dist/. */
async function unpacked({ viewer }) {
  const root = await mkdtemp(join(tmpdir(), 'drillgram-viewer-'))
  await cp(new URL('../bin/', import.meta.url), join(root, 'bin'), { recursive: true })
  if (viewer) {
    await mkdir(join(root, 'dist', 'assets'), { recursive: true })
    await writeFile(join(root, 'dist', 'embed.js'), '// embed')
    await writeFile(join(root, 'dist', 'assets', 'viewer.js'), '// viewer')
  }
  return root
}

test('copies the viewer into the folder it is given', async () => {
  const root = await unpacked({ viewer: true })
  const site = join(root, 'public', 'drillgram')
  const { stdout } = await run(process.execPath, [join(root, 'bin', 'drillgram-viewer.mjs'), site])
  assert.equal(await readFile(join(site, 'embed.js'), 'utf8'), '// embed')
  assert.equal(await readFile(join(site, 'assets', 'viewer.js'), 'utf8'), '// viewer')
  assert.match(stdout, /embed\.js/)
})

test('says how it is used without a folder, and that a viewer is missing', async () => {
  const root = await unpacked({ viewer: false })
  const cli = join(root, 'bin', 'drillgram-viewer.mjs')
  await assert.rejects(run(process.execPath, [cli]), (failure) => failure.code === 2 && /Usage/.test(failure.stderr))
  await assert.rejects(run(process.execPath, [cli, join(root, 'out')]), (failure) => failure.code === 1 && /no viewer/.test(failure.stderr))
})
