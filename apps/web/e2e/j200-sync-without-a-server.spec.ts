import { readFile } from 'node:fs/promises'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { askGit, gitHost, HOSTS, keptIn, untilNoted } from './support/gitHosts.ts'
import type { Host } from './support/gitHosts.ts'

// J200 A workspace kept in GitHub or GitLab without a server: docs/journeys.md#j200-a-workspace-kept-on-github-or-gitlab-without-a-server
//
// The hosts are stand-ins on this machine (support/gitHosts.ts). The last test goes through "Sync with git…"; the
// others ask the app what the dialog asks.

const FILE = 'my-workspace.drillgram.json'
const TOKEN = 'pat-of-this-journey'
const [SECOND, MINUTE] = [1000, 60_000]

type LogFile = { version: number; name: string; entries: { id: string; type: string; at: string; event?: { type: string; [field: string]: unknown } }[] }
type Stands = { git: { connected: boolean; syncing: boolean; commit: string; error: { code: string; message: string } | null } | null }

const fileOf = ({ repository }: Host) => JSON.parse(repository.read(FILE)!) as LogFile
const drawn = (host: Host) => fileOf(host).entries.flatMap(({ event }) => (event?.type === 'objectAdded' ? [event.name] : []))
/** Somebody without Drillgram adds entries at the end of the file's log. */
function commit({ repository }: Host, ...events: { type: string; [field: string]: unknown }[]): void {
  const file = JSON.parse(repository.read(FILE)!) as LogFile
  const more = events.map((event, i) => ({ id: `ben-${file.entries.length + i}`, type: 'change', at: '2026-01-01T10:00:00.000Z', event }))
  repository.commit(FILE, JSON.stringify({ ...file, entries: [...file.entries, ...more] }))
}

const place = ({ repository }: Host) => ({ repository: repository.address, branch: 'main', file: FILE, token: TOKEN })

/** Connects the open workspace with the repository. */
async function connect(editor: DiagramEditor, host: Host): Promise<void> {
  host.repository.tokens.clear()
  host.repository.tokens.set(TOKEN, 'write')
  expect((await askGit(editor.page, 'PUT', '', place(host))).status).toBe(200)
  const { data } = await askGit(editor.page, 'POST', 'sync')
  expect((data as Stands).git).toMatchObject({ connected: true, error: null })
}

for (const name of Object.keys(HOSTS) as (keyof typeof HOSTS)[]) {
  test(`J200 On ${name} a change goes out as a commit, a commit comes in as a change, and what does not fit is told and kept`, async ({ page, context, editor, consoleErrors }) => {
    const host = await gitHost(context, name)
    const loaded: string[] = []
    page.on('request', (request) => loaded.push(request.url()))
    await editor.open()
    await editor.addElement('Software System', 'Online Shop')
    await editor.addElement('Person', 'Customer')
    await editor.waitUntilSaved()

    // 1. Nothing of it is loaded, and nobody asked, before somebody wants it.
    expect(loaded.filter((url) => /gitStart|gitSync|drillgram_together/.test(url))).toEqual([])
    expect(host.repository.seen).toEqual([])
    host.repository.tokens.clear()
    expect(await askGit(page, 'PUT', '', place(host))).toMatchObject({ status: 400, data: { field: 'token' } })
    expect(host.repository.writes()).toEqual([])
    await connect(editor, host)
    expect(fileOf(host)).toMatchObject({ version: 2, name: 'My workspace' })
    expect(drawn(host)).toEqual(['Online Shop', 'Customer'])
    expect(host.repository.tip()).toMatchObject({ message: 'Add My workspace', author: { name: 'Drillgram', email: 'drillgram@noreply.invalid' } })

    // 2. Half a minute after the last change it goes out by itself.
    await editor.addElement('Software System', 'Mail')
    await untilNoted(page, 'waits')
    await page.clock.fastForward(31 * SECOND)
    await expect.poll(() => drawn(host)).toEqual(['Online Shop', 'Customer', 'Mail'])

    // 3. What Ben commits shows in the page that is open, without a reload.
    commit(host, { type: 'objectAdded', view: 'landscape', kind: 'softwareSystem', name: 'Payments' })
    await untilNoted(page, 'synced')
    await page.clock.fastForward(5 * MINUTE + SECOND)
    await expect(editor.element('Payments')).toBeVisible()
    expect(await askGit(page, 'GET', 'notices')).toEqual({ status: 200, data: [] })

    // 4. He deletes a card while she gives it another name.
    commit(host, { type: 'objectsRemoved', objects: ['OnlineShop'] })
    await editor.rename('Online Shop', 'Web Shop')
    await untilNoted(page, 'waits')
    await page.clock.fastForward(31 * SECOND)
    await expect(editor.element('Web Shop')).toHaveCount(0)
    await expect(editor.element('Payments')).toBeVisible()
    // Nobody pressed anything: a card says so by itself.
    const card = page.getByRole('list', { name: 'From git' })
    await expect(card).toContainText('1 change was left out')
    await expect(card.getByRole('button', { name: 'Open as a workspace' })).toBeVisible()
    const { data } = await askGit(page, 'GET', 'notices')
    expect(data).toMatchObject([{ file: 'kept', notice: { title: '1 change was left out', leftOut: [{ says: expect.stringContaining('Web Shop') }] } }])
    const [{ id }] = data as [{ id: string }]
    expect(JSON.stringify((await askGit(page, 'GET', `notices/${id}/file`)).data)).toContain('Web Shop')

    // After a reload all of it is there, and it goes on.
    await page.reload()
    await expect(editor.element('Payments')).toBeVisible()
    await editor.addElement('Person', 'Clerk')
    await untilNoted(page, 'waits')
    await page.clock.fastForward(31 * SECOND)
    await expect.poll(() => drawn(host)).toContain('Clerk')
    expect((await askGit(page, 'GET', 'notices')).data).toHaveLength(1)

    // 5. Not before the notice was seen. Disconnected, the file stays, and nothing more is sent; the token is gone.
    expect(await askGit(page, 'DELETE', '', { seen: [] })).toEqual({ status: 409, data: { error: 'A sync left something out that you have not seen yet. Look at it, then disconnect.' } })
    expect((await askGit(page, 'GET', 'notices')).data).toMatchObject([{ id, file: 'kept' }])
    expect((await askGit(page, 'DELETE', '', { seen: [id] })).status).toBe(204)
    expect((await keptIn(page)).tokens).toBe('[]')
    const commits = host.repository.commits().length
    await editor.addElement('Person', 'Guest')
    await editor.waitUntilSaved()
    await page.clock.fastForward(6 * MINUTE)
    expect(host.repository.commits()).toHaveLength(commits)
    // The refused token is what the browser itself says of an answer, not the app.
    expect(consoleErrors.filter((said) => !said.startsWith('Failed to load resource'))).toEqual([])
  })
}

test('J200 A page that is closed while a change is on its way loses nothing and sends nothing twice', async ({ page, context, editor }) => {
  const host = await gitHost(context, 'GitHub')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  await connect(editor, host)
  await editor.addElement('Software System', 'Mail')
  await untilNoted(page, 'waits')

  const { asked, release } = host.hold()
  await page.clock.fastForward(31 * SECOND)
  await asked
  await page.reload()
  release()
  await expect.poll(() => drawn(host)).toEqual(['Online Shop', 'Mail'])
  await expect(editor.element('Mail')).toBeVisible()
  await untilNoted(page, 'synced')
  await page.clock.fastForward(5 * MINUTE + SECOND)
  await expect.poll(async () => ((await askGit(page, 'GET')).data as Stands).git).toMatchObject({ commit: host.repository.tip()!.id, error: null })
  expect(host.repository.commits().filter(({ message }) => message.startsWith('Update'))).toHaveLength(1)
  expect((await askGit(page, 'GET', 'notices')).data).toEqual([])
})

test('J200 An app of before there was git opens what the browser keeps, and a workspace it deletes takes its token with it', async ({ page, context, editor }) => {
  const host = await gitHost(context, 'GitHub')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  /** What such an app does: it opens version 1, or nothing, and knows two stores. */
  const older = (remove?: string) =>
    page.evaluate(async (remove) => {
      const got = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => ((request.onsuccess = () => resolve(request.result)), (request.onerror = () => reject(request.error))))
      const database = await got(indexedDB.open('drillgram', 1))
      const stores = [...database.objectStoreNames]
      if (remove) {
        const transaction = database.transaction(['workspaces', 'log'], 'readwrite')
        await Promise.all([got(transaction.objectStore('workspaces').delete(remove)), got(transaction.objectStore('log').delete(IDBKeyRange.bound([remove, 0], [remove, Infinity])))])
      }
      database.close()
      return { stores, databases: (await indexedDB.databases()).map(({ name, version }) => `${name} ${version}`).filter((name) => /^drillgram(-git)? /.test(name)).sort() }
    }, remove)
  // To look whether there is a repository made nothing for one.
  expect(await older()).toEqual({ stores: ['log', 'workspaces'], databases: ['drillgram 1'] })
  await connect(editor, host)
  expect(await older(/\/w\/([^/?#]+)/.exec(page.url())![1])).toEqual({ stores: ['log', 'workspaces'], databases: ['drillgram 1', 'drillgram-git 1'] })
  expect((await keptIn(page)).tokens).toContain(TOKEN)
  await page.goto(new URL('/', page.url()).href)
  await expect.poll(async () => (await keptIn(page)).tokens).toBe('[]')
  expect((await keptIn(page)).rest).not.toContain(host.repository.address)
})

test('J200 Two tabs: one syncs, both show what came', async ({ page, context, editor }) => {
  const host = await gitHost(context, 'GitLab')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  await connect(editor, host)
  const tab = await context.newPage()
  await tab.goto(page.url())
  await expect(tab.getByRole('heading', { level: 2 })).toBeVisible()

  commit(host, { type: 'objectAdded', view: 'landscape', kind: 'softwareSystem', name: 'Payments' })
  await untilNoted(page, 'synced')
  await page.clock.fastForward(5 * MINUTE + SECOND)
  await expect(editor.element('Payments')).toBeVisible()
  const other = new (editor.constructor as new (page: typeof tab) => DiagramEditor)(tab)
  await expect(other.element('Payments')).toBeVisible()
  expect(host.repository.writes().filter((write) => write.includes('commits'))).toHaveLength(1)
})

test('J200 The token is in one place of the browser, and nowhere else', async ({ page, context, editor, browserOf, account }, testInfo) => {
  const said: string[] = []
  context.on('console', (message) => said.push(message.text()))
  const elsewhere: string[] = []
  context.on('request', async (request) => {
    if (new URL(request.url()).hostname !== 'api.github.com') elsewhere.push(`${request.url()} ${JSON.stringify(request.headers())} ${request.postData()}`)
  })
  const host = await gitHost(context, 'GitHub')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  await connect(editor, host)
  host.repository.before = () => new Response(JSON.stringify({ message: `${TOKEN} may not` }), { status: 403 })
  await askGit(page, 'POST', 'sync')
  const answers = JSON.stringify([await askGit(page, 'GET'), await askGit(page, 'POST', 'file'), await askGit(page, 'GET', 'notices')])

  // Kept, for the next sync, in the store that is there for it.
  const kept = await keptIn(page)
  expect(kept.tokens).toContain(TOKEN)
  expect(kept.rest).not.toContain(TOKEN)
  expect(answers).toContain('mayNot')
  expect(answers).not.toContain(TOKEN)

  // Exported.
  await editor.workspace.click()
  const saving = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Export workspace' }).click()
  const file = testInfo.outputPath(FILE)
  await (await saving).saveAs(file)
  const exported = await readFile(file, 'utf8')
  expect(exported).toContain('Online Shop')
  expect(exported).not.toContain(TOKEN)

  // Read by an agent.
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'drillgram-journey', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const read = JSON.stringify([await client.callTool({ name: 'read_workspace' }), await client.callTool({ name: 'read_diagram' }), await client.listTools()])
  await client.close()
  expect(read).toContain('Online Shop')
  expect(read).not.toContain(TOKEN)

  // Shared with a guest.
  const link = await editor.share('Ada')
  expect(link).not.toContain(TOKEN)
  const ben = await browserOf(account)
  await ben.page.goto(link)
  await ben.editor.join('Ben')
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  const his = await keptIn(ben.page)
  expect(his.rest).toContain('Online Shop')
  expect(his.tokens + his.rest).not.toContain(TOKEN)

  expect(said.join()).not.toContain(TOKEN)
  expect(elsewhere.join()).not.toContain(TOKEN)
  expect(JSON.stringify(host.repository.commits().map(({ message, files }) => [message, ...files.values()]))).not.toContain(TOKEN)
})

test('J200 The dialog takes a token, connects, says what is wrong, takes another token and disconnects', async ({ page, context, editor, consoleErrors }) => {
  const host = await gitHost(context, 'GitHub')
  host.repository.tokens.clear()
  host.repository.tokens.set(TOKEN, 'write')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()

  // One step: where to, and the token, with the right it needs beside it. No key to let in.
  const dialog = await editor.openGit()
  const token = dialog.getByLabel('Token')
  await dialog.getByRole('textbox', { name: 'Repository' }).fill(host.repository.address)
  await expect(dialog.getByRole('textbox', { name: 'File' })).toHaveValue(FILE)
  await expect(dialog.getByRole('button', { name: 'Next' })).toHaveCount(0)
  await expect(token).toHaveAccessibleDescription(/GitHub: "Contents", read and write.*GitLab: the scope "api" and the role Developer/)
  await token.fill('wrong')
  await dialog.getByRole('button', { name: 'Connect' }).click()
  await expect(token).toHaveAccessibleDescription(/does not take this token/)
  expect(host.repository.writes()).toEqual([])
  await token.fill(TOKEN)
  await dialog.getByRole('button', { name: 'Connect' }).click()
  await expect(dialog).toContainText(/Last synced .*, commit [0-9a-f]{7}/)
  expect(drawn(host)).toEqual(['Online Shop'])

  // The host takes the token no more: the dialog says so, and the menu once it is closed.
  host.repository.tokens.clear()
  await dialog.getByRole('button', { name: 'Sync now' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('github.com does not take the token any more. Give a new one.')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /^Sync with git/ })).toContainText('Needs a new token')
  await page.keyboard.press('Escape')
  host.repository.tokens.set('the-next-token', 'write')
  await editor.openGit()
  await dialog.getByRole('button', { name: 'Replace token' }).click()
  await dialog.getByLabel('New token').fill('the-next-token')
  await dialog.getByRole('button', { name: 'Replace token' }).click()
  await expect(dialog).toContainText(/Last synced .*, commit [0-9a-f]{7}/)
  await expect(dialog.getByRole('alert')).toHaveCount(0)

  // Asked once more, and then it is as before; the file stays.
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await expect(dialog.getByRole('textbox', { name: 'Repository' })).toBeVisible()
  expect(drawn(host)).toEqual(['Online Shop'])
  expect(await page.content()).not.toMatch(new RegExp(`${TOKEN}|the-next-token`))
  // The refused tokens are what the browser itself says of an answer, not the app.
  expect(consoleErrors.filter((said) => !said.startsWith('Failed to load resource'))).toEqual([])
})
