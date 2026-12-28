import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import type { GitServer } from './support/gitServer.ts'

// J199 A workspace kept in a git repository: docs/journeys.md#j199-a-workspace-kept-in-a-git-repository
//
// The git host is OpenSSH's server and git on this machine (support/gitServer.ts), a new one for each test.
// Nothing here waits for the half minute after which changes go out by themselves: the journey presses
// "Sync now", and the server's own tests are about the times.

const FILE = 'my-workspace.drillgram.json'

type LogFile = { version: number; name: string; entries: { id: string; type: string; at: string; event?: { type: string; [field: string]: unknown } }[] }

/** What somebody adds to the file without Drillgram: more entries at the end of its log. */
const adding =
  (...events: { type: string; [field: string]: unknown }[]) =>
  (text: string): string => {
    const file = JSON.parse(text) as LogFile
    const more = events.map((event, i) => ({ id: `ben-${file.entries.length + i}`, type: 'change', at: '2026-01-01T10:00:00.000Z', event }))
    return JSON.stringify({ ...file, entries: [...file.entries, ...more] })
  }

/** Connects the open workspace with the repository of the host, as a person does it. */
async function connect(editor: DiagramEditor, host: GitServer): Promise<void> {
  await editor.nameRepository(host.address)
  const dialog = editor.gitDialog
  await host.letIn(await dialog.getByRole('textbox', { name: 'Public key' }).inputValue())
  await dialog.getByRole('button', { name: 'Connect' }).click()
  await expect(dialog).toContainText(/Last synced .*, commit [0-9a-f]{7}/, { timeout: 15_000 })
}

test('J199 A change arrives as a commit, a commit as a change, and what does not fit is told and kept', async ({ page, editor, gitHost, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Person', 'Customer')
  await editor.waitUntilSaved()

  // 1. Where to: the file is named after the workspace. Nothing is sent yet.
  await editor.openGit()
  const dialog = editor.gitDialog
  await expect(dialog.getByRole('textbox', { name: 'Branch' })).toHaveValue('main')
  await expect(dialog.getByRole('textbox', { name: 'File' })).toHaveValue(FILE)
  await editor.nameRepository(gitHost.address)

  // The key to let in, the host's fingerprint to compare, and what everybody who reads the repository will read.
  const key = dialog.getByRole('textbox', { name: 'Public key' })
  await expect(key).toHaveValue(/^ssh-ed25519 [\w+/=]+ drillgram$/)
  await expect(dialog).toContainText(await gitHost.fingerprint())
  await expect(dialog).toContainText("the comments with their authors' names")
  expect(await gitHost.commits()).toBe(0)

  // Connected before the key is let in: said in the dialog, and it can be pressed again.
  await dialog.getByRole('button', { name: 'Connect' }).click()
  await expect(dialog.getByRole('alert')).toContainText('did not let the key in')
  expect(await gitHost.commits()).toBe(0)
  await gitHost.letIn(await key.inputValue())
  await dialog.getByRole('button', { name: 'Connect' }).click()
  await expect(dialog).toContainText(/Last synced .*, commit [0-9a-f]{7}/, { timeout: 15_000 })
  await expect(dialog).toContainText(await gitHost.tip())
  expect(await gitHost.commits()).toBe(1)
  const first = JSON.parse(await gitHost.read(FILE)) as LogFile
  expect(first).toMatchObject({ version: 2, name: 'My workspace' })
  expect(first.entries.map((entry) => entry.event?.name)).toEqual(['Online Shop', 'Customer'])

  // Her next change is the next commit. A sync with nothing new makes none.
  await page.keyboard.press('Escape')
  await editor.addElement('Software System', 'Mail')
  await editor.waitUntilSaved()
  await editor.syncNow()
  expect(await gitHost.commits()).toBe(2)
  expect((JSON.parse(await gitHost.read(FILE)) as LogFile).entries.at(-1)?.event?.name).toBe('Mail')
  await editor.syncNow()
  expect(await gitHost.commits()).toBe(2)

  // 2. Ben has the repository and no account here. What he commits appears for Ada, in the page she has open.
  const ben = await gitHost.clone()
  await ben.commit(FILE, adding({ type: 'objectAdded', view: 'landscape', kind: 'softwareSystem', name: 'Payments' }))
  await ben.push()
  await editor.syncNow()
  await page.keyboard.press('Escape')
  await expect(editor.element('Payments')).toBeVisible()
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/^Added software system "Payments"\s*by git(?![A-Za-z])/)
  await editor.openHistory()
  await expect(editor.broughtNotices).toHaveCount(0)

  // 3. Ben gives a card another name while Ada deletes it.
  await ben.pull()
  const shop = 'Online Shop'
  await ben.commit(FILE, adding({ type: 'objectRenamed', object: 'OnlineShop', name: 'Web Shop' }))
  await editor.delete(shop)
  await expect(editor.element(shop)).toHaveCount(0)
  await editor.waitUntilSaved()
  await ben.push()
  await editor.syncNow()
  await page.keyboard.press('Escape')

  // Her change stays, and the notice says what was left out, and why.
  const notice = editor.broughtNotices
  await expect(notice).toHaveCount(1)
  await expect(notice).toContainText('1 change was left out')
  await expect(notice).toContainText('Renamed "Online Shop" to "Web Shop"')
  await expect(notice).toContainText('It is about "Web Shop", which was deleted here.')
  await expect(editor.element('Web Shop')).toHaveCount(0)
  await expect(editor.element('Payments')).toBeVisible()

  // It is still there for who opens the workspace later, until it is closed.
  await page.reload()
  await expect(notice).toHaveCount(1)

  // The copy of the other side has the change: a workspace of its own.
  const here = page.url()
  await notice.getByRole('button', { name: 'Open as a workspace' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  expect(page.url()).not.toBe(here)

  // Closed, the notice stays closed; the dialog still lists it.
  await page.goto(here)
  await notice.getByRole('button', { name: 'Close' }).click()
  await page.reload()
  await expect(editor.element('Payments')).toBeVisible()
  await expect(notice).toHaveCount(0)
  await expect(await editor.openGit()).toContainText('1 change was left out')

  // 7. She disconnects; a sync that was under way leaves one more out before that arrives. Nobody saw it: it is shown first.
  await page.keyboard.press('Escape')
  await ben.pull()
  await ben.commit(FILE, adding({ type: 'objectRenamed', object: 'Payments', name: 'Wallet' }))
  await ben.push()
  await editor.delete('Payments')
  await editor.waitUntilSaved()
  const git = `/api/workspaces/${/\/w\/([^/?#]+)/.exec(page.url())![1]}/git`
  let held = false
  await page.route(`**${git}`, async (route) => {
    if (held || route.request().method() !== 'DELETE') return route.fallback()
    held = true
    expect((await page.request.post(`${git}/sync`, { data: {} })).status()).toBe(200)
    return route.fallback()
  })
  await editor.openGit()
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('A sync left something out that you have not seen yet. Look at it, then disconnect.')
  await expect(dialog).toContainText('Renamed "Payments" to "Wallet"')

  // Another one appears in the question as she is about to press: it stays for her to read, a moment later it was seen.
  await page.keyboard.press('Escape')
  await editor.delete('Mail')
  await editor.waitUntilSaved()
  await ben.pull()
  await ben.commit(FILE, adding({ type: 'objectRenamed', object: 'Mail', name: 'Post' }))
  await ben.push()
  await editor.openGit()
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await dialog.evaluate((element) => {
    new MutationObserver((_, watching) => {
      if (!element.textContent!.includes('Renamed "Mail" to "Post"')) return
      watching.disconnect()
      for (const button of element.querySelectorAll('button')) if (button.textContent!.trim() === 'Disconnect') button.click()
    }).observe(element, { childList: true, subtree: true, characterData: true })
  })
  expect((await page.request.post(`${git}/sync`, { data: {} })).status()).toBe(200)
  await page.clock.fastForward(15_000)
  await expect(dialog.getByRole('alert')).toHaveText('A sync left something out that you have not seen yet. Look at it, then disconnect.')
  await expect(dialog).toContainText('Renamed "Mail" to "Post"')
  await page.clock.fastForward(1000)
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await expect(dialog.getByRole('textbox', { name: 'Repository' })).toBeVisible()
  // The refusal is what the browser itself says of an answer, not the app.
  expect(consoleErrors.filter((said) => !/^Failed to load resource/.test(said))).toEqual([])
})

test('J199 A host that shows another key gets nothing until an owner accepts it', async ({ page, editor, gitHost, newAccount, browserOf }) => {
  const benAccount = await newAccount('Ben')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addMember(benAccount.email, 'Editor')
  await page.keyboard.press('Escape')
  await editor.waitUntilSaved()
  await connect(editor, gitHost)
  const before = await gitHost.fingerprint()
  await page.keyboard.press('Escape')

  await gitHost.changeKey()
  await editor.addElement('Person', 'Customer')
  await editor.waitUntilSaved()
  await editor.syncNow()
  const dialog = editor.gitDialog
  await expect(dialog.getByRole('alert')).toContainText('shows another key than the one accepted')
  await expect(dialog).toContainText(before)
  await expect(dialog).toContainText(await gitHost.fingerprint())
  expect(await gitHost.commits()).toBe(1)

  // An editor sees how it stands, and that an owner has to act.
  const ben = await browserOf(benAccount)
  await ben.page.goto(page.url())
  const his = await ben.editor.openGit()
  await expect(his).toContainText('until an owner accepts it')
  await expect(his.getByRole('button', { name: /Accept|Sync now|Disconnect/ })).toHaveCount(0)

  await dialog.getByRole('button', { name: 'Accept the new key' }).click()
  await expect(dialog.getByRole('alert')).toHaveCount(0, { timeout: 15_000 })
  await expect.poll(() => gitHost.commits()).toBe(2)

  // Disconnected: the file stays where it is, and nothing more is sent.
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await expect(dialog).toContainText('The file stays in the repository')
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await expect(dialog.getByRole('textbox', { name: 'Repository' })).toBeVisible()
  expect(await gitHost.commits()).toBe(2)
})

test('J199 An address that cannot be used is said at its field, and a file of another workspace is left alone', async ({ page, editor, gitHost }) => {
  await editor.open()
  await editor.addElement('Software System', 'Billing')
  await editor.waitUntilSaved()

  // No SSH address, and an address of the server's own machine that it is not told to allow.
  const dialog = await editor.openGit()
  const repository = dialog.getByRole('textbox', { name: 'Repository' })
  await editor.nameRepository('https://example.org/team/diagrams.git')
  await expect(repository).toHaveAccessibleDescription(/Give the SSH address/)
  await editor.nameRepository('ssh://git@127.0.0.2/team/diagrams.git')
  await expect(repository).toHaveAccessibleDescription(/does not connect to private addresses/)
  await editor.nameRepository(gitHost.address)
  await gitHost.letIn(await dialog.getByRole('textbox', { name: 'Public key' }).inputValue())
  await dialog.getByRole('button', { name: 'Connect' }).click()
  await expect(dialog).toContainText(/Last synced/, { timeout: 15_000 })
  const kept = await gitHost.read(FILE)
  // Disconnected, the file is nobody's of this server, and still the first workspace.
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await expect(repository).toBeVisible()
  await page.keyboard.press('Escape')

  // Another workspace for the same file: refused, with the way to have that one.
  await editor.newWorkspace('Orders')
  await editor.addElement('Software System', 'Order Desk')
  await editor.waitUntilSaved()
  await editor.nameRepository(gitHost.address, FILE)
  await gitHost.letIn(await dialog.getByRole('textbox', { name: 'Public key' }).inputValue())
  await dialog.getByRole('button', { name: 'Connect' }).click()
  await expect(dialog.getByRole('alert')).toContainText('This file is another workspace, "My workspace"', { timeout: 15_000 })
  expect(await gitHost.read(FILE)).toBe(kept)
  await dialog.getByRole('button', { name: 'Open it as a workspace of its own' }).click()
  await expect(editor.element('Billing')).toBeVisible()
  await expect(editor.element('Order Desk')).toHaveCount(0)
})

test('J199 The dialog comes when it is asked for: on a slow line it is open at once, and one that does not come says so', async ({ page, editor, gitHost, consoleErrors }) => {
  // No part of the page a workspace opens with (J195).
  const asked: string[] = []
  let answer: 'later' | 'never' | 'now' = 'never'
  let come: () => void = () => {}
  const there = new Promise<void>((resolve) => (come = resolve))
  await page.route(/\/assets\/gitDialog-[^/]+\.js$/, async (route) => {
    asked.push(route.request().url())
    if (answer === 'never') return route.abort('internetdisconnected')
    if (answer === 'later') await there
    return route.fallback()
  })
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  expect(asked).toEqual([])

  const dialog = await editor.openGit()
  await expect(dialog.getByRole('alert')).toHaveText('A part of Drillgram did not load. Check the connection, then try again.')
  answer = 'later'
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(dialog.getByRole('status')).toHaveText('Looking how it stands')
  await expect(dialog).toHaveAttribute('aria-busy', 'true')
  come()
  await expect(dialog.getByRole('textbox', { name: 'Repository' })).toBeFocused()
  await expect(dialog).toHaveAttribute('aria-busy', 'false')
  await editor.nameRepository(gitHost.address)
  await expect(dialog.getByRole('textbox', { name: 'Public key' })).toBeVisible()
  expect(consoleErrors.filter((text) => !/^Failed to load resource|module script failed|due to access control checks/i.test(text))).toEqual([])
})
