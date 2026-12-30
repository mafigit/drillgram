import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { test, expect } from './fixtures.ts'
import { holdArrange } from './support/heldArrange.ts'
import { UMLDI_NS, readXmi, xmiProblems } from '../../../packages/model/src/uml/testing/xmiSchema.ts'
import { CAMEO_GATE_XMI, CAMEO_OVERVIEW_XMI, EA_XMI, PAPYRUS_TIMING_XMI } from '../../../packages/model/src/uml/testing/xmiFlavours.ts'

// J7 Agent changes the diagram: docs/journeys.md#j7-agent-changes-the-diagram
// The relay is the server, or without one the Cloudflare Worker (wrangler's local runtime).
// The first journey's client speaks MCP 2026-07-28; the others' the 2025 revision with its hello.
//
// A test whose name begins with "J7 An agent" is about what the tools do and answer: a client calls
// them, nobody touches the page. The tablet leaves those out (playwright.config.ts): it is WebKit as the
// desktop's project is, which plays them all, as a tool can fail in that engine alone. What a person
// does with a finger or sees in the tablet's room stays there: the dialog and its Copy buttons, a
// client paired, the chip and the marks of an agent's changes, sharing that ends, an Arrange stopped,
// an agent let in behind a proxy. Name a new test by that.

test('J7 A paired MCP client reads and changes the open diagram', async ({ editor, page, request, server, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  expect(url).toBe(new URL('/mcp', page.url()).href)
  await page.getByRole('button', { name: 'Agent sharing active' }).click()
  await expect(page.getByRole('dialog', { name: 'Connect agent' })).toContainText(server ? 'through this server' : 'through Cloudflare')
  await page.keyboard.press('Escape')
  await editor.checkAgentSetup(url, token)

  const list = (headers: Record<string, string> = {}) => request.post(url, {
    headers: { Accept: 'application/json, text/event-stream', ...headers },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  })
  expect((await list()).status()).toBe(401)
  expect((await list({ Authorization: `Bearer ${'0'.repeat(64)}` })).status()).toBe(401)
  const headers = { Authorization: `Bearer ${token}` }
  expect((await list({ ...headers, Origin: 'https://example.org' })).status()).toBe(403)

  const client = new Client({ name: 'drillgram-journey', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }))
  try {
    expect(client.getNegotiatedProtocolVersion()).toBe('2026-07-28')
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(['read_diagram', 'add_box', 'edit_box', 'read_workspace']))
    const invalid = await client.callTool({ name: 'add_box', arguments: { name: ' ' } })
    expect(invalid.isError).toBe(true)

    const added = await client.callTool({
      name: 'add_box', arguments: { kind: 'softwareSystem', name: 'Payment Service' },
    })
    expect(added).toMatchObject({ structuredContent: { name: 'Payment Service' } })
    await expect(editor.element('Payment Service')).toBeVisible()
    // Asked for nowhere in particular, it lands as a person's does (J124): in sight, under no title.
    const over = { title: page.getByRole('heading', { level: 2 }), toolbar: page.getByRole('toolbar', { name: 'Diagram tools' }) }
    await expect.poll(() => editor.outOfSight([editor.element('Payment Service')], over)).toEqual([])

    const read = await client.callTool({ name: 'read_diagram' })
    expect(read).toMatchObject({
      structuredContent: {
        elements: expect.arrayContaining([expect.objectContaining({ name: 'Payment Service', kind: 'softwareSystem' })]),
      },
    })

    await editor.disconnectAgent()
    await expect.poll(async () => (await list(headers)).status()).toBe(401)
  } finally {
    await client.close()
  }

  await page.reload()
  await expect(editor.element('Payment Service')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J7 Where agents connect another way, the dialog says how in the deployment’s own words', async ({ editor, page, consoleErrors }) => {
  // What the server says when DRILLGRAM_AGENT_HELP is set (the Worker: AGENT_HELP). One server
  // serves every journey, so this one hears it from the page's side.
  const help = [
    'Your agent reaches Drillgram through the **MCP portal**, not straight at this server.',
    '',
    '1. Add [the portal](https://portal.example.org/mcp) to your client once.',
    '2. Tick the box below and keep this tab open.',
  ].join('\n')
  await page.route('**/api/agent/help', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ help }) }))
  await editor.open()
  await page.getByRole('button', { name: 'Connect agent' }).click()
  const dialog = page.getByRole('dialog', { name: 'Connect agent' })
  await expect(dialog).toContainText('through the MCP portal, not straight at this server')
  await expect(dialog.getByRole('listitem')).toHaveText(['Add the portal to your client once.', 'Tick the box below and keep this tab open.'])
  const link = dialog.getByRole('link', { name: 'the portal' })
  await expect(link).toHaveAttribute('href', 'https://portal.example.org/mcp')
  await expect(link).toHaveAttribute('target', '_blank')
  // The app's own steps would be wrong here: they are gone, the warning stays.
  await expect(dialog).not.toContainText('Let your MCP client read and edit')
  await expect(dialog).toContainText('Your agent can delete boxes and move through the undo history.')

  await dialog.getByRole('button', { name: 'Start sharing' }).click()
  await expect(dialog.getByLabel('MCP URL')).toHaveValue(/\/mcp$/)
  await expect(dialog.getByLabel('Bearer token')).toHaveValue(/^[a-f0-9]{64}$/)
  await expect(dialog.getByRole('tablist', { name: 'MCP clients' })).toHaveCount(0)
  await expect(dialog).toContainText('through the MCP portal')
  await dialog.getByRole('button', { name: 'Stop sharing' }).click()
  expect(consoleErrors).toEqual([])
})

test('J7 A chip says an agent is connected, its changes are marked, and leaving the workspace asks first', async ({ editor, page, request, consoleErrors }) => {
  await editor.open()
  const glow = page.getByRole('status').filter({ hasText: 'Agent connected' })
  const waiting = page.getByRole('status').filter({ hasText: 'Sharing · waiting for an agent' })
  await expect(glow).toHaveCount(0)
  await expect(waiting).toHaveCount(0)

  // Sharing, with no agent yet: the chip says it waits for one, not that one is connected. It
  // is neutral as the rest of the chrome, no gradient. Its title says how long sharing has left.
  const { url, token } = await editor.connectAgent()
  await expect(waiting).toBeVisible()
  await expect(glow).toHaveCount(0)
  await expect(waiting).toHaveAttribute('title', 'Sharing ends in 60 minutes')
  await page.clock.fastForward('20:00')
  await expect(waiting).toHaveAttribute('title', 'Sharing ends in 40 minutes')
  expect(await waiting.evaluate((chip) => getComputedStyle(chip).backgroundImage)).toBe('none')
  // The app beside it is used as ever.
  await editor.addElement('Software System', 'Online Shop')
  await expect(editor.element('Online Shop')).toBeVisible()

  // From the agent's first call on, an agent is connected. What it changes is ringed a moment
  // on the canvas, and is the agent's in the history.
  const client = new Client({ name: 'drillgram-presence', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  await expect(waiting).toBeVisible()
  // Watched for from before the call: the ring stays 1.6 s, and the answer's way back through the
  // relay and the end of the connection can take longer (3.7 s once, on a busy machine).
  const ringed = editor.withinItsCard(editor.element('Billing').getByTestId('agent-touched'))
  try {
    const [ring] = await Promise.all([ringed, client.callTool({ name: 'add_box', arguments: { kind: 'softwareSystem', name: 'Billing' } })])
    // Around the whole card, 3 px from its edge.
    expect(ring).toEqual({ left: -3, top: -3, right: -3, bottom: -3 })
  } finally {
    await client.close()
  }
  await expect(glow).toBeVisible()
  await expect(waiting).toHaveCount(0)
  await expect(glow).toHaveAttribute('title', 'Sharing ends in 40 minutes')
  expect(await glow.evaluate((chip) => getComputedStyle(chip).backgroundImage)).toBe('none')
  await expect(editor.element('Online Shop').getByTestId('agent-touched')).toHaveCount(0)
  await expect(editor.element('Billing').getByTestId('agent-touched')).toHaveCount(0)
  await editor.openHistory()
  await expect(editor.changes).toHaveText([/^Added software system "Online Shop"/, /^Agent: Added software system "Billing"/])
  await editor.openHistory()

  const works = async () =>
    (await request.post(url, {
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    })).status()
  expect(await works()).toBe(200)

  // Another diagram of the same workspace is no leaving: no question.
  const asking = page.getByRole('dialog', { name: 'Leave this workspace?' })
  await editor.drillDown('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  await editor.backTo('Overview')
  await expect(asking).toHaveCount(0)

  // On the way to another workspace: asked first, and "Stay" changes nothing.
  await editor.workspace.click()
  await page.getByRole('menuitem', { name: 'New workspace' }).click()
  await page.getByRole('dialog', { name: 'New workspace' }).getByLabel('Name').fill('Other')
  await page.getByRole('dialog', { name: 'New workspace' }).getByRole('button', { name: 'Create' }).click()
  await expect(asking).toBeVisible()
  await expect(asking).toContainText('ends the agent\'s connection')
  await asking.getByRole('button', { name: 'Stay' }).click()
  await expect(asking).toHaveCount(0)
  await expect(editor.workspace).toContainText('My workspace')
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(glow).toBeVisible()
  expect(await works()).toBe(200)

  // A press on the other workspace asks again; leaving ends the agent's connection.
  await editor.workspace.click()
  await page.getByRole('menuitemradio', { name: 'Other' }).click()
  await expect(asking).toBeVisible()
  await asking.getByRole('button', { name: 'Leave and stop sharing' }).click()
  await expect(editor.workspace).toContainText('Other')
  await expect(editor.element('Online Shop')).toHaveCount(0)
  await expect(glow).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Connect agent' })).toBeVisible()
  await expect.poll(works).toBe(401)

  // Without an agent nobody is asked.
  await editor.workspace.click()
  await page.getByRole('menuitemradio', { name: 'My workspace' }).click()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(asking).toHaveCount(0)

  // Sharing anew, no agent has called yet: the chip waits again, and leaving is still asked.
  await editor.connectAgent()
  await expect(waiting).toBeVisible()
  await expect(glow).toHaveCount(0)
  await editor.workspace.click()
  await page.getByRole('menuitemradio', { name: 'Other' }).click()
  await expect(asking).toBeVisible()
  await asking.getByRole('button', { name: 'Stay' }).click()
  await expect(editor.workspace).toContainText('My workspace')
  // The chip goes with the connection, also when sharing is stopped by hand.
  await editor.disconnectAgent()
  await page.keyboard.press('Escape')
  await expect(waiting).toHaveCount(0)
  await expect(glow).toHaveCount(0)
  // The agent's change stays the agent's.
  await page.reload()
  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Billing' })).toHaveText(/^Agent: /)
  expect(consoleErrors).toEqual([])
})

test('J7 When sharing ends after its hour, a card says so; let in always, sharing starts again without one', async ({ editor, page, request, consoleErrors }) => {
  await editor.open()
  const works = async (token: string, url: string) =>
    (await request.post(url, {
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    })).status()
  const ended = page.getByRole('alert').filter({ hasText: 'Agent sharing ended after an hour. Start sharing again to let the agent back in.' })
  const chip = page.getByRole('status').filter({ hasText: /Sharing · waiting for an agent|Agent connected/ })

  const first = await editor.connectAgent()
  await expect(chip).toBeVisible()
  await page.clock.fastForward('01:00:00')
  await expect(ended).toBeVisible()
  await expect(chip).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Connect agent' })).toBeVisible()
  await expect.poll(() => works(first.token, first.url)).toBe(401)
  await ended.getByRole('button', { name: 'Close' }).click()
  await expect(ended).toHaveCount(0)

  // Let in whenever Drillgram is open here: the hour ends, sharing starts again, and nothing is said.
  await page.getByRole('button', { name: 'Connect agent' }).click()
  const dialog = page.getByRole('dialog', { name: 'Connect agent' })
  await dialog.getByLabel('Let agents in whenever Drillgram is open here').check()
  await expect(dialog.getByLabel('Bearer token')).toHaveValue(/^[a-f0-9]{64}$/)
  const second = await dialog.getByLabel('Bearer token').inputValue()
  await page.keyboard.press('Escape')
  await page.clock.fastForward('01:00:00')
  await page.getByRole('button', { name: 'Agent sharing active' }).click()
  await expect(dialog.getByLabel('Bearer token')).not.toHaveValue(second)
  await expect(dialog.getByLabel('Bearer token')).toHaveValue(/^[a-f0-9]{64}$/)
  await page.keyboard.press('Escape')
  await expect(chip).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Agent sharing active' }).click()
  await dialog.getByLabel('Let agents in whenever Drillgram is open here').uncheck()
  await dialog.getByRole('button', { name: 'Stop sharing' }).click()
  expect(consoleErrors).toEqual([])
})

// A call is given up when the agent waited half a minute for it, or as here when sharing ends.
test('J7 An Arrange the agent gave up ends, and one of the agent’s is stopped at the diagram too', async ({ editor, page, consoleErrors }) => {
  const engine = await holdArrange(page)
  await editor.open()
  for (const name of ['Online Shop', 'Billing']) await editor.addElement('Software System', name)
  await editor.connect('Online Shop', 'Billing', 'Pays')
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'drillgram-arrange', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const arrange = page.getByRole('button', { name: 'Arrange', exact: true })
  const stop = page.getByRole('button', { name: 'Stop arranging', exact: true })
  try {
    // Stopped by the person: the agent hears so, and its next call is not kept waiting.
    const first = client.callTool({ name: 'arrange_diagram', arguments: {} })
    await expect.poll(engine.asked).toBe(1)
    await stop.click()
    expect(await first).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('Arranging was stopped at the diagram. Nothing was changed.') }] })
    await expect(arrange).toBeEnabled()
    expect(await engine.ended()).toBe(1)
    expect((await client.callTool({ name: 'read_diagram', arguments: {} })).isError).toBeFalsy()

    // Given up: the engine's work ends, and the button is the person's again.
    const second = client.callTool({ name: 'arrange_diagram', arguments: {} }).catch(() => undefined)
    await expect.poll(engine.asked).toBe(2)
    await expect(stop).toBeEnabled()
    await page.getByRole('button', { name: 'Agent sharing active' }).click()
    await page.getByRole('dialog', { name: 'Connect agent' }).getByRole('button', { name: 'Stop sharing' }).click()
    await expect.poll(engine.ended).toBe(2)
    await expect(editor.changeNote).toHaveText('Arranging stopped. The diagram is as it was.')
    await page.keyboard.press('Escape')
    await expect(arrange).toBeEnabled()
    await second
  } finally {
    await client.close()
  }
  expect(consoleErrors).toEqual([])
})

test('J7 The address, the key and each command are copied with one press; the key is masked until shown', async ({ editor, page, consoleErrors }) => {
  // What the page hands the clipboard, kept here: WebKit lets no test read the clipboard back.
  await page.addInitScript(() => {
    const copied: string[] = []
    Object.assign(window, { copied })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
  })
  const copied = () => page.evaluate(() => (window as unknown as { copied: string[] }).copied)
  await editor.open()
  const { url, token } = await editor.connectAgent()
  await page.getByRole('button', { name: 'Agent sharing active' }).click()
  const dialog = page.getByRole('dialog', { name: 'Connect agent' })

  await dialog.getByRole('button', { name: 'Copy URL' }).click()
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await copied()).toEqual([url])

  // The key is not on the screen, which is often shared, until asked for; Copy takes all of it.
  const key = dialog.getByLabel('Bearer token')
  await expect(key).toHaveAttribute('type', 'password')
  await dialog.getByRole('button', { name: 'Copy token' }).click()
  expect(await copied()).toEqual([url, token])
  await dialog.getByRole('button', { name: 'Show token' }).click()
  await expect(key).toHaveAttribute('type', 'text')
  await expect(key).toHaveValue(token)
  await dialog.getByRole('button', { name: 'Hide token' }).click()
  await expect(key).toHaveAttribute('type', 'password')

  // Each block of a client's setup has a button of its own.
  await dialog.getByRole('tab', { name: 'Codex', exact: true }).click()
  const setup = dialog.getByRole('tabpanel', { name: 'Codex', exact: true })
  const prompt = setup.getByRole('code').filter({ hasText: 'read -rs DRILLGRAM_MCP_TOKEN' })
  const add = setup.getByRole('code').filter({ hasText: 'codex mcp add drillgram' })
  await expect(setup.getByRole('button', { name: 'Copy', exact: true })).toHaveCount(2)
  await setup.getByRole('button', { name: 'Copy', exact: true }).nth(1).click()
  await expect(setup.getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
  expect((await copied()).at(-1)).toBe(await add.textContent())
  await setup.getByRole('button', { name: 'Copy', exact: true }).first().click()
  expect((await copied()).at(-1)).toBe(await prompt.textContent())
  await dialog.getByRole('button', { name: 'Stop sharing' }).click()
  expect(consoleErrors).toEqual([])
})

test('J7 An agent edits boxes, relationships, views and history', async ({ editor, page, server, account, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))

  const call = toolCaller(client)

  try {
    const customer = await call('add_box', { name: 'Customer', kind: 'person', external: true })
    const shop = await call('add_box', { name: 'Shop', kind: 'softwareSystem' })
    await call('edit_box', { box_id: shop.id, name: 'Online Shop', description: 'Takes orders', shape: 'stadium' })
    await expect(editor.element('Online Shop')).toBeVisible()

    const edge = await call('add_relationship', { from: customer.id, to: shop.id, label: 'Orders' })
    await call('edit_relationship', { relationship_id: edge.id, label: 'Places orders', technology: 'HTTPS' })
    await call('set_relationship_color', { relationship_id: edge.id, color: 'teal' })
    await expect(editor.relationship('Places orders')).toBeVisible()

    await call('move_boxes', { moves: [{ box_id: shop.id, x: 800, y: 400 }] })
    const group = await call('group_boxes', { box_ids: [customer.id, shop.id], name: 'Commerce' })
    await call('edit_group', { group_id: group.id, name: 'Storefront' })
    await call('arrange_diagram', { box_ids: [customer.id, shop.id] })
    // Short lines before the levels and rows of TALA (J131), asked for by the agent.
    await call('arrange_diagram', { box_ids: [customer.id, shop.id], short_paths: true })
    expect(await call('read_diagram')).toMatchObject({
      groups: [expect.objectContaining({ id: group.id, name: 'Storefront' })],
      connections: [expect.objectContaining({ id: edge.id, label: 'Places orders', colour: 'teal' })],
    })

    const view = await call('create_view', { name: 'Deployment', copy: true })
    await call('open_view', { view_id: view.id })
    await call('rename_view', { view_id: view.id, name: 'Runtime' })
    expect(await call('read_diagram')).toMatchObject({ view: { id: view.id, name: 'Runtime' } })

    await call('open_view', { inside_box_id: shop.id })
    const api = await call('add_box', { name: 'Orders API', kind: 'container', technology: 'Go' })
    await expect(editor.element('Orders API')).toBeVisible()
    await call('import_diagram', { format: 'mermaid', text: 'flowchart TD\n  queue["Order Queue"]' })
    await expect(editor.element('Order Queue')).toBeVisible()
    expect(await call('export_diagram', { format: 'd2' })).toMatchObject({ text: expect.stringContaining('Order Queue') })

    await call('move_history', { action: 'undo' })
    await expect(editor.element('Order Queue')).toHaveCount(0)
    await call('move_history', { action: 'redo' })
    await expect(editor.element('Order Queue')).toBeVisible()
    const history = await call('read_history')
    // With a server, each change names who made it (#87): the agent works in this person's tab.
    const imported = (history.entries as { text: string; by?: string }[]).find((entry) => entry.text === 'Imported 1 object')
    expect(imported).toBeDefined()
    if (server) expect(imported?.by).toBe(account.name)
    else expect(imported).not.toHaveProperty('by')
    const workspace = await call('read_workspace')
    expect(workspace.boxes).toEqual(expect.arrayContaining([expect.objectContaining({ id: api.id, parent: shop.id })]))
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
  await page.reload()
  await expect(editor.element('Order Queue')).toBeVisible()
})

test('J7 An agent reuses boxes, exports images and removes diagram content', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    // Any example of the catalogue by its id (J90); without one, the bookshop.
    await call('load_example', { example: 'gcp-gke' })
    await expect(editor.element('checkout')).toBeVisible()
    await expect(editor.group('shop-cluster')).toBeVisible()
    await call('move_history', { action: 'go_to', position: 0 })
    await call('load_example')
    await expect(editor.element('Web Shop')).toBeVisible()
    await call('move_history', { action: 'go_to', position: 0 })
    expect(await call('read_diagram')).toMatchObject({ boxes: [] })

    const shop = await call('add_box', { name: 'Shop' })
    // Into a workspace that has something, an example comes onto the visible diagram (J90).
    await call('load_example', { example: 'aws-serverless' })
    await expect(editor.element('Orders function')).toBeVisible()
    await expect(editor.element('Shop')).toBeVisible()
    await call('move_history', { action: 'undo' })
    await expect(editor.element('Orders function')).toHaveCount(0)
    const bank = await call('add_box', { name: 'Bank' })
    expect(await call('search_icons', { query: 'postgres' })).toMatchObject({
      icons: expect.arrayContaining([expect.objectContaining({ name: 'postgresql' })]),
    })
    await call('set_box_icons', { box_id: bank.id, icons: ['postgresql'] })
    // Icons of its own (#104): an agent brings them straight into the workspace, cleaned, as a set,
    // and puts one on a box; a prefix of the app's own sets is refused.
    const vault = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" onload="alert(1)"><script>alert(1)</script><rect x="2" y="2" width="20" height="20" fill="#c33"/></svg>'
    expect(await call('import_icons', { set: { prefix: 'acme', name: 'Acme symbols', licence: 'Own work', author: 'Acme Ltd' }, icons: [{ name: 'vault', svg: vault }] })).toMatchObject({ icons: ['acme:vault'] })
    expect(await call('search_icons', { query: 'acme:' })).toMatchObject({
      icons: [{ name: 'acme:vault', where: 'workspace', set: 'Acme symbols', licence: 'Own work', author: 'Acme Ltd' }],
    })
    await call('set_box_icons', { box_id: shop.id, icons: ['acme:vault'] })
    await expect(editor.element('Shop').getByRole('img', { name: 'acme:vault' })).toBeVisible()
    expect((await client.callTool({ name: 'import_icons', arguments: { set: { prefix: 'aws', name: 'Mine', licence: 'MIT' }, icons: [{ name: 'vault', svg: vault }] } })).isError).toBe(true)
    expect((await client.callTool({ name: 'set_box_icons', arguments: { box_id: shop.id, icons: ['acme:unknown'] } })).isError).toBe(true)
    // The set out of the workspace again, as "Remove from the workspace" in the picker does, and back.
    await call('remove_icon_set', { prefix: 'acme' })
    await expect(editor.element('Shop').getByTestId('icon-missing')).toBeVisible()
    expect((await client.callTool({ name: 'remove_icon_set', arguments: { prefix: 'acme' } })).isError).toBe(true)
    await call('move_history', { action: 'undo' })
    await expect(editor.element('Shop').getByTestId('icon-missing')).toHaveCount(0)
    const edge = await call('add_relationship', { from: shop.id, to: bank.id, label: 'Pays' })
    // The camera is still as far out as the example needed. There, on a tablet, the label of
    // the selected Bank's short line has no room clear of the two names and waits in the bar
    // over the card (#69, J123); shown whole, the two cards are near, and the label is on its line.
    await editor.fitToScreen()
    await expect(editor.relationship('Pays')).toBeVisible()
    await expect(editor.relationship('Pays').getByText('Pays')).toBeVisible()

    const overview = await call('read_diagram')
    expect((await client.callTool({ name: 'move_boxes', arguments: {
      moves: [{ box_id: shop.id, x: 800, y: 400 }, { box_id: bank.id, x: 800, y: 400 }],
    } })).isError).toBe(true)
    expect(await call('read_diagram')).toMatchObject({ positions: overview.positions })

    const copied = await call('duplicate_boxes', { box_ids: [bank.id] })
    expect(copied).toMatchObject({ boxes: [{ name: 'Bank copy', icons: ['postgresql'] }] })
    await expect(editor.element('Bank copy')).toBeVisible()
    const group = await call('group_boxes', { box_ids: [shop.id, bank.id], name: 'Payments' })
    await call('ungroup_boxes', { box_ids: [bank.id] })
    expect(await call('read_diagram')).toMatchObject({ groups: [{ id: group.id, members: [shop.id] }] })
    await call('delete_group', { group_id: group.id })
    await call('delete_relationships', { relationship_ids: [edge.id] })
    await expect(editor.relationship('Pays')).toHaveCount(0)

    const view = await call('create_view', { name: 'Payments' })
    expect(await call('read_diagram')).toMatchObject({ view: { id: view.id }, boxes: [] })
    await call('place_box', { box_id: bank.id })
    await expect(editor.element('Bank')).toBeVisible()
    expect(await call('export_diagram', { format: 'svg' })).toMatchObject({
      file_name: expect.stringMatching(/\.svg$/), text: expect.stringContaining('<svg'),
    })
    const png = await client.callTool({ name: 'export_diagram', arguments: { format: 'png' } })
    expect(png).toMatchObject({
      content: [{ type: 'image', mimeType: 'image/png', data: expect.stringMatching(/^iVBORw0KGgo/) }],
      structuredContent: { format: 'png', file_name: expect.stringMatching(/\.png$/) },
    })

    await call('delete_view', { view_id: view.id })
    expect(await call('read_diagram')).toMatchObject({ view: { id: 'landscape' }, groups: [] })
    await call('delete_boxes', { box_ids: [bank.id] })
    await expect(editor.element('Bank')).toHaveCount(0)
    await expect(editor.element('Bank copy')).toBeVisible()
    // An agent's delete answers as the person's does (#90): the change chip, with its Undo.
    await expect(editor.changeNote).toHaveText('Deleted "Bank"')
    await expect(editor.changeNoteUndo).toBeVisible()
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent puts frames in frames and draws them as a cloud does', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const web = await call('add_box', { name: 'Web' })
    const api = await call('add_box', { name: 'API' })
    const front = await call('group_boxes', { box_ids: [web.id], name: 'Front', style: 'awsPublicSubnet' })
    await expect(editor.group('Front')).toHaveAttribute('data-style', 'awsPublicSubnet')
    // Without a name the frame takes its style's.
    const back = await call('group_boxes', { box_ids: [api.id], style: 'awsPrivateSubnet' })
    expect(back).toMatchObject({ name: 'Private subnet', style: 'awsPrivateSubnet', members: [api.id] })
    await expect(editor.group('Private subnet')).toHaveAttribute('data-style', 'awsPrivateSubnet')

    // Boxes that make up whole frames: those frames go in the new one, whole.
    const vpc = await call('group_boxes', { box_ids: [web.id, api.id], name: 'Shop VPC', style: 'awsVpc' })
    expect(vpc).toMatchObject({ members: [] })
    expect((await call('read_diagram')).groups).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: front.id, parent: vpc.id, members: [web.id] }),
      expect.objectContaining({ id: back.id, parent: vpc.id, members: [api.id] }),
    ]))

    await call('edit_group', { group_id: back.id, parent_group_id: '' })
    const outside = (await call('read_diagram')).groups as { id: string; parent?: string }[]
    expect(outside.find(({ id }) => id === back.id)).not.toHaveProperty('parent')
    await call('edit_group', { group_id: back.id, parent_group_id: vpc.id, style: 'awsSecurityGroup' })
    expect((await call('read_diagram')).groups).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: back.id, parent: vpc.id, style: 'awsSecurityGroup' }),
    ]))
    await expect(editor.group('Private subnet')).toHaveAttribute('data-style', 'awsSecurityGroup')

    // Never into itself or a frame in it, and only into a frame of this view.
    for (const parent of [vpc.id, front.id, 'nowhere']) {
      const refused = await client.callTool({ name: 'edit_group', arguments: { group_id: vpc.id, parent_group_id: parent } })
      expect(refused.isError).toBe(true)
    }
    await call('edit_group', { group_id: vpc.id, style: '' })
    await expect(editor.group('Shop VPC')).not.toHaveAttribute('data-style')
    expect((await call('read_diagram')).groups).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: front.id, parent: vpc.id, style: 'awsPublicSubnet' }),
    ]))
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent puts an infrastructure node on a deployment view, and nowhere else', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const shop = await call('add_box', { name: 'Shop', kind: 'softwareSystem' })
    const view = await call('create_view', { name: 'Deployment' })
    const balancer = await call('add_box', { name: 'Load Balancer', kind: 'infrastructureNode', technology: 'nginx', shape: 'loadBalancer' })
    expect(balancer).toMatchObject({ name: 'Load Balancer', kind: 'infrastructureNode' })
    await call('place_box', { box_id: shop.id })
    const edge = await call('add_relationship', { from: balancer.id, to: shop.id, label: 'Forwards to' })
    await expect(editor.element('Load Balancer')).toBeVisible()
    await expect(editor.relationship('Forwards to')).toBeVisible()
    expect(await call('read_diagram')).toMatchObject({
      view: { id: view.id, name: 'Deployment' },
      boxes: expect.arrayContaining([expect.objectContaining({ id: balancer.id, kind: 'infrastructureNode', technology: 'nginx', shape: 'loadBalancer' })]),
      connections: [expect.objectContaining({ id: edge.id })],
    })
    expect((await call('read_workspace')).boxes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: balancer.id, kind: 'infrastructureNode' }),
    ]))

    // The Overview's first view: the system, but neither the node nor its connection.
    await call('open_view', { view_id: 'landscape' })
    const overview = await call('read_diagram')
    expect((overview.boxes as { id: string }[]).map(({ id }) => id)).toEqual([shop.id])
    expect(overview).toMatchObject({ connections: [], relationships: [] })
    await expect(editor.element('Shop')).toBeVisible()
    await expect(editor.element('Load Balancer')).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent deploys containers in a deployment node, counts its instances and dashes a line', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const shop = await call('add_box', { name: 'Shop', kind: 'softwareSystem' })
    await call('open_view', { inside_box_id: shop.id })
    const api = await call('add_box', { name: 'API', kind: 'container', technology: 'Go' })
    const queue = await call('add_box', { name: 'Queue', kind: 'container', technology: 'NATS' })
    const edge = await call('add_relationship', { from: api.id, to: queue.id, label: 'Publishes to' })
    await call('open_view', { view_id: 'landscape' })
    await call('create_view', { name: 'Deployment' })
    const cluster = await call('add_box', { name: 'Cluster', kind: 'deploymentNode', technology: 'Kubernetes', instances: '3' })
    expect(cluster).toMatchObject({ name: 'Cluster', kind: 'deploymentNode' })
    await expect(editor.element('Cluster').getByTestId('card-instances')).toHaveText('x3')

    await call('open_view', { inside_box_id: cluster.id })
    await call('place_box', { box_id: api.id })
    await call('place_box', { box_id: queue.id })
    await call('set_relationship_line', { relationship_id: edge.id, line: 'dashed' })
    await call('edit_box', { box_id: cluster.id, instances: '1..5' })
    await expect(editor.relationship('Publishes to')).toHaveAttribute('data-line', 'dashed')
    expect(await editor.insideBoundary('API')).toBe(true)
    await expect(editor.boundaryName).toContainText('x1..5')
    expect(await call('read_diagram')).toMatchObject({
      boxes: expect.arrayContaining([expect.objectContaining({ id: api.id }), expect.objectContaining({ id: queue.id })]),
      connections: [expect.objectContaining({ id: edge.id, line: 'dashed' })],
    })
    expect((await call('read_workspace')).boxes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: cluster.id, kind: 'deploymentNode', technology: 'Kubernetes', instances: '1..5' }),
    ]))

    // A node of another environment deploys the same API once more: an instance, not a move.
    await call('open_view', { view_id: 'landscape' })
    const live = await call('create_view', { name: 'Live' })
    const region = await call('add_box', { name: 'Region', kind: 'deploymentNode', technology: 'AWS' })
    await call('open_view', { inside_box_id: region.id })
    await call('place_box', { box_id: api.id })
    await expect(editor.element('API')).toBeVisible()
    expect(await editor.insideBoundary('API')).toBe(true)
    expect(await call('read_diagram')).toMatchObject({
      boxes: [expect.objectContaining({ id: api.id, deployed_in: [cluster.id, region.id] })],
    })
    expect((await call('read_workspace')).boxes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: api.id, deployed_in: [cluster.id, region.id] }),
      expect.objectContaining({ id: queue.id, deployed_in: [cluster.id] }),
    ]))
    // Taken off the node again, the one instance goes; the container and its other instance stay.
    await call('remove_boxes_from_view', { box_ids: [api.id] })
    await expect(editor.element('API')).toHaveCount(0)
    expect((await call('read_workspace')).boxes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: api.id, deployed_in: [cluster.id] }),
    ]))
    await call('open_view', { view_id: live.id })
    await expect(editor.element('Region')).toBeVisible()
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent tells a flow as numbered steps along the model', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const customer = await call('add_box', { name: 'Customer', kind: 'person' })
    const shop = await call('add_box', { name: 'Shop', kind: 'softwareSystem' })
    const orders = await call('add_relationship', { from: customer.id, to: shop.id, label: 'Places orders in' })

    // A step needs a flow open.
    const refused = await client.callTool({ name: 'add_flow_step', arguments: { relationship_id: orders.id, text: 'Submits the cart' } })
    expect(refused.isError).toBe(true)

    const flow = await call('create_flow', { name: 'Place an order' })
    expect(flow).toMatchObject({ name: 'Place an order', kind: 'flow', title: 'Overview: Place an order' })
    await expect(editor.views).toHaveText(['Structure', 'Place an order'])
    const first = await call('add_flow_step', { relationship_id: orders.id, text: 'Submits the cart', technology: 'HTTPS' })
    expect(first).toMatchObject({ number: 1, text: 'Submits the cart', technology: 'HTTPS', from: customer.id, to: shop.id })
    const reply = await call('add_flow_step', { relationship_id: orders.id, text: 'Confirms the order', reverse: true })
    expect(reply).toMatchObject({ number: 2, from: shop.id, to: customer.id, reverse: true })
    const early = await call('add_flow_step', { relationship_id: orders.id, text: 'Opens the shop', position: 1 })
    expect(early).toMatchObject({ number: 1 })
    await call('edit_flow_step', { step_id: reply.id, text: 'Confirms the order by mail', technology: 'SMTP' })
    expect(await call('move_flow_step', { step_id: early.id, position: 3 })).toMatchObject({ number: 3 })
    await call('delete_flow_step', { step_id: early.id })
    await expect(editor.relationship('1. Submits the cart [HTTPS]')).toBeVisible()
    await expect(editor.relationship('2. Confirms the order by mail [SMTP]')).toBeVisible()
    await expect(editor.flowSteps).toHaveCount(2)

    expect(await call('read_diagram')).toMatchObject({
      view: { id: flow.id, kind: 'flow' },
      connections: [],
      flow: {
        steps: [
          { id: first.id, number: 1, relationship_id: orders.id, from: customer.id, to: shop.id, text: 'Submits the cart', technology: 'HTTPS' },
          { id: reply.id, number: 2, relationship_id: orders.id, from: shop.id, to: customer.id, text: 'Confirms the order by mail', reverse: true },
        ],
      },
    })
    expect((await call('read_workspace')).views).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'landscape', kind: 'view' }),
      expect.objectContaining({ id: flow.id, kind: 'flow', steps: [expect.objectContaining({ id: first.id }), expect.objectContaining({ id: reply.id })] }),
    ]))
    // The same flow drawn as a sequence diagram (J97): read_diagram says the style.
    expect(await call('read_diagram')).toMatchObject({ view: { style: 'collaboration' }, flow: { style: 'collaboration' } })
    expect(await call('set_flow_style', { style: 'sequence' })).toMatchObject({ view: { id: flow.id, kind: 'flow', style: 'sequence' } })
    await expect(editor.canvas.getByTestId('sequence-message')).toHaveText(['1. Submits the cart [HTTPS]', '2. Confirms the order by mail [SMTP]'])
    expect(await call('read_diagram')).toMatchObject({ view: { style: 'sequence' }, flow: { style: 'sequence' } })
    const mermaid = await call('export_diagram', { format: 'mermaid' })
    expect(mermaid.text).toContain('sequenceDiagram')
    expect(mermaid.text).toContain('Shop-->>Customer: 2. Confirms the order by mail [SMTP]')

    // A flow inside a box opens there; the Overview says nothing of the steps.
    expect(await call('create_flow', { name: 'Checkout', inside_box_id: shop.id })).toMatchObject({ kind: 'flow', scope: shop.id, title: 'Shop: Checkout' })
    await expect(editor.title).toHaveText('Shop: Checkout')
    await call('open_view', { view_id: 'landscape' })
    const overview = await call('read_diagram')
    expect(overview).toMatchObject({ view: { kind: 'view' }, relationships: [expect.objectContaining({ label: 'Places orders in' })] })
    expect(JSON.stringify(overview)).not.toContain('Submits')

    // A step deleted takes the box it alone brought off the flow; the box stays in the model.
    const payments = await call('add_box', { name: 'Payments', kind: 'softwareSystem' })
    const charges = await call('add_relationship', { from: shop.id, to: payments.id, label: 'Charges through' })
    await call('open_view', { view_id: flow.id })
    const charge = await call('add_flow_step', { relationship_id: charges.id, text: 'Charges the card' })
    expect(JSON.stringify(await call('read_diagram'))).toContain(payments.id)
    await call('delete_flow_step', { step_id: charge.id })
    expect(JSON.stringify(await call('read_diagram'))).not.toContain(payments.id)
    await call('open_view', { view_id: 'landscape' })
    expect(JSON.stringify(await call('read_diagram'))).toContain(payments.id)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent finds where a box is used and reads the dependency matrix', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const shop = await call('add_box', { name: 'Shop', kind: 'softwareSystem' })
    await call('open_view', { inside_box_id: shop.id })
    const api = await call('add_box', { name: 'API', kind: 'container' })
    const db = await call('add_box', { name: 'DB', kind: 'container' })
    const reads = await call('add_relationship', { from: api.id, to: db.id, label: 'Reads from', technology: 'SQL' })
    await call('create_view', { name: 'Runtime' })
    await call('place_box', { box_id: api.id })
    const flow = await call('create_flow', { name: 'Checkout' })
    await call('add_flow_step', { relationship_id: reads.id, text: 'Loads the cart' })

    // Reading changes nothing: the flow stays open.
    expect(await call('find_usages', { box_id: api.id })).toEqual({
      box: { id: api.id, name: 'API', kind: 'container' },
      views: [
        { view_id: `inside-${shop.id}`, title: 'Shop', as: 'card', card_id: api.id },
        { view_id: expect.any(String), title: 'Shop: Runtime', as: 'card', card_id: api.id },
      ],
      relationships: [
        { id: reads.id, from: api.id, to: db.id, label: 'Reads from', technology: 'SQL', direction: 'outgoing', end_box_id: api.id, other_box_id: db.id },
      ],
      flows: [{ view_id: flow.id, title: 'Shop: Checkout', steps: [1] }],
      deployment: [],
    })
    await expect(editor.title).toHaveText('Shop: Checkout')

    expect(await call('read_dependency_matrix', { inside_box_id: shop.id })).toEqual({
      scope: { box_id: shop.id, title: 'Shop' },
      columns: [{ box_id: api.id, name: 'API' }, { box_id: db.id, name: 'DB' }],
      rows: [
        { box_id: api.id, name: 'API', counts: [0, 1], relationships: { [db.id as string]: [reads.id] } },
        { box_id: db.id, name: 'DB', counts: [0, 0], relationships: {} },
      ],
    })
    expect(await call('read_dependency_matrix')).toMatchObject({
      scope: { box_id: null, title: 'Overview' },
      columns: [{ box_id: shop.id, name: 'Shop' }],
      rows: [{ box_id: shop.id, counts: [0] }],
    })
    // The whole model as a graph of nodes and edges (J98), to load into a graph database.
    const graph = await call('read_model_graph')
    expect(graph.nodes).toEqual(expect.arrayContaining([
      { id: api.id, name: 'API', kind: 'container', parent: shop.id },
      { id: shop.id, name: 'Shop', kind: 'softwareSystem' },
    ]))
    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges).toEqual([
      { type: 'connection', id: reads.id, from: api.id, to: db.id, label: 'Reads from', technology: 'SQL' },
      { type: 'partOf', from: api.id, to: shop.id },
      { type: 'partOf', from: db.id, to: shop.id },
    ])
    const unknown = await client.callTool({ name: 'find_usages', arguments: { box_id: 'Nowhere' } })
    expect(unknown.isError).toBe(true)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent records decisions next to the boxes they are about, and supersedes one', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const shop = await call('add_box', { name: 'Shop', kind: 'softwareSystem' })
    await call('open_view', { inside_box_id: shop.id })
    const api = await call('add_box', { name: 'API', kind: 'container' })
    const db = await call('add_box', { name: 'DB', kind: 'container' })
    const reads = await call('add_relationship', { from: api.id, to: db.id, label: 'Reads from', technology: 'SQL' })

    const first = await call('add_decision', {
      title: 'Use PostgreSQL',
      context: 'Orders need transactions.',
      decision: 'We use PostgreSQL.',
      consequences: 'We run a database server.',
      box_ids: [db.id],
      relationship_ids: [reads.id],
    })
    expect(first).toEqual({
      number: 1, adr: 'ADR-001', title: 'Use PostgreSQL', status: 'proposed', date: '2026-01-01',
      context: 'Orders need transactions.', decision: 'We use PostgreSQL.', consequences: 'We run a database server.',
      box_ids: [db.id], relationship_ids: [reads.id], supersedes: [],
    })
    expect(await call('edit_decision', { number: 1, status: 'accepted' })).toMatchObject({ status: 'accepted' })
    expect(await call('link_decision', { number: 1, box_ids: [api.id] })).toMatchObject({ box_ids: [db.id, api.id] })
    expect(await call('unlink_decision', { number: 1, box_ids: [api.id] })).toMatchObject({ box_ids: [db.id] })

    const second = await call('add_decision', { title: 'Use a managed database', box_ids: [db.id] })
    expect(second).toMatchObject({ number: 2, adr: 'ADR-002', status: 'proposed' })
    expect(await call('supersede_decision', { number: 1, by: 2 })).toMatchObject({ number: 1, status: 'superseded', superseded_by: 2 })
    await expect(editor.decisionBadge('DB')).toHaveText('2 decisions')
    await expect(editor.decisionBadge('API')).toHaveCount(0)

    expect(await call('list_decisions')).toEqual({
      decisions: [
        { number: 1, adr: 'ADR-001', title: 'Use PostgreSQL', status: 'superseded', superseded_by: 2, date: '2026-01-01', box_ids: [db.id], relationship_ids: [reads.id] },
        { number: 2, adr: 'ADR-002', title: 'Use a managed database', status: 'proposed', date: '2026-01-01', box_ids: [db.id], relationship_ids: [] },
      ],
    })
    expect(await call('list_decisions', { status: 'superseded' })).toMatchObject({ decisions: [{ number: 1 }] })
    expect(await call('read_decision', { number: 2 })).toMatchObject({ number: 2, supersedes: [1] })
    const diagram = await call('read_diagram') as { boxes: { id: string; decisions?: number[] }[] }
    expect(diagram.boxes.find((item) => item.id === db.id)?.decisions).toEqual([1, 2])
    expect(diagram.boxes.find((item) => item.id === api.id)?.decisions).toBeUndefined()

    expect((await client.callTool({ name: 'read_decision', arguments: { number: 9 } })).isError).toBe(true)
    expect((await client.callTool({ name: 'link_decision', arguments: { number: 1, box_ids: ['Nowhere'] } })).isError).toBe(true)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent colours boxes and frames, resizes a card, sticks a note and takes a card off a view', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const web = await call('add_box', { name: 'Web' })
    const api = await call('add_box', { name: 'API' })

    // A box's colour (J70).
    await call('set_box_color', { box_id: web.id, color: 'blue' })
    await editor.expectFill(editor.element('Web'), 'blue')
    expect((await call('read_diagram')).boxes).toEqual(expect.arrayContaining([expect.objectContaining({ id: web.id, fill: 'blue' })]))
    await call('set_box_color', { box_id: web.id, color: null })
    await editor.expectFill(editor.element('Web'), undefined)

    // A card's size (J68), refused where it would reach another card.
    await call('resize_box', { box_id: web.id, width: 300, height: 160 })
    expect((await call('read_diagram')).sizes).toEqual({ [web.id as string]: { width: 300, height: 160 } })
    const huge = await client.callTool({ name: 'resize_box', arguments: { box_id: web.id, width: 3000, height: 3000 } })
    expect(huge.isError).toBe(true)

    // Dragged and pulled as a person does it in the editor (#105): it lands where the editor lands
    // it, on the grid, and the sides pulled land on it too.
    const lands = (await call('where_box_lands', { box_id: api.id, x: 1003, y: 611 })) as { x: number; y: number }
    expect([lands.x % 20, lands.y % 20]).toEqual([0, 0])
    expect((await call('drag_boxes', { moves: [{ box_id: api.id, x: 1003, y: 611 }] })).moved).toEqual([{ box_id: api.id, ...lands }])
    await call('pull_box', { box_id: api.id, x: lands.x, y: lands.y, width: 247, height: 133 })
    expect(((await call('read_diagram')).sizes as Record<string, unknown>)[api.id as string]).toEqual({ width: 240, height: 140 })
    // Pulled over the other card, it keeps its size, in the editor's words.
    const web_ = ((await call('read_diagram')).positions as Record<string, { x: number; y: number }>)[web.id as string]!
    const over = await client.callTool({ name: 'pull_box', arguments: { box_id: api.id, x: Math.min(web_.x, lands.x), y: Math.min(web_.y, lands.y), width: Math.abs(lands.x - web_.x) + 240, height: Math.abs(lands.y - web_.y) + 140 } })
    expect(over.isError).toBe(true)
    expect(JSON.stringify(over.content)).toContain('would reach into another card at that size, so it keeps its size.')

    // A frame's colour and opacity (J86).
    const prod = await call('group_boxes', { box_ids: [api.id], name: 'prod', color: 'blue', opacity: 40 })
    expect(prod).toMatchObject({ colour: 'blue', opacity: 40 })
    await expect.poll(async () => (await editor.frameLook(editor.group('prod'))).line).toBe('rgb(37, 99, 235)')
    await expect.poll(async () => (await editor.groupFill('prod'))?.opacity).toBe(0.4)
    await call('edit_group', { group_id: prod.id, color: '', opacity: 100 })
    await expect(editor.group('prod')).not.toHaveAttribute('data-colour')
    await expect.poll(async () => (await editor.groupFill('prod'))?.opacity).toBe(1)

    // A sticky note stuck on a box and taken off it again (J69).
    const note = await call('add_box', { name: 'Ask legal', shape: 'stickyNote' })
    await call('attach_note', { note_id: note.id, box_id: web.id })
    await expect(editor.tethers).toHaveCount(1)
    expect((await call('read_diagram')).attached).toEqual({ [note.id as string]: web.id })
    await call('detach_note', { note_id: note.id })
    await expect(editor.tethers).toHaveCount(0)

    // A card taken off an added view stays in the workspace (J51); the first view deletes instead.
    expect((await client.callTool({ name: 'remove_boxes_from_view', arguments: { box_ids: [web.id] } })).isError).toBe(true)
    await call('create_view', { name: 'Deployment', copy: true })
    await call('remove_boxes_from_view', { box_ids: [web.id] })
    await expect(editor.element('Web')).toHaveCount(0)
    expect((await call('read_diagram')).boxes).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: web.id })]))
    expect((await call('read_workspace')).boxes).toEqual(expect.arrayContaining([expect.objectContaining({ id: web.id })]))
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent reads comments, answers them, comments itself and resolves them', async ({ editor, server, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const web = await call('add_box', { name: 'Web' })
    const api = await call('add_box', { name: 'API' })
    // Without a server the app asks for a name with the first comment.
    await editor.comment(editor.element('Web'), 'Is this cached?', server ? undefined : 'Ada')
    const [asked] = (await call('read_comments')).threads as { id: string; view: string; box_id?: string; comments: { author: string; text: string }[] }[]
    expect(asked).toMatchObject({ view: 'landscape', box_id: web.id, comments: [{ text: 'Is this cached?' }] })

    await call('reply_to_comment', { thread_id: asked!.id, text: 'Yes, for five minutes.' })
    await editor.commentPin('Is this cached?').click()
    await expect(editor.threadComments).toHaveCount(2)
    await expect(editor.threadComments.last()).toContainText('Agent')
    await expect(editor.threadComments.last()).toContainText('Yes, for five minutes.')

    const started = await call('add_comment', { box_id: api.id, text: 'Rate limits?' })
    await expect(editor.commentPin('Rate limits?')).toBeVisible()
    await call('resolve_comment', { thread_id: started.id as string, resolved: true })
    await expect(editor.commentPin('Rate limits?')).toHaveCount(0)
    expect((await call('read_comments')).threads).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: started.id, resolved: expect.objectContaining({ by: 'Agent' }) }),
    ]))
    await call('resolve_comment', { thread_id: started.id as string, resolved: false })
    await expect(editor.commentPin('Rate limits?')).toBeVisible()
    await call('delete_comment', { thread_id: started.id as string })
    await expect(editor.commentPin('Rate limits?')).toHaveCount(0)
    expect((await client.callTool({ name: 'reply_to_comment', arguments: { thread_id: 'nope', text: 'x' } })).isError).toBe(true)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent checks the diagrams against the rules of their notation and fixes what it is told', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    // Plain boxes: no notation, nothing to say.
    await call('add_box', { name: 'Note' })
    expect(await call('check_diagram')).toEqual({ rule_sets: [], hints: [] })

    // C4's shapes are checked on a view drawn in C4 (J128), here the Overview's notation taken on inside Shop.
    const shop = await call('add_box', { name: 'Shop', kind: 'softwareSystem', description: 'Sells books' })
    expect(await call('check_diagram')).toEqual({ rule_sets: [], hints: [] })
    await call('set_view_notation', { notation: 'c4' })
    await call('open_view', { inside_box_id: shop.id })
    const api = await call('add_box', { name: 'API', kind: 'container', description: 'Serves the shop' })
    const hint = {
      rule: 'c4.technology',
      rule_set: 'c4',
      severity: 'info',
      box_id: api.id,
      message: "Container 'API' has no technology: C4 asks for one on every container",
    }
    expect(await call('check_diagram')).toEqual({ rule_sets: [{ id: 'c4', name: 'C4', on: true }], hints: [hint] })
    // One view: what stands on it, or is about it.
    expect(await call('check_diagram', { view_id: `inside-${shop.id}` })).toMatchObject({ hints: [hint] })
    expect(await call('check_diagram', { view_id: 'landscape' })).toMatchObject({ hints: [] })
    expect((await client.callTool({ name: 'check_diagram', arguments: { view_id: 'nowhere' } })).isError).toBe(true)
    await expect(editor.hintMark('API')).toBeVisible()

    // "Ignore here" and a rule set's switch are tools too: each says what is left, and an undo takes it back.
    const c4 = (on: boolean) => [{ id: 'c4', name: 'C4', on }]
    expect(await call('ignore_hint', { rule: hint.rule, box_id: api.id })).toEqual({ rule_sets: c4(true), hints: [] })
    await expect(editor.hintMark('API')).toHaveCount(0)
    expect((await client.callTool({ name: 'ignore_hint', arguments: { rule: hint.rule, box_id: api.id } })).isError).toBe(true)
    await call('move_history', { action: 'undo' })
    await expect(editor.hintMark('API')).toBeVisible()
    expect(await call('switch_hints', { rule_set: 'c4', on: false })).toEqual({ rule_sets: c4(false), hints: [] })
    await expect(editor.hintMark('API')).toHaveCount(0)
    await expect(editor.hintCount).toHaveAccessibleName('Hints off')
    expect((await client.callTool({ name: 'switch_hints', arguments: { rule_set: 'uml', on: false } })).isError).toBe(true)
    expect(await call('switch_hints', { rule_set: 'c4', on: true })).toEqual({ rule_sets: c4(true), hints: [hint] })
    await expect(editor.hintMark('API')).toBeVisible()

    await call('edit_box', { box_id: api.id, technology: 'Go' })
    expect(await call('check_diagram')).toMatchObject({ hints: [] })
    await expect(editor.hintMark('API')).toHaveCount(0)
    await expect(editor.hintCount).toHaveAccessibleName('No hints')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a UML class diagram: classes with compartments, a generalization and an association', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const notation = await call('set_view_notation', { notation: 'umlClass' })
    expect(notation).toMatchObject({ view: { notation: 'umlClass' } })
    await expect(editor.notation).toHaveAccessibleName('Notation: UML class diagram')
    const party = await call('add_box', {
      name: 'Party', uml: { metaclass: 'Class', isAbstract: true, attributes: [{ name: 'name', type: 'String', visibility: 'public' }] },
    })
    const customer = await call('add_box', { name: 'Customer', uml: { metaclass: 'Class' } })
    // A C4 container is a UML class too: kind and metaclass are independent.
    const order = await call('add_box', {
      name: 'Order', kind: 'container', technology: 'Go',
      uml: { metaclass: 'Class', operations: [{ name: 'place', returnType: 'Boolean', visibility: 'public', parameters: [{ name: 'items', type: 'Item', multiplicity: '1..*' }] }] },
    })
    await expect(editor.element('Party').getByRole('list', { name: 'Attributes' })).toHaveText('+name: String')
    await expect(editor.element('Order').getByRole('list', { name: 'Operations' })).toHaveText('+place(items: Item [1..*]): Boolean')
    const wrong = await client.callTool({ name: 'add_box', arguments: { name: 'Thing', uml: { metaclass: 'Klass' } } })
    expect(wrong.isError).toBe(true)

    const general = await call('add_relationship', { from: customer.id, to: party.id, uml: { metaclass: 'Generalization' } })
    expect(general).toMatchObject({ uml: { metaclass: 'Generalization' } })
    const owns = await call('add_relationship', { from: customer.id, to: order.id, label: 'places', uml: { metaclass: 'Association', target: { multiplicity: '1..*' } } })
    await editor.expectEndMark(editor.umlRelationship('Generalization'), 'target', 'triangle')
    // UML's rules (UML 2/15): check_diagram says what breaks them, here a composite end of more than 1.
    await call('edit_relationship', { relationship_id: owns.id, uml: { metaclass: 'Association', source: { multiplicity: '1..*', aggregation: 'composite' } } })
    const checked = await call('check_diagram')
    expect(checked.rule_sets).toContainEqual({ id: 'uml', name: 'UML', on: true })
    expect((checked.hints as { rule_set: string }[]).filter((hint) => hint.rule_set === 'uml')).toEqual([{
      rule: 'uml.composite-multiplicity',
      rule_set: 'uml',
      severity: 'warning',
      relationship_id: owns.id,
      message: "The composite end at 'Customer' of Association 'Customer' to 'Order' has the multiplicity '1..*': a part belongs to one whole at a time, so UML wants at most 1 there",
    }])
    await call('edit_relationship', {
      relationship_id: owns.id, uml: { metaclass: 'Association', source: { multiplicity: '1', aggregation: 'shared' }, target: { multiplicity: '1..*', role: 'orders' } },
    })
    const association = editor.umlRelationship('Association')
    await editor.expectEndMark(association, 'source', 'hollow-diamond')
    await editor.expectEndSays(association, 'target', 'orders')
    await call('edit_box', { box_id: customer.id, uml: { metaclass: 'Class', attributes: [{ name: 'email', type: 'String', visibility: 'private' }] } })
    await expect(editor.element('Customer').getByRole('list', { name: 'Attributes' })).toHaveText('-email: String')

    expect(await call('read_diagram')).toMatchObject({
      notation: 'umlClass',
      boxes: expect.arrayContaining([expect.objectContaining({ id: order.id, kind: 'container', uml: expect.objectContaining({ metaclass: 'Class' }) })]),
      connections: expect.arrayContaining([expect.objectContaining({ id: owns.id, uml: { metaclass: 'Association', source: { multiplicity: '1', aggregation: 'shared' }, target: { multiplicity: '1..*', role: 'orders' } } })]),
    })
    const exported = await call('export_diagram', { format: 'mermaid' })
    expect(exported.text).toContain('classDiagram')
    expect(exported.text).toContain('Customer --|> Party')
    expect(exported.text).toContain('Customer "1" o-- "1..*" Order : places')
    // PlantUML (issue #41): the class diagram with the roles Mermaid has no place for.
    const plantuml = await call('export_diagram', { format: 'plantuml' })
    expect(plantuml).toMatchObject({ format: 'plantuml', file_name: expect.stringMatching(/\.puml$/) })
    expect(plantuml.text).toContain('@startuml')
    expect(plantuml.text).toContain('abstract class Party {\n  +name: String\n}')
    expect(plantuml.text).toContain('Customer --|> Party')
    expect(plantuml.text).toContain('Customer "1" o-- "orders\\n1..*" Order : places')
    // XMI (issue #36): the model in UML 2.5.1; the container that is a class keeps its kind as a stereotype.
    const xmi = await call('export_diagram', { format: 'xmi' })
    expect(xmi).toMatchObject({ format: 'xmi', file_name: expect.stringMatching(/\.xmi$/) })
    expect(xmiProblems(String(xmi.text))).toEqual([])
    const model = readXmi(String(xmi.text))
    const named = (name: string) => [...model.byId.values()].find((element) => element.local === 'packagedElement' && element.attributes.name === name)
    expect(named('Party')?.attributes).toMatchObject({ 'xmi:type': 'uml:Class', isAbstract: 'true' })
    expect(named('Order')?.attributes['xmi:type']).toBe('uml:Class')
    expect(model.root.children.find((element) => element.attributes.base_Element === named('Order')?.attributes['xmi:id'])).toMatchObject({ local: 'Container', attributes: { technology: 'Go' } })
    // With its layout (#42): a class diagram of UMLDI, each box a shape where the view has it, each line an edge.
    const laidOut = model.root.children.find((element) => element.ns === UMLDI_NS)
    expect(laidOut).toMatchObject({ local: 'UMLClassDiagram' })
    const shapes = (laidOut?.children ?? []).filter((element) => element.attributes['xmi:type'] === 'umldi:UMLShape')
    const { positions } = (await call('read_diagram')) as { positions: Record<string, { x: number; y: number }> }
    expect(Object.fromEntries(shapes.map((shape) => {
      const bounds = shape.children.find((child) => child.local === 'bounds')!.attributes
      return [shape.attributes.modelElement, { x: Number(bounds.x), y: Number(bounds.y) }]
    }))).toEqual(positions)
    expect((laidOut?.children ?? []).filter((element) => element.attributes['xmi:type'] === 'umldi:UMLEdge').length).toBeGreaterThan(0)

    // Nothing in UML any more: a plain container again, the line a plain relationship.
    await call('edit_box', { box_id: order.id, uml: null })
    await call('edit_relationship', { relationship_id: general.id, uml: null })
    await expect(editor.element('Order').getByRole('list', { name: 'Operations' })).toHaveCount(0)
    await expect(editor.umlRelationship('Generalization')).toHaveCount(0)
    // A view in no UML notation has no PlantUML: the agent is told why.
    await call('set_view_notation', { notation: 'none' })
    const refused = await client.callTool({ name: 'export_diagram', arguments: { format: 'plantuml' } })
    expect(refused.isError).toBe(true)
    expect(JSON.stringify(refused.content)).toContain('UML')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a SysML general view: part defs with an attribute, a part typed by a definition, a specialization', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    expect(await call('set_view_notation', { notation: 'sysmlGeneral' })).toMatchObject({ view: { notation: 'sysmlGeneral' } })
    const vehicle = await call('add_box', { name: 'Vehicle', sysml: { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }] } })
    expect(vehicle).toMatchObject({ sysml: { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }] } })
    const engine = await call('add_box', { name: 'Engine', sysml: { metaclass: 'PartDefinition' } })
    await expect(editor.element('Vehicle').getByRole('list', { name: 'attributes' }).getByRole('listitem')).toHaveText(['mass : Real'])
    // What is no SysML is refused in words.
    const wrong = await client.callTool({ name: 'add_box', arguments: { name: 'Thing', sysml: { metaclass: 'Block' } } })
    expect(wrong.isError).toBe(true)
    // A part inside Vehicle, typed by Engine: by name, and by a line of its own.
    await call('open_view', { inside_box_id: vehicle.id })
    const part = await call('add_box', { name: 'engine', sysml: { metaclass: 'PartUsage', type: 'Engine', multiplicity: '1' } })
    await expect(editor.nameOf(editor.element('engine'))).toHaveText('engine : Engine[1]')
    await call('open_view', { view_id: 'landscape' })
    const sports = await call('add_box', { name: 'SportsCar', sysml: { metaclass: 'PartDefinition' } })
    const special = await call('add_relationship', { from: sports.id, to: vehicle.id, sysml: { metaclass: 'Specialization' } })
    expect(special).toMatchObject({ sysml: { metaclass: 'Specialization' } })
    await editor.expectEndMark(editor.sysmlRelationship('Specialization'), 'target', 'triangle')
    // SysML's hints (SysML 9/10): check_diagram says them, never refusing; Real is the standard library's, not checked.
    expect(await call('check_diagram')).toEqual({
      rule_sets: [{ id: 'sysml', name: 'SysML', on: true }],
      hints: [{
        rule: 'sysml.library-name',
        rule_set: 'sysml',
        severity: 'info',
        box_id: vehicle.id,
        message: "Attribute 'mass' of Part def 'Vehicle' is typed by 'Real', from the standard library (ScalarValues), not checked",
      }],
    })
    // Changed and taken off as a whole; UML data is another matter.
    await call('edit_relationship', { relationship_id: special.id, sysml: { metaclass: 'Dependency' } })
    await editor.expectEndMark(editor.sysmlRelationship('Dependency'), 'target', 'arrow')
    await call('edit_box', { box_id: engine.id, sysml: { metaclass: 'PartDefinition', isAbstract: true, doc: 'What drives it.' } })
    const read = await call('read_workspace')
    expect(read).toMatchObject({
      boxes: expect.arrayContaining([
        expect.objectContaining({ id: engine.id, sysml: { metaclass: 'PartDefinition', isAbstract: true, doc: 'What drives it.' } }),
        expect.objectContaining({ id: part.id, parent: vehicle.id, sysml: { metaclass: 'PartUsage', type: 'Engine', multiplicity: '1' } }),
      ]),
      relationships: expect.arrayContaining([expect.objectContaining({ id: special.id, sysml: { metaclass: 'Dependency' } })]),
    })
    await call('edit_relationship', { relationship_id: special.id, sysml: null })
    await expect(editor.sysmlRelationship('Dependency')).toHaveCount(0)
    await call('edit_box', { box_id: engine.id, sysml: null })
    await expect(editor.element('Engine').getByTestId('sysml-keyword')).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws SysML requirements: ids, text, a subject, a constraint, stakeholders, concerns and frames; a satisfy and a verify; reads the grid of requirements', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    await call('set_view_notation', { notation: 'sysmlGeneral' })
    const vehicle = await call('add_box', { name: 'vehicle', sysml: { metaclass: 'PartUsage' } })
    const test = await call('add_box', { name: 'massTest', sysml: { metaclass: 'PartUsage' } })
    const requirement = await call('add_box', {
      name: 'massLimit',
      sysml: {
        metaclass: 'RequirementUsage', shortName: 'R1', doc: 'The vehicle shall weigh at most 2000 kg.', subject: { name: 'v', type: 'Vehicle' }, require: [{ expression: 'v.mass <= 2000' }],
        stakeholders: [{ name: 'owner', type: 'Owner' }], concerns: [{ name: 'weight', type: 'Weight' }], frames: ['economy'],
      },
    })
    expect(requirement).toMatchObject({
      sysml: { metaclass: 'RequirementUsage', shortName: 'R1', subject: { name: 'v', type: 'Vehicle' }, require: [{ expression: 'v.mass <= 2000' }], stakeholders: [{ name: 'owner', type: 'Owner' }], concerns: [{ name: 'weight', type: 'Weight' }], frames: ['economy'] },
    })
    await expect(editor.nameOf(editor.element('massLimit'))).toHaveText('<R1> massLimit')
    await expect(editor.element('massLimit').getByRole('list', { name: 'require constraints' }).getByRole('listitem')).toHaveText(['{ v.mass <= 2000 }'])
    // Its stakeholders, its concerns and the concerns it frames: rows of their compartments.
    await expect(editor.element('massLimit').getByRole('list', { name: 'stakeholders' }).getByRole('listitem')).toHaveText(['owner : Owner'])
    await expect(editor.element('massLimit').getByRole('list', { name: 'concerns' }).getByRole('listitem')).toHaveText(['weight : Weight'])
    await expect(editor.element('massLimit').getByRole('list', { name: 'frames' }).getByRole('listitem')).toHaveText(['economy'])
    const satisfy = await call('add_relationship', { from: vehicle.id, to: requirement.id, sysml: { metaclass: 'Satisfy' } })
    expect(satisfy).toMatchObject({ sysml: { metaclass: 'Satisfy' } })
    await call('add_relationship', { from: test.id, to: requirement.id, sysml: { metaclass: 'Verify' } })
    await expect(editor.line('vehicle to massLimit: «satisfy»')).toBeVisible()
    await expect(editor.line('massTest to massLimit: «verify»')).toBeVisible()
    // A constraint, edited: its expression on its card.
    const constraint = await call('add_box', { name: 'Fuelled', sysml: { metaclass: 'ConstraintDefinition', expression: 'fuel > 0' } })
    await call('edit_box', { box_id: constraint.id, sysml: { metaclass: 'ConstraintDefinition', expression: 'fuel >= 1' } })
    await expect(editor.element('Fuelled').getByRole('list', { name: 'expression' }).getByRole('listitem')).toHaveText(['{ fuel >= 1 }'])
    // A require that names what it requires (SysML 7/10): a dashed line with «require».
    expect(await call('add_relationship', { from: requirement.id, to: constraint.id, sysml: { metaclass: 'Require' } })).toMatchObject({ sysml: { metaclass: 'Require' } })
    await expect(editor.line('massLimit to Fuelled: «require»')).toBeVisible()
    // An assume that names what it assumes, with how many (#103): «assume» and its multiplicity on the line.
    expect(await call('add_relationship', { from: requirement.id, to: constraint.id, sysml: { metaclass: 'Assume', multiplicity: '1' } })).toMatchObject({ sysml: { metaclass: 'Assume', multiplicity: '1' } })
    await expect(editor.line('massLimit to Fuelled: «assume» [1]')).toBeVisible()
    // A viewpoint (#103), a requirement too: its stakeholders and the concerns it frames are rows of its card.
    const viewpoint = await call('add_box', { name: 'structure', sysml: { metaclass: 'ViewpointUsage', stakeholders: [{ name: 'se', type: 'Engineer' }], frames: ['modularity'] } })
    expect(viewpoint).toMatchObject({ sysml: { metaclass: 'ViewpointUsage', stakeholders: [{ name: 'se', type: 'Engineer' }], frames: ['modularity'] } })
    await expect(editor.element('structure').getByTestId('sysml-keyword')).toHaveText('«viewpoint»')
    await expect(editor.element('structure').getByRole('list', { name: 'stakeholders' }).getByRole('listitem')).toHaveText(['se : Engineer'])
    await expect(editor.element('structure').getByRole('list', { name: 'frames' }).getByRole('listitem')).toHaveText(['modularity'])
    // The grid of requirements, as the dialog shows it.
    expect(await call('read_requirements')).toEqual({
      requirements: [{
        box_id: requirement.id,
        id: 'R1',
        name: 'massLimit',
        metaclass: 'RequirementUsage',
        text: 'The vehicle shall weigh at most 2000 kg.',
        satisfied_by: [{ box_id: vehicle.id, name: 'vehicle' }],
        verified_by: [{ box_id: test.id, name: 'massTest' }],
      }],
    })
    // A satisfy that ends at no requirement: a hint, nothing refused.
    await call('add_relationship', { from: test.id, to: vehicle.id, sysml: { metaclass: 'Satisfy' } })
    expect(await call('check_diagram')).toMatchObject({
      hints: [expect.objectContaining({ rule: 'sysml.requirement-end', message: "Satisfy 'massTest' to 'vehicle' ends at Part 'vehicle', which is no requirement: SysML's satisfy ends at a requirement" })],
    })
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws SysML behaviour: an action flow with a fork, parameters, a pin and a perform, a state machine with a guarded transition', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    // An action def with its parameters as pins; it opens onto an action flow view.
    const power = await call('add_box', { name: 'ProvidePower', sysml: { metaclass: 'ActionDefinition', parameters: [{ name: 'fuel', type: 'Fuel', direction: 'in' }] } })
    await expect(editor.element('ProvidePower').getByRole('list', { name: 'parameters' }).getByRole('listitem')).toHaveText(['in fuel : Fuel'])
    expect(await call('open_view', { inside_box_id: power.id })).toMatchObject({ view: { notation: 'sysmlActionFlow' } })
    // A parameter of its own: a pin on the action's frame, its direction the arrow in it.
    const torque = await call('add_box', { name: 'torque', sysml: { metaclass: 'ItemUsage', type: 'Torque', direction: 'out', isParameter: true } })
    expect(torque).toMatchObject({ sysml: { metaclass: 'ItemUsage', type: 'Torque', direction: 'out', isParameter: true } })
    await editor.expectPortDirection(editor.element('torque'), 'out', editor.boundary)
    // On the right of the frame, as SysML draws an out pin, not where the card would have gone (#103).
    const offRight = async () => {
      const [pin, frame] = [(await editor.element('torque').boundingBox())!, (await editor.boundary.boundingBox())!]
      return Math.abs(pin.x + pin.width / 2 - (frame.x + frame.width))
    }
    await expect.poll(offRight).toBeLessThan(3)
    // Written in its action, after the parameter of the compartment.
    await call('open_view', { view_id: 'landscape' })
    expect((await call('export_diagram', { format: 'sysml' })).text).toContain('action def ProvidePower {\n    in item fuel : Fuel;\n    out item torque : Torque;\n}\n')
    await call('open_view', { inside_box_id: power.id })
    const start = await call('add_box', { name: 'start', sysml: { metaclass: 'StartNode' } })
    const fork = await call('add_box', { name: 'split', sysml: { metaclass: 'ForkNode' } })
    const cool = await call('add_box', { name: 'cool', sysml: { metaclass: 'ActionUsage' } })
    await editor.expectNode(editor.element('split'), 'ForkNode')
    await call('add_relationship', { from: start.id, to: fork.id, sysml: { metaclass: 'Succession' } })
    const guarded = await call('add_relationship', { from: fork.id, to: cool.id, sysml: { metaclass: 'Succession', guard: 'hot' } })
    expect(guarded).toMatchObject({ label: '[hot]', sysml: { metaclass: 'Succession', guard: 'hot' } })
    await expect(editor.sysmlRelationship('Succession')).toHaveCount(2)
    // A perform names the action it performs.
    const again = await call('add_box', { name: 'again', sysml: { metaclass: 'PerformActionUsage', performs: 'cool' } })
    expect(again).toMatchObject({ sysml: { metaclass: 'PerformActionUsage', performs: 'cool' } })
    expect((await call('export_diagram', { format: 'sysml' })).text).toContain('perform action again ::> cool;')
    // A state def with its states; a transition says its trigger and guard on its line.
    await call('open_view', { view_id: 'landscape' })
    const states = await call('add_box', { name: 'VehicleStates', sysml: { metaclass: 'StateDefinition' } })
    expect(await call('open_view', { inside_box_id: states.id })).toMatchObject({ view: { notation: 'sysmlStateTransition' } })
    const off = await call('add_box', { name: 'Off', sysml: { metaclass: 'StateUsage' } })
    const on = await call('add_box', { name: 'On', sysml: { metaclass: 'StateUsage', entry: 'action ignite' } })
    await expect(editor.element('On').getByRole('list', { name: 'actions' }).getByRole('listitem')).toHaveText(['entry action ignite'])
    const transition = await call('add_relationship', { from: off.id, to: on.id, sysml: { metaclass: 'Transition', trigger: 'StartSignal', guard: 'fuelOk' } })
    expect(transition).toMatchObject({ label: 'StartSignal [fuelOk]' })
    await call('edit_relationship', { relationship_id: transition.id, sysml: { metaclass: 'Transition', trigger: 'StartSignal', effect: 'action report' } })
    expect(await call('read_workspace')).toMatchObject({
      relationships: expect.arrayContaining([expect.objectContaining({ id: transition.id, label: 'StartSignal / action report', sysml: { metaclass: 'Transition', trigger: 'StartSignal', effect: 'action report' } })]),
    })
    // Written as SysML v2: the transition in its state def.
    const exported = await call('export_diagram', { format: 'sysml' })
    expect(exported.text).toContain('transition first Off accept StartSignal do action report then On;')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a SysML interconnection view: parts with ports, a flow of an item between ports, its ends as feature chains', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    expect(await call('set_view_notation', { notation: 'sysmlInterconnection' })).toMatchObject({ view: { notation: 'sysmlInterconnection' } })
    const car = await call('add_box', { name: 'Car', sysml: { metaclass: 'PartDefinition' } })
    // Inside Car: the tank and the engine, each with a port on its border.
    await call('open_view', { inside_box_id: car.id })
    const tank = await call('add_box', { name: 'tank', sysml: { metaclass: 'PartUsage' } })
    const engine = await call('add_box', { name: 'engine', sysml: { metaclass: 'PartUsage' } })
    await call('open_view', { inside_box_id: tank.id })
    const out = await call('add_box', { name: 'fuelOut', sysml: { metaclass: 'PortUsage', direction: 'out' } })
    await call('open_view', { inside_box_id: engine.id })
    const inlet = await call('add_box', { name: 'fuelIn', sysml: { metaclass: 'PortUsage', direction: 'in', type: 'FuelPort', isConjugated: true } })
    await call('open_view', { inside_box_id: car.id })
    await expect(editor.notation).toHaveAccessibleName('Notation: SysML interconnection view')
    // Fuel flows from the tank's port to the engine's: the item on the line, an arrow the way it flows, the ends as chains.
    const flow = await call('add_relationship', { from: out.id, to: inlet.id, sysml: { metaclass: 'FlowUsage', item: 'Fuel', sourceChain: 'tank.fuelOut', targetChain: 'engine.fuelIn' } })
    expect(flow).toMatchObject({ sysml: { metaclass: 'FlowUsage', item: 'Fuel', sourceChain: 'tank.fuelOut', targetChain: 'engine.fuelIn' } })
    await expect(editor.sysmlRelationship('FlowUsage')).toHaveAccessibleName('fuelOut to fuelIn: of Fuel')
    await editor.expectEndMark(editor.sysmlRelationship('FlowUsage'), 'target', 'filled-arrow')
    await editor.expectPortDirection(editor.element('fuelIn'), 'in', editor.element('engine'))
    // Made an interface typed by an interface def, named; written in its context, Car.
    await call('edit_relationship', { relationship_id: flow.id, label: 'hose', sysml: { metaclass: 'InterfaceUsage', type: 'FuelLine' } })
    await expect(editor.sysmlRelationship('InterfaceUsage')).toHaveAccessibleName('fuelOut to fuelIn: «interface» hose : FuelLine')
    await call('open_view', { view_id: 'landscape' })
    const written = await call('export_diagram', { format: 'sysml' })
    expect(written.text).toContain('part def Car {\n    part tank {\n        out port fuelOut;\n    }\n    part engine {\n        in port fuelIn : ~FuelPort;\n    }\n    interface hose : FuelLine connect tank.fuelOut to engine.fuelIn;\n}\n')
    // A connection of three ends: its junction a diamond, with a line to each end, in order; written as one statement.
    // Two ends named, one with a multiplicity, and fuel carried between them: drawn on their lines, written in its body.
    await call('open_view', { inside_box_id: car.id })
    const bus = await call('add_box', { name: 'bus', sysml: { metaclass: 'ConnectionUsage', type: 'Bus', multiplicity: '2', flows: [{ item: 'Fuel', from: 's', to: 'd' }] } })
    expect(bus).toMatchObject({ sysml: { flows: [{ kind: 'flow', item: 'Fuel', from: 's', to: 'd' }] } })
    for (const [end, label, multiplicity] of [[tank, 's', '1'], [engine, 'd', undefined], [inlet, undefined, undefined]] as const) {
      await call('add_relationship', { from: bus.id, to: end.id, ...(label && { label }), sysml: { metaclass: 'EndFeatureMembership', ...(multiplicity && { multiplicity }) } })
    }
    await editor.expectNode(editor.element('bus'), 'ConnectionUsage')
    await expect(editor.junctionNameOf(editor.element('bus'))).toHaveText('bus : Bus[2]; flow of Fuel')
    await expect(editor.sysmlRelationship('EndFeatureMembership')).toHaveCount(3)
    await expect.poll(() => editor.flowsAlong(editor.line('bus to tank: [1] s'))).toEqual(['back'])
    await expect.poll(() => editor.flowsAlong(editor.line('bus to engine: d'))).toEqual(['forward'])
    // Fuel flows along a connection from the tank to the engine, a message back: said on its line, written in its body.
    const feed = await call('add_relationship', { from: tank.id, to: engine.id, label: 'feed', sysml: { metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'message', item: 'Ping', isReversed: true }] } })
    expect(feed).toMatchObject({ sysml: { metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'message', item: 'Ping', isReversed: true }] } })
    await expect.poll(() => editor.flowsAlong(editor.line('tank to engine: feed; flow of Fuel; message of Ping'))).toHaveLength(2)
    await call('open_view', { view_id: 'landscape' })
    const carried = (await call('export_diagram', { format: 'sysml' })).text
    expect(carried).toContain('    connection bus[2] : Bus connect ([1] s ::> tank, d ::> engine, engine.fuelIn) {\n        flow of Fuel from s.self to d.self;\n    }\n')
    expect(carried).toContain('    connection feed connect tank to engine {\n        flow of Fuel from source.self to target.self;\n        message of Ping from target to source;\n    }\n')
    // A connection between two definitions is no connection of features: check_diagram says so of each end, nothing refused.
    const other = await call('add_box', { name: 'Engine', sysml: { metaclass: 'PartDefinition' } })
    const wrong = await call('add_relationship', { from: car.id, to: other.id, sysml: { metaclass: 'ConnectionUsage' } })
    const checked = await call('check_diagram')
    expect((checked.hints as { rule: string }[]).filter((hint) => hint.rule === 'sysml.connection-end')).toEqual([
      expect.objectContaining({ relationship_id: wrong.id, message: expect.stringContaining("Connection 'Car' to 'Engine' starts at Part def 'Car', which is no feature of its context") }),
      expect.objectContaining({ relationship_id: wrong.id, message: expect.stringContaining("ends at Part def 'Engine', which is no feature of its context") }),
    ])
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws SysML cases and a sequence: a use case with its actor and an include, a verification case verifying a requirement, messages on a SysML sequence view', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    await call('set_view_notation', { notation: 'sysmlGeneral' })
    const drive = await call('add_box', { name: 'Drive', sysml: { metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' }, objective: 'Get there.' } })
    expect(drive).toMatchObject({ sysml: { metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' }, objective: 'Get there.' } })
    await expect(editor.element('Drive').getByRole('list', { name: 'objective' }).getByRole('listitem')).toHaveText(['Get there.'])
    const start = await call('add_box', { name: 'Start', sysml: { metaclass: 'UseCaseDefinition' } })
    expect(await call('add_relationship', { from: drive.id, to: start.id, sysml: { metaclass: 'Include' } })).toMatchObject({ sysml: { metaclass: 'Include' } })
    await expect(editor.line('Drive to Start: «include»')).toBeVisible()
    // The actor stands in its use case, a stick figure.
    await call('open_view', { inside_box_id: drive.id })
    await call('add_box', { name: 'driver', sysml: { metaclass: 'ActorUsage', type: 'Driver' } })
    await expect(await editor.stickFigureOf(editor.element('driver'))).toBeVisible()
    await call('open_view', { view_id: 'landscape' })
    // A verification case verifies a requirement: the grid says it.
    const requirement = await call('add_box', { name: 'massLimit', sysml: { metaclass: 'RequirementUsage', shortName: 'R1' } })
    const test = await call('add_box', { name: 'MassTest', sysml: { metaclass: 'VerificationCaseDefinition' } })
    await call('add_relationship', { from: test.id, to: requirement.id, sysml: { metaclass: 'Verify' } })
    expect(await call('read_requirements')).toMatchObject({ requirements: [{ box_id: requirement.id, verified_by: [{ box_id: test.id, name: 'MassTest' }] }] })
    expect(await call('export_diagram', { format: 'sysml' })).toMatchObject({ text: expect.stringContaining('verification def MassTest {\n    objective {\n        verify massLimit;\n    }\n}\n') })
    // A SysML sequence view, through the sequence tools: two lifelines and a message, written as SysML writes it.
    const sequence = await call('create_interaction', { name: 'Start up', notation: 'sysmlSequence' })
    expect(sequence).toMatchObject({ name: 'Start up', notation: 'sysmlSequence' })
    const person = await call('add_box', { name: 'person', sysml: { metaclass: 'PartUsage' } })
    const car = await call('add_box', { name: 'car', sysml: { metaclass: 'PartUsage' } })
    await call('add_message', { from: person.id, to: car.id, kind: 'async', text: 'start of StartCmd' })
    await expect(editor.interactionMessages).toHaveText(['start of StartCmd'])
    expect(await call('export_diagram', { format: 'sysml' })).toMatchObject({ text: expect.stringContaining('part person;\n\npart car;\n\nmessage start of StartCmd from person to car;\n') })
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a SysML allocation between two parts, and a SysML view that exposes them', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    await call('set_view_notation', { notation: 'sysmlGeneral' })
    const logical = await call('add_box', { name: 'torqueGenerator', sysml: { metaclass: 'PartUsage' } })
    const physical = await call('add_box', { name: 'engine', sysml: { metaclass: 'PartUsage' } })
    await call('add_box', { name: 'alternator', sysml: { metaclass: 'PartUsage' } })
    // An allocation: a line with «allocate», typed by the allocation def it is of.
    const allocation = await call('add_relationship', { from: logical.id, to: physical.id, label: 'torque', sysml: { metaclass: 'AllocationUsage', type: 'LogicalToPhysical' } })
    expect(allocation).toMatchObject({ label: 'torque', sysml: { metaclass: 'AllocationUsage', type: 'LogicalToPhysical' } })
    await expect(editor.line('torqueGenerator to engine: «allocate» torque : LogicalToPhysical')).toBeVisible()
    await editor.expectEndMark(editor.sysmlRelationship('AllocationUsage'), 'target', 'arrow')
    // A SysML view that exposes two of the parts: a view of its own with them on it, and its SysML data.
    const view = await call('create_view', { name: 'allocations', sysml: { expose: [logical.id, physical.id], render: 'Views::asInterconnectionDiagram' } })
    expect(view).toMatchObject({ name: 'allocations', sysml: { metaclass: 'ViewUsage', render: 'Views::asInterconnectionDiagram' } })
    await expect(editor.element('torqueGenerator')).toBeVisible()
    await expect(editor.element('engine')).toBeVisible()
    await expect(editor.element('alternator')).toHaveCount(0)
    await expect(editor.sysmlRelationship('AllocationUsage')).toHaveCount(1)
    // Written as SysML v2 from the Overview: the allocation, and the view with what it exposes.
    await call('open_view', { view_id: 'landscape' })
    const exported = await call('export_diagram', { format: 'sysml' })
    expect(exported.text).toContain('allocation torque : LogicalToPhysical allocate torqueGenerator to engine;')
    expect(exported.text).toContain('view allocations {\n    expose torqueGenerator;\n    expose engine;\n    render Views::asInterconnectionDiagram;\n}')
    // The view changed after it is made: a filter that does not read is refused with why; one that reads is applied to its boxes.
    const refused = await client.callTool({ name: 'create_view', arguments: { view_id: view.id, sysml: { filters: ['@@'] } } })
    expect(refused.isError).toBe(true)
    expect(JSON.stringify(refused.content)).toContain("The filter '@@' does not read as a SysML expression")
    const changed = await call('create_view', { view_id: view.id, sysml: { filters: ['@SysML::PartDefinition'], viewpoints: ['satisfy requirement allocated : AllocationConcern;'] } })
    expect(changed).toMatchObject({ id: view.id, boxes: [], sysml: { filters: ['@SysML::PartDefinition'], viewpoints: ['satisfy requirement allocated : AllocationConcern;'] } })
    await call('open_view', { view_id: view.id })
    await expect(editor.element('torqueGenerator')).toHaveCount(0)
    await call('open_view', { view_id: 'landscape' })
    expect((await call('export_diagram', { format: 'sysml' })).text).toContain(
      'view allocations {\n    filter @SysML::PartDefinition;\n    satisfy requirement allocated : AllocationConcern;\n    render Views::asInterconnectionDiagram;\n}',
    )
    // Its doc and aliases, and made a view def (#103): written as its first members, the keyword with def.
    expect(await call('create_view', { view_id: view.id, sysml: { doc: 'Where torque goes.', aliases: ['T for torqueGenerator'], metaclass: 'ViewDefinition' } })).toMatchObject({
      id: view.id, sysml: { metaclass: 'ViewDefinition', doc: 'Where torque goes.', aliases: ['T for torqueGenerator'] },
    })
    expect((await call('export_diagram', { format: 'sysml' })).text).toContain('view def allocations {\n    doc /* Where torque goes. */\n    alias T for torqueGenerator;\n    filter @SysML::PartDefinition;\n')
    // Moved into a box: a view of it now, written in it.
    expect(await call('create_view', { view_id: view.id, inside_box_id: logical.id })).toMatchObject({ id: view.id, scope: logical.id })
    expect((await call('export_diagram', { format: 'sysml' })).text).toContain('part torqueGenerator {\n    view def allocations {\n')
    // Made with a filter: applied to what it exposes at once.
    expect(await call('create_view', { name: 'parts', sysml: { expose: [physical.id], filters: ['istype SysML::PartUsage and not @Hazard'] } })).toMatchObject({ name: 'parts', sysml: { filters: ['istype SysML::PartUsage and not @Hazard'] } })
    await expect(editor.element('engine')).toBeVisible()
    expect(await call('create_view', { name: 'defs', sysml: { expose: [physical.id], filters: ['@SysML::PartDefinition'] } })).toMatchObject({ name: 'defs' })
    await expect(editor.element('engine')).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent imports SysML v2 text: packages with what is in them, as one change; text that does not read is refused with its line', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const text = 'package Vehicles {\n    part def Vehicle {\n        attribute mass : Real;\n        part engine : Engine;\n    }\n    part def Engine;\n    calc def Drive;\n}\n'
    const imported = await call('import_sysml', { text })
    // The boxes it made, each with its metaclass and the box it stands in; what is no box is counted.
    const boxes = imported.boxes as { id: string; name: string; metaclass: string; parent?: string }[]
    expect(boxes.map((box) => [box.name, box.metaclass])).toEqual([['Vehicles', 'Package'], ['Vehicle', 'PartDefinition'], ['engine', 'PartUsage'], ['Engine', 'PartDefinition']])
    const [vehicles, vehicle, engine] = boxes
    expect(vehicle!.parent).toBe(vehicles!.id)
    expect(engine!.parent).toBe(vehicle!.id)
    expect(imported).toMatchObject({ kept: 1 })
    await expect(editor.element('Vehicles')).toBeVisible()
    const read = await call('read_workspace')
    expect(read).toMatchObject({
      boxes: expect.arrayContaining([
        expect.objectContaining({ id: vehicle!.id, sysml: expect.objectContaining({ metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }], origin: expect.objectContaining({ qualifiedName: 'Vehicles::Vehicle' }) }) }),
        expect.objectContaining({ id: vehicles!.id, sysml: expect.objectContaining({ metaclass: 'Package', unmapped: ['calc def Drive;'] }) }),
      ]),
    })
    // Exported as SysML v2 unedited: the text as it came in, byte for byte; renamed, that name alone changes.
    expect(await call('export_diagram', { format: 'sysml' })).toEqual({ file_name: expect.stringMatching(/\.sysml$/), format: 'sysml', text })
    await call('edit_box', { box_id: engine!.id, name: 'motor' })
    expect(await call('export_diagram', { format: 'sysml' })).toMatchObject({ text: text.replace('part engine', 'part motor') })
    await call('move_history', { action: 'undo' })
    // One undo takes it all back.
    await call('move_history', { action: 'undo' })
    await expect(editor.element('Vehicles')).toHaveCount(0)
    // Text that does not read: refused with its line and column, nothing imported.
    const broken = await client.callTool({ name: 'import_sysml', arguments: { text: 'package P {\n    part x : ;\n}' } })
    expect(broken.isError).toBe(true)
    expect(JSON.stringify(broken.content)).toContain('Line 2, column 14')
    await expect(editor.element('P')).toHaveCount(0)
    // A folder's files (J150): read as one model, a name of one file found in another; the boxes in the files' order.
    const folder = await call('import_sysml', { files: [{ name: 'garage/cars/SportsCar.sysml', text: 'part def SportsCar :> Vehicle;\n' }, { name: 'garage/Vehicle.sysml', text: 'part def Vehicle;\n' }] })
    expect((folder.boxes as { name: string; metaclass: string }[]).map((box) => [box.name, box.metaclass])).toEqual([['Vehicle', 'PartDefinition'], ['SportsCar', 'PartDefinition']])
    await expect(await editor.drawn(editor.sysmlRelationship('Specialization'))).toBeVisible()
    // A file of them that does not read is named, with its line and column; nothing imported.
    const brokenFile = await client.callTool({ name: 'import_sysml', arguments: { files: [{ name: 'a.sysml', text: 'part def A;\n' }, { name: 'b.sysml', text: 'package P {\n    part x : ;\n}' }] } })
    expect(brokenFile.isError).toBe(true)
    expect(JSON.stringify(brokenFile.content)).toContain('b.sysml, line 2, column 14')
    await expect(editor.element('A')).toHaveCount(0)
    // A header that names a box in vain: the line left out is told (J141).
    const lost = await call('import_sysml', { text: 'part def Car {\n    part def Motor;\n}\npart def Bus :> Motor, Parts::Part;\n' })
    expect(lost.left_out).toEqual(['Bus refers to Motor, which could not be found; the line was left out.'])
    expect(folder).not.toHaveProperty('left_out')
    // Text or files, not both.
    const both = await client.callTool({ name: 'import_sysml', arguments: { text: 'part def A;', files: [{ name: 'b.sysml', text: 'part def B;' }] } })
    expect(both.isError).toBe(true)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a UML use case diagram: an actor, use cases in their subject, an include and an extend', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    // The actor outside the subject, the use cases inside it: a box opened, its frame the subject's.
    const customer = await call('add_box', { name: 'Customer', kind: 'person', uml: { metaclass: 'Actor' } })
    const shop = await call('add_box', { name: 'Shop', kind: 'softwareSystem' })
    await call('open_view', { inside_box_id: shop.id })
    expect(await call('set_view_notation', { notation: 'umlUseCase' })).toMatchObject({ view: { notation: 'umlUseCase' } })
    await expect(editor.notation).toHaveAccessibleName('Notation: UML use case diagram')
    const order = await call('add_box', { name: 'Place order', shape: 'circle', uml: { metaclass: 'UseCase' } })
    const pay = await call('add_box', { name: 'Pay', shape: 'circle', uml: { metaclass: 'UseCase' } })
    const voucher = await call('add_box', { name: 'Apply voucher', shape: 'circle', uml: { metaclass: 'UseCase' } })
    await call('place_box', { box_id: customer.id })
    await call('add_relationship', { from: customer.id, to: order.id, uml: { metaclass: 'Association' } })
    await call('add_relationship', { from: order.id, to: pay.id, uml: { metaclass: 'Include' } })
    const extend = await call('add_relationship', { from: voucher.id, to: pay.id, uml: { metaclass: 'Extend' } })
    await call('edit_relationship', { relationship_id: extend.id, uml: { metaclass: 'Extend', extensionPoint: 'Discount' } })
    await expect(editor.umlRelationship('Include')).toContainText('«include»')
    await expect(editor.umlRelationship('Extend')).toContainText('«extend» (Discount)')
    expect(await call('read_diagram')).toMatchObject({
      notation: 'umlUseCase',
      boxes: expect.arrayContaining([expect.objectContaining({ id: customer.id, kind: 'person', uml: { metaclass: 'Actor' } })]),
      connections: expect.arrayContaining([expect.objectContaining({ id: extend.id, uml: { metaclass: 'Extend', extensionPoint: 'Discount' } })]),
    })
    const plantuml = await call('export_diagram', { format: 'plantuml' })
    expect(plantuml.text).toContain('\nactor Customer\n')
    expect(plantuml.text).toContain('\nrectangle Shop {\n  usecase "Place order" as Placeorder\n')
    expect(plantuml.text).toContain('\nApplyvoucher ..> Pay : <<extend>> (Discount)\n')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a UML sequence diagram: lifelines, messages, an alt fragment, and moves and deletes them', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const customer = await call('add_box', { name: 'Customer', kind: 'person' })
    const shop = await call('add_box', { name: 'Shop', uml: { metaclass: 'Class', operations: [{ name: 'placeOrder' }] } })
    // A message needs a sequence diagram open.
    const early = await client.callTool({ name: 'add_message', arguments: { from: customer.id, to: shop.id, kind: 'sync', text: 'placeOrder()' } })
    expect(early.isError).toBe(true)
    expect(JSON.stringify(early.content)).toContain('create_interaction')

    const made = await call('create_interaction', { name: 'Checkout', lifeline_box_ids: [customer.id, shop.id] })
    expect(made).toMatchObject({ name: 'Checkout', kind: 'interaction', notation: 'umlSequence' })
    await expect(page.getByRole('complementary', { name: 'Sequence' })).toBeVisible()
    // A box added to a sequence diagram is a lifeline of it.
    const order = await call('add_box', { name: 'Order', kind: 'container' })
    const placed = await call('add_message', { from: customer.id, to: shop.id, kind: 'sync', text: 'placeOrder()', operation: 'placeOrder' })
    expect(placed).toMatchObject({ number: 1, kind: 'sync', from: customer.id, to: shop.id, operation: 'placeOrder' })
    // An operation the receiver has not got is refused, with the ones it has.
    const unknown = await client.callTool({ name: 'add_message', arguments: { from: customer.id, to: shop.id, kind: 'sync', text: 'pay()', operation: 'pay' } })
    expect(unknown.isError).toBe(true)
    expect(JSON.stringify(unknown.content)).toContain('placeOrder')
    const created = await call('add_message', { from: shop.id, to: order.id, kind: 'create', text: 'new' })
    const yes = await call('add_message', { from: shop.id, to: customer.id, kind: 'reply', text: 'confirmed' })
    const no = await call('add_message', { from: shop.id, to: customer.id, kind: 'reply', text: 'refused' })
    const alt = await call('add_fragment', { operator: 'alt', operands: [{ guard: 'paid', message_ids: [yes.id] }, { guard: 'else', message_ids: [no.id] }] })
    expect(alt).toMatchObject({ operator: 'alt', operands: [{ guard: 'paid', message_ids: [yes.id] }, { guard: 'else', message_ids: [no.id] }] })
    const messages = editor.interactionMessages
    await expect(messages).toHaveText(['placeOrder()', 'new', 'confirmed', 'refused'])
    await expect(await editor.guardsOf(editor.canvas.getByTestId('interaction-fragment'))).toHaveText(['[paid]', '[else]'])
    await call('edit_fragment', { fragment_id: alt.id, guards: ['paid in full', 'else'] })
    await expect(await editor.guardsOf(editor.canvas.getByTestId('interaction-fragment'))).toHaveText(['[paid in full]', '[else]'])

    expect(await call('move_message', { message_id: created.id, position: 1 })).toMatchObject({ number: 1 })
    await call('edit_message', { message_id: created.id, text: 'new(customer)' })
    await call('delete_message', { message_id: no.id })
    await expect(messages).toHaveText(['new(customer)', 'placeOrder()', 'confirmed'])
    expect(await call('read_diagram')).toMatchObject({
      view: { id: made.id, kind: 'interaction', notation: 'umlSequence' },
      interaction: {
        lifelines: [customer.id, shop.id, order.id],
        messages: [
          { id: created.id, number: 1, kind: 'create', text: 'new(customer)' },
          { id: placed.id, number: 2, operation: 'placeOrder' },
          { id: yes.id, number: 3, fragment_id: alt.id, operand: 1 },
        ],
        fragments: [{ id: alt.id, operator: 'alt', operands: [{ guard: 'paid in full', message_ids: [yes.id] }, { guard: 'else', message_ids: [] }] }],
      },
    })
    const mermaid = await call('export_diagram', { format: 'mermaid' })
    expect(mermaid.text).toContain('sequenceDiagram')
    expect(mermaid.text).toContain('alt paid in full')
    const plantuml = await call('export_diagram', { format: 'plantuml' })
    expect(plantuml.text).toContain('Customer -> Shop : placeOrder()')

    // The fragment goes, its messages stay where they were.
    await call('delete_fragment', { fragment_id: alt.id })
    await expect(editor.canvas.getByTestId('interaction-fragment')).toHaveCount(0)
    await expect(messages).toHaveCount(3)

    // The same interaction drawn as a communication diagram (J112): a view made from the
    // interaction's ID, numbered by nesting; a message added there is one of the sequence diagram.
    expect(made.interaction_id).toEqual(expect.any(String))
    const links = await call('create_view', { name: 'Checkout links', interaction_id: made.interaction_id })
    expect(links).toMatchObject({ name: 'Checkout links', kind: 'interaction', notation: 'umlCommunication', interaction_id: made.interaction_id })
    await expect(editor.relationship('2: placeOrder()')).toBeVisible()
    await expect(editor.relationship('2.1: confirmed')).toBeVisible()
    expect(await call('add_message', { from: customer.id, to: shop.id, kind: 'async', text: 'track()' })).toMatchObject({ number: 4, nested_number: '3' })
    await expect(editor.relationship('2: placeOrder() → / 2.1: confirmed ← / 3: track() →')).toBeVisible()
    expect(await call('read_diagram')).toMatchObject({
      view: { id: links.id, notation: 'umlCommunication' },
      interaction: { id: made.interaction_id, messages: [{ nested_number: '1' }, { nested_number: '2' }, { nested_number: '2.1' }, { text: 'track()', nested_number: '3' }] },
    })
    expect((await call('export_diagram', { format: 'plantuml' })).text).toContain('Customer -- Shop : 2: placeOrder() → / 2.1: confirmed ← / 3: track() →')
    await call('open_view', { view_id: made.id })
    await expect(messages).toHaveText(['new(customer)', 'placeOrder()', 'confirmed', 'track()'])
    // An interaction that is not there is refused.
    expect((await client.callTool({ name: 'create_view', arguments: { name: 'Nothing', interaction_id: 'nothing' } })).isError).toBe(true)

    // Another tool's sequence diagram imported on a view that is no sequence diagram (here the
    // communication diagram) is a sequence diagram of its own, which opens: its participants the
    // boxes of their names (#42).
    await call('open_view', { view_id: links.id })
    const imported = await call('import_diagram', { format: 'mermaid', text: 'sequenceDiagram\n  title Sign in\n  Customer->>Auth: login()\n  Auth-->>Customer: token' })
    expect(imported.view_id).not.toBe(links.id)
    await expect(page.getByRole('tab', { name: 'Sign in', exact: true })).toHaveAttribute('aria-selected', 'true')
    expect(await call('read_diagram')).toMatchObject({
      view: { id: imported.view_id, name: 'Sign in', kind: 'interaction', notation: 'umlSequence' },
      interaction: { lifelines: [customer.id, expect.any(String)], messages: [{ text: 'login()', from: customer.id }, { text: 'token', kind: 'reply' }] },
    })
    // The communication diagram it was imported on draws what it drew.
    await call('open_view', { view_id: links.id })
    await expect(editor.relationship('2: placeOrder()')).toBeVisible()

    // Its D2 reads back as the interaction (#44): imported on the sequence diagram "Sign in", a
    // communication diagram of its own with the same messages and numbers, whose D2 is the same.
    const d2 = (await call('export_diagram', { format: 'd2' })).text as string
    await call('open_view', { view_id: imported.view_id })
    const again = await call('import_diagram', { format: 'd2', text: d2 })
    expect(again.view_id).not.toBe(imported.view_id)
    expect(await call('read_diagram')).toMatchObject({
      view: { id: again.view_id, notation: 'umlCommunication' },
      interaction: { messages: [{ text: 'new(customer)', nested_number: '1' }, { text: 'placeOrder()', operation: 'placeOrder', nested_number: '2' }, { text: 'confirmed', kind: 'reply', nested_number: '2.1' }, { text: 'track()', nested_number: '3' }] },
    })
    expect((await call('export_diagram', { format: 'd2' })).text).toBe(d2)

    // A ref a file says the text of only names the interaction of that name (#45): "Sign in", its
    // arguments left aside; one no interaction is called names none, and read_diagram says why.
    await call('open_view', { view_id: imported.view_id })
    const signIn = ((await call('read_diagram')).interaction as { id: string }).id
    await call('open_view', { view_id: links.id })
    await call('import_diagram', { format: 'mermaid', text: 'sequenceDiagram\n  title Visit\n  Customer->>Auth: hello()\n  Note over Customer,Auth: ref Sign in(bob)\n  Note over Customer,Auth: ref Bonus' })
    expect(await call('read_diagram')).toMatchObject({
      view: { name: 'Visit' },
      interaction: { fragments: [{ operator: 'ref', text: 'Sign in(bob)', interaction_id: signIn }, { operator: 'ref', text: 'Bonus', no_interaction: 'no interaction is called "Bonus"' }] },
    })
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test("J7 An agent's message to an object calls an operation of the object's class, or one its class inherits", async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const account = await call('add_box', { name: 'Account', uml: { metaclass: 'Class', operations: [{ name: 'withdraw' }] } })
    const savings = await call('add_box', { name: 'SavingsAccount', uml: { metaclass: 'Class', operations: [{ name: 'addInterest' }] } })
    await call('add_relationship', { from: savings.id, to: account.id, uml: { metaclass: 'Generalization' } })
    const clerk = await call('add_box', { name: 'Clerk', kind: 'person' })
    // An object has no operations of its own: a message to it calls its class's.
    const acc = await call('add_box', { name: 'acc', uml: { metaclass: 'InstanceSpecification', classifier: 'SavingsAccount' } })
    await call('create_interaction', { name: 'Withdraw', lifeline_box_ids: [clerk.id, acc.id] })
    const inherited = await call('add_message', { from: clerk.id, to: acc.id, kind: 'sync', text: 'withdraw(30)', operation: 'withdraw' })
    expect(inherited).toMatchObject({ from: clerk.id, to: acc.id, operation: 'withdraw' })
    const own = await call('add_message', { from: clerk.id, to: acc.id, kind: 'sync', text: 'addInterest()' })
    expect(await call('edit_message', { message_id: own.id, operation: 'addInterest' })).toMatchObject({ operation: 'addInterest' })
    // One its class has not got is refused, with the ones there are.
    const unknown = await client.callTool({ name: 'add_message', arguments: { from: clerk.id, to: acc.id, kind: 'sync', text: 'close()', operation: 'close' } })
    expect(unknown.isError).toBe(true)
    expect(JSON.stringify(unknown.content)).toContain(`Box ${acc.id} has no operation close: its operations are addInterest, withdraw.`)
    // The editor offers the same operations for a message to it.
    const form = page.getByRole('form', { name: 'Add message' })
    await form.getByRole('combobox', { name: 'To' }).selectOption({ label: 'acc' })
    await expect(form.getByRole('combobox', { name: 'Operation' }).getByRole('option')).toHaveText(['No operation', 'addInterest', 'withdraw'])
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a UML activity: nodes, guarded flows, a partition and an interruptible region', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    await call('set_view_notation', { notation: 'umlActivity' })
    await expect(editor.notation).toHaveAccessibleName('Notation: UML activity diagram')
    const start = await call('add_box', { name: 'Start', uml: { metaclass: 'InitialNode' } })
    const ship = await call('add_box', { name: 'Ship order', uml: { metaclass: 'CallBehaviorAction' } })
    const invoice = await call('add_box', { name: 'Invoice', uml: { metaclass: 'ObjectNode' } })
    const refund = await call('add_box', { name: 'Refund', uml: { metaclass: 'Action' } })
    const done = await call('add_box', { name: 'Done', uml: { metaclass: 'ActivityFinalNode' } })
    await editor.expectNode(editor.element('Start'), 'InitialNode')
    // A call behavior action carries UML's rake: it calls an activity of its own.
    await expect(await editor.rakeOn(editor.element('Ship order'))).toBeVisible()

    await call('add_relationship', { from: start.id, to: ship.id, uml: { metaclass: 'ControlFlow' } })
    // An object flow is dashed and says the object it carries.
    const carries = await call('add_relationship', { from: ship.id, to: invoice.id, label: 'Invoice', uml: { metaclass: 'ObjectFlow' } })
    expect(carries).toMatchObject({ uml: { metaclass: 'ObjectFlow' } })
    await call('add_relationship', { from: invoice.id, to: done.id, uml: { metaclass: 'ControlFlow', guard: 'sent' } })
    // A region the flow can be interrupted in, and the edge that interrupts it: a lightning.
    const region = await call('group_boxes', { box_ids: [ship.id, invoice.id], name: 'While shipping', style: 'umlInterruptibleRegion' })
    expect(region).toMatchObject({ style: 'umlInterruptibleRegion' })
    const cancels = await call('add_relationship', { from: ship.id, to: refund.id, uml: { metaclass: 'ControlFlow', guard: 'cancelled' } })
    await call('edit_relationship', { relationship_id: cancels.id, uml: { metaclass: 'ControlFlow', guard: 'cancelled', interrupting: true } })
    await expect(editor.group('While shipping')).toHaveAttribute('data-style', 'umlInterruptibleRegion')
    const interrupting = () => editor.endingIn(editor.umlRelationship('ControlFlow'), 'lightning')
    await expect.poll(interrupting).toHaveLength(1)
    await editor.expectEndSays((await interrupting())[0]!, 'source', '[cancelled]')
    await expect(editor.umlRelationship('ObjectFlow')).toHaveCount(1)
    // A partition is a frame of its own style, as any frame.
    const lane = await call('group_boxes', { box_ids: [refund.id], name: 'Accounting', style: 'umlPartition' })
    expect(lane).toMatchObject({ style: 'umlPartition' })

    expect(await call('read_diagram')).toMatchObject({
      notation: 'umlActivity',
      boxes: expect.arrayContaining([expect.objectContaining({ id: ship.id, uml: { metaclass: 'CallBehaviorAction' } })]),
      connections: expect.arrayContaining([expect.objectContaining({ id: cancels.id, uml: { metaclass: 'ControlFlow', guard: 'cancelled', interrupting: true } })]),
    })
    const plantuml = await call('export_diagram', { format: 'plantuml' })
    expect(plantuml.text).toContain('start')
    expect(plantuml.text).toContain(':Ship order; <<procedure>>')
    expect(plantuml.text).toContain('|Accounting|')
    const mermaid = await call('export_diagram', { format: 'mermaid' })
    expect(mermaid.text).toMatch(/^flowchart TD\n/)
    expect(mermaid.text).toContain('Shiporder -.->|"Invoice"| Invoice')

    // A call behavior action opens into its activity: the view inside it is an activity diagram.
    const inside = await call('open_view', { inside_box_id: ship.id })
    expect(inside).toMatchObject({ view: { notation: 'umlActivity' } })
    await expect(editor.notation).toHaveAccessibleName('Notation: UML activity diagram')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a UML component diagram: ports with interfaces, an assembly, and a composite structure with a delegation', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    await call('set_view_notation', { notation: 'umlComponent' })
    await expect(editor.notation).toHaveAccessibleName('Notation: UML component diagram')
    const checkout = await call('add_box', { name: 'Checkout', uml: { metaclass: 'Component' } })
    // A C4 container can be a UML component too.
    const service = await call('add_box', { name: 'Order Service', kind: 'container', uml: { metaclass: 'Component', provided: ['IHealth'] } })
    await expect(await editor.signOn(editor.element('Order Service'), 'component-icon')).toBeVisible()

    // A port is a box inside its box, stuck on its border.
    const orders = await call('add_port', { box_id: checkout.id, name: 'orders', uml: { required: ['IOrders'] } })
    expect(orders).toMatchObject({ name: 'orders', box_id: checkout.id, uml: { metaclass: 'Port', required: ['IOrders'] } })
    const api = await call('add_port', { box_id: service.id, name: 'api', uml: { type: 'OrdersApi', provided: ['IOrders'] } })
    await expect(await editor.portNameOf(editor.element('api'))).toHaveText('api : OrdersApi')
    await editor.expectInterface(editor.element('orders'), 'required', 'IOrders')
    const refused = await client.callTool({ name: 'add_port', arguments: { box_id: orders.id, name: 'nested' } })
    expect(refused.isError).toBe(true)

    // An assembly from what requires to what provides: a ball and a socket.
    const assembly = await call('add_relationship', { from: orders.id, to: api.id, label: 'IOrders', uml: { metaclass: 'Connector', kind: 'assembly' } })
    expect(assembly).toMatchObject({ uml: { metaclass: 'Connector', kind: 'assembly' } })
    await expect(await editor.signOn(editor.umlRelationship('Connector'), 'uml-assembly')).toHaveCount(1)
    expect(await call('read_diagram')).toMatchObject({
      notation: 'umlComponent',
      attached: { [orders.id as string]: checkout.id, [api.id as string]: service.id },
      boxes: expect.arrayContaining([expect.objectContaining({ id: orders.id, parent: checkout.id, uml: { metaclass: 'Port', required: ['IOrders'] } })]),
    })

    // Moved, the component takes its port along.
    const at = (await call('read_diagram')).positions as Record<string, { x: number; y: number }>
    const was = { x: at[orders.id as string]!.x - at[checkout.id as string]!.x, y: at[orders.id as string]!.y - at[checkout.id as string]!.y }
    await call('move_boxes', { moves: [{ box_id: checkout.id, x: at[checkout.id as string]!.x, y: at[checkout.id as string]!.y + 300 }] })
    const now = (await call('read_diagram')).positions as Record<string, { x: number; y: number }>
    expect({ x: now[orders.id as string]!.x - now[checkout.id as string]!.x, y: now[orders.id as string]!.y - now[checkout.id as string]!.y }).toEqual(was)

    const plantuml = await call('export_diagram', { format: 'plantuml' })
    expect(plantuml.text).toContain('component Checkout {\n  port orders\n}')
    expect(plantuml.text).toContain('api -0)- orders : IOrders')

    // A component opens onto its composite structure: a part with a port, and the component's own
    // port delegating to it.
    const inside = await call('open_view', { inside_box_id: checkout.id })
    expect(inside).toMatchObject({ view: { notation: 'umlCompositeStructure' } })
    await expect(editor.notation).toHaveAccessibleName('Notation: UML composite structure diagram')
    const engine = await call('add_box', { name: 'engine', uml: { metaclass: 'Property', type: 'Engine', multiplicity: '1' } })
    await expect(editor.element('engine').getByText('engine : Engine [1]', { exact: true })).toBeVisible()
    const shaft = await call('add_port', { box_id: engine.id, name: 'shaft' })
    // The component's own port came along: it sits on the frame. One more goes there by the box's ID.
    expect(await call('read_diagram')).toMatchObject({ on_frame: [orders.id] })
    const admin = await call('add_port', { box_id: checkout.id, name: 'admin', uml: { provided: ['IAdmin'] } })
    expect(admin).toMatchObject({ name: 'admin', box_id: checkout.id, uml: { metaclass: 'Port', provided: ['IAdmin'] } })
    expect(await call('read_diagram')).toMatchObject({ on_frame: [orders.id, admin.id] })
    await editor.expectInterface(editor.element('admin'), 'provided', 'IAdmin')
    const delegation = await call('add_relationship', { from: orders.id, to: shaft.id, uml: { metaclass: 'Connector', kind: 'delegation' } })
    expect(delegation).toMatchObject({ uml: { metaclass: 'Connector', kind: 'delegation' } })
    // A delegation runs into an open arrow.
    await expect.poll(() => editor.endingIn(editor.umlRelationship('Connector'), 'arrow', 'target')).toHaveLength(1)
    const structure = await call('export_diagram', { format: 'plantuml' })
    expect(structure.text).toContain('  rectangle "engine : Engine [1]" as engine {\n    port shaft\n  }')
    expect(structure.text).toContain('orders --> shaft : <<delegate>>')
    // In XMI a connector of the component: its own port, and the part's port with the part.
    const xmi = (await call('export_diagram', { format: 'xmi' })).text as string
    expect(xmiProblems(xmi)).toEqual([])
    const ends = (one: { children: { local: string; attributes: Record<string, string> }[] }) => one.children.filter((child) => child.local === 'end')
    const connector = [...readXmi(xmi).byId.values()].find((one) => one.attributes['xmi:type'] === 'uml:Connector' && ends(one).some((end) => end.attributes.role === shaft.id))!
    expect(ends(connector).map((end) => [end.attributes.role, end.attributes.partWithPort])).toEqual([
      [orders.id, undefined],
      [shaft.id, engine.id],
    ])
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent reads a diagram\'s type, title and key, and says what an entry of the key means', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const shop = await call('add_box', { name: 'Shop', kind: 'softwareSystem' })
    await call('open_view', { inside_box_id: shop.id })
    const web = await call('add_box', { name: 'Web', kind: 'container' })
    const db = await call('add_box', { name: 'Orders DB', kind: 'container', shape: 'cylinder' })
    await call('set_box_color', { box_id: web.id, color: 'blue' })
    await call('add_relationship', { from: web.id, to: db.id, label: 'Reads from', technology: 'SQL' })

    // The type and the full title (J93), in C4 only, and the key's entries with their IDs (J92).
    expect((await call('read_diagram')).view).toMatchObject({ title: 'Shop', diagram_title: 'Shop' })
    await call('set_view_notation', { notation: 'c4' })
    const read = await call('read_diagram')
    expect(read).toMatchObject({ title: 'Container View: Shop', view: { title: 'Shop', notation: 'c4', diagram_type: 'Container', diagram_title: 'Container View: Shop' } })
    expect(read.key).toEqual(expect.arrayContaining([
      { id: 'kind:container', label: 'Container' },
      { id: 'shape:container:cylinder', label: 'Container, Database shape' },
      { id: 'fill:blue', label: 'Card, blue' },
      { id: 'relationship', label: 'Relationship' },
    ]))

    // A meaning for the workspace, on every view; an empty one takes it off; an unknown entry is refused.
    expect(await call('set_key_meaning', { entry_id: 'fill:blue', meaning: 'Changes in this release' })).toMatchObject({ id: 'fill:blue', label: 'Card, blue', meaning: 'Changes in this release' })
    await expect(editor.keyEntry('Card, blue')).toContainText('Changes in this release')
    expect((await call('read_diagram')).key).toEqual(expect.arrayContaining([{ id: 'fill:blue', label: 'Card, blue', meaning: 'Changes in this release' }]))
    const unknown = await client.callTool({ name: 'set_key_meaning', arguments: { entry_id: 'fill:green', meaning: 'Done' } })
    expect(unknown.isError).toBe(true)
    await call('set_key_meaning', { entry_id: 'fill:blue', meaning: '' })
    await expect(editor.keyEntry('Card, blue')).not.toContainText('Changes in this release')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent tags boxes and leaves a card off a view', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const shop = await call('add_box', { name: 'Online Shop', kind: 'softwareSystem' })
    const logging = await call('add_box', { name: 'Logging', kind: 'softwareSystem' })
    await call('add_relationship', { from: shop.id, to: logging.id, label: 'Logs to' })

    // Tags (J12): made by name with their group, one of a group on a box; read back with their IDs.
    expect(await call('tag_box', { box_id: shop.id, group: 'Ownership', tag: 'Team A' })).toMatchObject({
      box_id: shop.id, tags: [{ group: 'Ownership', tag: 'Team A' }],
    })
    await call('tag_box', { box_id: logging.id, group: 'Ownership', tag: 'Platform' })
    const workspace = await call('read_workspace')
    const [ownership] = workspace.tag_groups as { id: string; name: string; tags: { id: string; name: string }[] }[]
    expect(ownership).toMatchObject({ name: 'Ownership', tags: [{ name: 'Team A' }, { name: 'Platform' }] })
    // The whole workspace as Markdown for a language model (J135), its tags with it.
    expect(await call('export_diagram', { format: 'markdown' })).toMatchObject({
      file_name: 'my-workspace.md', format: 'markdown', text: expect.stringContaining('- **Ownership**\n  - Team A: Online Shop\n  - Platform: Logging'),
    })
    const [teamA, platform] = ownership!.tags
    expect(workspace.boxes).toContainEqual(expect.objectContaining({ id: shop.id, tags: [teamA!.id] }))
    await call('rename_tag', { tag_id: teamA!.id, name: 'Storefront' })
    await editor.perspective('Ownership')
    await expect(editor.perspectiveBadge('Online Shop')).toHaveText('Storefront')
    await call('untag_box', { box_id: shop.id, tag_id: teamA!.id })
    await expect(editor.perspectiveBadge('Online Shop')).toHaveCount(0)
    await call('delete_tag', { tag_id: platform!.id })
    await expect(editor.perspectiveBadge('Logging')).toHaveCount(0)
    await call('rename_tag_group', { group_id: ownership!.id, name: 'Team' })
    await expect(editor.tagsPanel.getByRole('button', { name: 'Perspective Team', exact: true })).toBeVisible()
    await call('delete_tag_group', { group_id: ownership!.id })
    expect(await call('read_workspace')).toMatchObject({ tag_groups: [] })

    // Left off this view (J94): a card the diagram brings by itself is left off a view and shown again.
    await call('open_view', { inside_box_id: shop.id })
    await expect(editor.element('Logging')).toBeVisible()
    await call('leave_off_view', { box_ids: [logging.id] })
    await expect(editor.element('Logging')).toHaveCount(0)
    await expect(editor.leftOffNote).toContainText('Logging')
    expect(await call('read_diagram')).toMatchObject({ left_off: [{ id: logging.id, name: 'Logging' }] })
    await call('show_on_view_again', { box_id: logging.id })
    await expect(editor.element('Logging')).toBeVisible()
    expect(await call('read_diagram')).toMatchObject({ left_off: [] })
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a UML state machine: pseudostates, transitions, a self-transition and the regions of a composite state', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    await call('set_view_notation', { notation: 'umlState' })
    await expect(editor.notation).toHaveAccessibleName('Notation: UML state machine diagram')
    // A pseudostate takes its shape from its kind: the initial one a filled circle.
    const start = await call('add_box', { name: 'Start', uml: { metaclass: 'Pseudostate', kind: 'initial' } })
    const idle = await call('add_box', { name: 'Idle', uml: { metaclass: 'State' } })
    const running = await call('add_box', { name: 'Running', uml: { metaclass: 'State' } })
    const done = await call('add_box', { name: 'Done', uml: { metaclass: 'FinalState' } })
    await editor.expectShape(editor.element('Start'), 'filledCircle')
    await editor.expectShape(editor.element('Done'), 'finalState')
    const nameless = await client.callTool({ name: 'add_box', arguments: { name: 'Somewhere', uml: { metaclass: 'Pseudostate', kind: 'nowhere' } } })
    expect(nameless.isError).toBe(true)

    // Transitions: trigger, guard and effect, said on the line; one from Idle back to itself.
    await call('add_relationship', { from: start.id, to: idle.id, uml: { metaclass: 'Transition' } })
    await call('add_relationship', { from: idle.id, to: running.id, uml: { metaclass: 'Transition', trigger: 'start' } })
    await call('add_relationship', { from: running.id, to: done.id, uml: { metaclass: 'Transition', trigger: 'stop', effect: 'save()' } })
    const tick = await call('add_relationship', { from: idle.id, to: idle.id, uml: { metaclass: 'Transition', trigger: 'tick', guard: 'ready' } })
    expect(tick).toMatchObject({ from: idle.id, to: idle.id, label: 'tick [ready]', uml: { metaclass: 'Transition', trigger: 'tick', guard: 'ready' } })
    await expect(editor.relationship('tick [ready]')).toHaveCount(1)
    await call('edit_relationship', { relationship_id: tick.id, uml: { metaclass: 'Transition', trigger: 'tick', guard: 'ready', effect: 'count()' } })
    await expect(editor.relationship('tick [ready] / count()')).toHaveCount(1)

    // A composite state: its regions are frames on its inside view, added by the box's ID.
    await call('open_view', { inside_box_id: running.id })
    const fetching = await call('add_box', { name: 'Fetching', uml: { metaclass: 'State' } })
    const playing = await call('add_box', { name: 'Playing', uml: { metaclass: 'State' } })
    await call('open_view', { view_id: 'landscape' })
    expect(await call('add_region', { box_id: running.id, name: 'Network', box_ids: [fetching.id] })).toMatchObject({ name: 'Network', members: [fetching.id] })
    await call('add_region', { box_id: running.id, name: 'Sound', box_ids: [playing.id] })
    const notInside = await client.callTool({ name: 'add_region', arguments: { box_id: running.id, name: 'Wrong', box_ids: [idle.id] } })
    expect(notInside.isError).toBe(true)
    await call('open_view', { inside_box_id: running.id })
    await expect(editor.groups).toHaveCount(2)
    expect(await call('read_diagram')).toMatchObject({ notation: 'umlState' })
    await call('open_view', { view_id: 'landscape' })

    const mermaid = await call('export_diagram', { format: 'mermaid' })
    expect(mermaid.text).toContain('stateDiagram-v2')
    expect(mermaid.text).toContain('[*] --> Idle')
    expect(mermaid.text).toContain('Idle --> Idle : tick [ready] / count()')
    expect(mermaid.text).toMatch(/state Running \{\n\s+Fetching\n\s+--\n\s+Playing\n\s+\}/)
    const plantuml = await call('export_diagram', { format: 'plantuml' })
    expect(plantuml.text).toContain('@startuml')
    expect(plantuml.text).toContain('Running --> [*] : stop / save()')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

function toolCaller(client: Client) {
  return async (name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const response = await client.callTool({ name, arguments: args })
    expect(response.isError, JSON.stringify(response.content)).not.toBe(true)
    expect(response.structuredContent).toBeDefined()
    return response.structuredContent as Record<string, unknown>
  }
}

test('J7 An agent draws UML deployment, package and object diagrams: a node with an artifact, an import, an object with its slots and a link', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    // Deployment: a UML node is a C4 deployment node with uml data, drawn as a 3D box.
    await call('set_view_notation', { notation: 'umlDeployment' })
    await expect(editor.notation).toHaveAccessibleName('Notation: UML deployment diagram')
    const server = await call('add_box', { name: 'App server', kind: 'deploymentNode', uml: { metaclass: 'Node' } })
    const jar = await call('add_box', { name: 'shop.jar', uml: { metaclass: 'Artifact' } })
    const orders = await call('add_box', { name: 'Orders', kind: 'component' })
    await editor.expectShape(editor.element('App server'), 'cube')
    await call('add_relationship', { from: jar.id, to: orders.id, uml: { metaclass: 'Manifestation' } })
    await call('add_relationship', { from: jar.id, to: server.id, uml: { metaclass: 'Deployment' } })
    await expect(editor.umlRelationship('Manifestation')).toHaveAccessibleName(/«manifest»/)
    await expect(editor.umlRelationship('Deployment')).toHaveAccessibleName(/«deploy»/)
    // Opened, the node holds an execution environment, and an artifact placed there is deployed in it.
    await call('open_view', { inside_box_id: server.id })
    await call('add_box', { name: 'JVM', kind: 'deploymentNode', uml: { metaclass: 'ExecutionEnvironment' } })
    await expect(editor.element('JVM').getByTestId('uml-keywords')).toHaveText('«executionEnvironment»')
    await call('place_box', { box_id: jar.id })
    expect(await call('read_diagram')).toMatchObject({ boxes: expect.arrayContaining([expect.objectContaining({ id: jar.id, deployed_in: [server.id] })]) })
    const deployment = await call('open_view', { view_id: 'landscape' })
    expect(deployment).toMatchObject({ view: { notation: 'umlDeployment' } })
    const nodes = await call('export_diagram', { format: 'plantuml' })
    expect(nodes.text).toContain('node "App server" as Appserver')
    expect(nodes.text).toContain('shopjar ..> Orders : <<manifest>>')

    // Package: a package is a folder; one imports another, privately (an access) too.
    await call('create_view', { name: 'Packages' })
    await call('set_view_notation', { notation: 'umlPackage' })
    const sales = await call('add_box', { name: 'Sales', uml: { metaclass: 'Package' } })
    const billing = await call('add_box', { name: 'Billing', uml: { metaclass: 'Package' } })
    await editor.expectShape(editor.element('Sales'), 'folder')
    await call('add_relationship', { from: sales.id, to: billing.id, uml: { metaclass: 'PackageImport' } })
    const access = await call('add_relationship', { from: billing.id, to: sales.id, uml: { metaclass: 'PackageImport', visibility: 'private' } })
    expect(access).toMatchObject({ uml: { metaclass: 'PackageImport', visibility: 'private' } })
    await expect(editor.umlRelationship('PackageImport')).toHaveCount(2)
    await expect(editor.umlRelationship('PackageImport').filter({ hasText: '«access»' })).toHaveCount(1)
    const packages = await call('export_diagram', { format: 'plantuml' })
    expect(packages.text).toContain('Sales ..> Billing : <<import>>')
    expect(packages.text).toContain('Billing ..> Sales : <<access>>')

    // Object: a package opens onto a package diagram; in it a class, two objects, a link typed by the association.
    const inside = await call('open_view', { inside_box_id: sales.id })
    expect(inside).toMatchObject({ view: { notation: 'umlPackage' } })
    await call('set_view_notation', { notation: 'umlObject' })
    const order = await call('add_box', { name: 'Order', uml: { metaclass: 'Class', attributes: [{ name: 'total', type: 'Integer' }, { name: 'paid', type: 'Boolean' }] } })
    const customer = await call('add_box', { name: 'Customer', uml: { metaclass: 'Class', attributes: [{ name: 'name', type: 'String' }] } })
    await call('add_relationship', { from: customer.id, to: order.id, label: 'places', uml: { metaclass: 'Association', target: { role: 'orders', multiplicity: '*' } } })
    const order1 = await call('add_box', {
      name: 'order1',
      uml: { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'total', value: '42' }, { feature: 'paid', value: 'true' }] },
    })
    const ann = await call('add_box', { name: 'ann', uml: { metaclass: 'InstanceSpecification', classifier: 'Customer', slots: [{ feature: 'name', value: '"Ann"' }] } })
    await expect(editor.nameOf(editor.element('order1'))).toHaveText('order1 : Order')
    await expect(editor.element('order1').getByRole('list', { name: 'Slots' }).getByRole('listitem')).toHaveText(['total = 42', 'paid = true'])
    const link = await call('add_relationship', { from: ann.id, to: order1.id, uml: { metaclass: 'Link', association: 'places', target: { role: 'orders' } } })
    expect(link).toMatchObject({ uml: { metaclass: 'Link', association: 'places', target: { role: 'orders' } } })
    await expect(editor.umlRelationship('Link')).toHaveAccessibleName(/places/)
    await call('edit_box', { box_id: order1.id, uml: { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'total', value: '-1' }] } })
    await expect(editor.element('order1').getByRole('list', { name: 'Slots' }).getByRole('listitem')).toHaveText(['total = -1'])
    expect(await call('read_diagram')).toMatchObject({
      notation: 'umlObject',
      boxes: expect.arrayContaining([expect.objectContaining({ id: order1.id, uml: { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'total', value: '-1' }] } })]),
    })
    const objects = await call('export_diagram', { format: 'plantuml' })
    expect(objects.text).toContain('object "order1 : Order" as order1 {\n  total = -1\n}')
    expect(objects.text).toContain('ann -- "orders" order1 : places')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent gathers a landscape from another workspace, imports Docker Compose and finds what differs', async ({ editor, consoleErrors }) => {
  await editor.open()
  // A team's workspace, made in the app; the agent works in the first one.
  await editor.newWorkspace('Payments team')
  await editor.addElement('Software System', 'Payment Service')
  await editor.openWorkspace('My workspace')
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const gathered = await call('gather_workspaces', { workspaces: ['Payments team'] })
    expect(gathered).toMatchObject({ sources: [{ name: 'Payments team' }], boxes: [expect.objectContaining({ name: 'Payment Service' })] })
    await expect(editor.element('Payment Service')).toContainText('from Payments team')
    expect(await call('read_workspace')).toMatchObject({
      sources: [{ name: 'Payments team' }],
      boxes: [expect.objectContaining({ name: 'Payment Service', sources: [expect.objectContaining({ workspaceName: 'Payments team' })] })],
    })
    expect((await client.callTool({ name: 'gather_workspaces', arguments: { workspaces: ['Nobody'] } })).isError).toBe(true)
    expect(await call('update_from_sources')).toMatchObject({ changed: false })

    await call('import_diagram', { format: 'compose', text: 'name: shop\nservices:\n  api:\n    image: acme/api:1\n  db:\n    image: postgres:16\n' })
    await expect(editor.element('shop')).toBeVisible()
    const shop = (await call('read_workspace')).boxes as { id: string; name: string }[]
    const shopId = shop.find((box) => box.name === 'shop')!.id
    const drift = await call('compare_with_compose', { box_id: shopId, text: 'services:\n  api:\n    image: acme/api:2\n  mailer:\n    image: acme/mailer\n' })
    expect(drift).toMatchObject({
      differences: [
        { kind: 'differing', name: 'api', model: 'acme/api:1', file: 'acme/api:2' },
        { kind: 'missing', service: 'mailer', technology: 'acme/mailer' },
        { kind: 'extra', name: 'db', technology: 'postgres:16' },
      ],
    })
    expect((await client.callTool({ name: 'import_diagram', arguments: { format: 'compose', text: 'services: [1' } })).isError).toBe(true)

    // An Excalidraw drawing (J180): its shapes as it draws them, its arrows connections.
    const sketch = {
      type: 'excalidraw',
      version: 2,
      elements: [
        { id: 'a', type: 'rectangle', x: 0, y: 0, width: 200, height: 80, backgroundColor: '#b2f2bb', boundElements: [{ id: 'a-t', type: 'text' }] },
        { id: 'a-t', type: 'text', x: 40, y: 30, width: 120, height: 25, text: 'Sketched API', containerId: 'a' },
        { id: 'b', type: 'ellipse', x: 0, y: 300, width: 200, height: 80 },
        { id: 'b-t', type: 'text', x: 40, y: 330, width: 120, height: 25, text: 'Sketched DB', containerId: null },
        { id: 'r', type: 'arrow', x: 100, y: 82, width: 0, height: 216, points: [[0, 0], [0, 216]], strokeStyle: 'dotted', startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, endArrowhead: 'arrow' },
      ],
    }
    expect(await call('import_diagram', { format: 'excalidraw', text: JSON.stringify(sketch) })).toMatchObject({
      report: '2 boxes and 1 connection came in, each where the drawing has it. Nothing was left out.',
    })
    await editor.expectFill(editor.element('Sketched API'), 'green')
    await editor.expectShape(editor.element('Sketched DB'), 'circle')
    await expect(editor.line('Sketched API to Sketched DB')).toHaveAttribute('data-line', 'dotted')
    expect((await client.callTool({ name: 'import_diagram', arguments: { format: 'excalidraw', text: '{"elements": 1}' } })).isError).toBe(true)
    // Figures Excalidraw groups, which are no shape of ours (J181), come in as one box kept as
    // drawn: read_diagram gives its drawing (svg), and change_box_kind makes it one of ours.
    const figures = {
      type: 'excalidraw',
      version: 2,
      elements: [
        { id: 'q1', type: 'ellipse', x: 600, y: 0, width: 60, height: 20, groupIds: ['queue'] },
        { id: 'q2', type: 'ellipse', x: 600, y: 60, width: 60, height: 20, groupIds: ['queue'] },
        { id: 'q-t', type: 'text', x: 605, y: 30, width: 50, height: 25, text: 'Sketched queue', groupIds: ['queue'] },
      ],
    }
    expect(await call('import_diagram', { format: 'excalidraw', text: JSON.stringify(figures) })).toMatchObject({
      report: '1 box came in, each where the drawing has it. 1 box is kept as drawn, marked red until it is converted to a Drillgram shape. Nothing was left out.',
    })
    type Box = { id: string; name: string; svg?: unknown }
    const boxNamed = async (name: string) => ((await call('read_diagram')).boxes as Box[]).find((one) => one.name === name)!
    const queued = await boxNamed('Sketched queue')
    expect(queued).toMatchObject({ kind: 'box', svg: { parts: expect.arrayContaining([expect.objectContaining({ type: 'ellipse' })]) } })
    await expect(await editor.drawingOf(editor.element('Sketched queue'))).toBeVisible()
    expect(await call('change_box_kind', { box_id: queued.id, kind: 'box', shape: 'queue' })).toMatchObject({ id: queued.id, shape: 'queue', dropped: [] })
    await editor.expectShape(editor.element('Sketched queue'), 'queue')
    expect((await boxNamed('Sketched queue')).svg).toBeUndefined()
    // A draw.io diagram (J182): its shapes ours where we have them, its edges connections.
    const drawio = [
      '<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>',
      '<mxCell id="a" value="Drawn API" style="rounded=1;fillColor=#d5e8d4;" vertex="1" parent="1"><mxGeometry x="900" y="0" width="160" height="80" as="geometry"/></mxCell>',
      '<mxCell id="b" value="Drawn DB" style="shape=cylinder3;" vertex="1" parent="1"><mxGeometry x="900" y="200" width="120" height="100" as="geometry"/></mxCell>',
      '<mxCell id="r" value="Stores in" style="dashed=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>',
      '</root></mxGraphModel></diagram></mxfile>',
    ].join('')
    expect(await call('import_diagram', { format: 'drawio', text: drawio })).toMatchObject({
      report: '2 boxes and 1 connection came in, each where the diagram has it. Nothing was left out.',
    })
    await editor.expectFill(editor.element('Drawn API'), 'green')
    await editor.expectShape(editor.element('Drawn DB'), 'cylinder')
    await expect(editor.line('Drawn API to Drawn DB: Stores in')).toHaveAttribute('data-line', 'dashed')
    expect((await client.callTool({ name: 'import_diagram', arguments: { format: 'drawio', text: '<mxfile/>' } })).isError).toBe(true)
    // A Mermaid flowchart (J185): as it is written, what it leaves out said in the same words.
    const told = 'flowchart TD\n  told[Told API] -.-> kept[(Told DB)]\n  style told fill:#bbf7d0\n  click told "https://example.org/told"'
    expect(await call('import_diagram', { format: 'mermaid', text: told })).toMatchObject({
      report: '2 boxes and 1 connection came in, laid out by Drillgram. Left out: 1 click action.',
    })
    await editor.expectFill(editor.element('Told API'), 'green')
    await expect(editor.line('Told API to Told DB')).toHaveAttribute('data-line', 'dotted')
    // D2 written anywhere (J186): its shapes and fills, what it leaves out said.
    expect(await call('import_diagram', { format: 'd2', text: 'said: Said API {style.fill: "#bbf7d0"}\nsaid.tooltip: Answers\nsaid -> store\nstore: Said DB {shape: cylinder}' })).toMatchObject({
      report: '2 boxes and 1 connection came in, laid out by Drillgram. Left out: 1 tooltip.',
    })
    await editor.expectFill(editor.element('Said API'), 'green')
    await editor.expectShape(editor.element('Said DB'), 'cylinder')
    // PlantUML (J187), read off the main thread: its shapes and fills, what it leaves out said; C4-PlantUML refused.
    const puml = '@startuml\n[Puml API] as api #bbf7d0\ndatabase "Puml DB" as db\napi ..> db : stores\nskinparam shadowing false\n@enduml'
    expect(await call('import_diagram', { format: 'plantuml', text: puml })).toMatchObject({
      report: '2 boxes and 1 connection came in, laid out by Drillgram. Left out: 1 skinparam.',
    })
    await editor.expectFill(editor.element('Puml API'), 'green')
    await editor.expectShape(editor.element('Puml DB'), 'cylinder')
    const c4 = '@startuml\n!include <C4/C4_Container>\nPerson(user, "User")\n@enduml'
    const refused = await client.callTool({ name: 'import_diagram', arguments: { format: 'plantuml', text: c4 } })
    expect(refused.isError).toBe(true)
    expect(JSON.stringify(refused.content)).toContain('C4-PlantUML is not read yet')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 Behind a proxy, an agent reaches the open tab without a token, and the tab lets it in by itself', async ({ editor, page, account, server, consoleErrors }) => {
  test.skip(!server, 'The Worker has no users: no proxy names one there')
  // The proxy (an MCP portal) names the user, to the page and to the agent alike.
  const named = { 'X-WEBAUTH-USER': account.email }
  await page.setExtraHTTPHeaders(named)
  await editor.open()
  await page.getByRole('button', { name: 'Connect agent' }).click()
  const dialog = page.getByRole('dialog', { name: 'Connect agent' })
  await dialog.getByRole('checkbox', { name: 'Let agents in whenever Drillgram is open here' }).check()
  // Ticked, the tab shares at once.
  await expect(dialog.getByRole('button', { name: 'Stop sharing' })).toBeVisible()
  await page.keyboard.press('Escape')

  const agent = async () => {
    const client = new Client({ name: 'drillgram-journey', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', page.url()), { requestInit: { headers: named } }))
    return client
  }
  let client = await agent()
  try {
    await client.callTool({ name: 'add_box', arguments: { kind: 'softwareSystem', name: 'Payment Service' } })
    await expect(editor.element('Payment Service')).toBeVisible()
  } finally {
    await client.close()
  }

  // The browser remembers: the next visit lets the agent in without a click.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Agent sharing active' })).toBeVisible()
  client = await agent()
  try {
    await client.callTool({ name: 'add_box', arguments: { kind: 'softwareSystem', name: 'Online Shop' } })
    await expect(editor.element('Online Shop')).toBeVisible()
  } finally {
    await client.close()
  }

  // Told no more: the next visit shares nothing until asked.
  await page.getByRole('button', { name: 'Agent sharing active' }).click()
  await dialog.getByRole('checkbox', { name: 'Let agents in whenever Drillgram is open here' }).uncheck()
  await dialog.getByRole('button', { name: 'Stop sharing' }).click()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect agent' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J7 An agent makes the System Context view of a system and switches the boundary of a system around a container', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const customer = await call('add_box', { name: 'Customer', kind: 'person' })
    const shop = await call('add_box', { name: 'Online Shop', kind: 'softwareSystem' })
    const bank = await call('add_box', { name: 'Bank', kind: 'softwareSystem' })
    await call('add_box', { name: 'Warehouse', kind: 'softwareSystem' })
    await call('add_relationship', { from: customer.id, to: shop.id, label: 'Buys from' })
    await call('open_view', { inside_box_id: shop.id })
    const api = await call('add_box', { name: 'API', kind: 'container', technology: 'Go' })
    const db = await call('add_box', { name: 'Database', kind: 'container', technology: 'PostgreSQL' })
    await call('add_relationship', { from: api.id, to: db.id, label: 'Reads from' })
    await call('place_box', { box_id: bank.id })
    await call('add_relationship', { from: api.id, to: bank.id, label: 'Charges with' })

    // The context view of the shop: made once, filled by itself, said to be what it is.
    const context = await call('create_view', { context_of: shop.id })
    expect(context).toMatchObject({
      kind: 'context', context_of: shop.id, title: 'Online Shop: System Context', diagram_type: 'System Context', diagram_title: 'System Context View: Online Shop',
    })
    await expect(editor.heading).toHaveText('System Context View: Online Shop')
    await expect(editor.element('Bank')).toBeVisible()
    await expect(editor.element('Warehouse')).toHaveCount(0)
    const read = await call('read_diagram')
    expect(read).toMatchObject({ level: 'context', title: 'System Context View: Online Shop', view: { id: context.id, kind: 'context', context_of: shop.id } })
    expect((read.boxes as { name: string }[]).map((box) => box.name).sort()).toEqual(['Bank', 'Customer', 'Online Shop'])
    expect(await call('create_view', { context_of: shop.id })).toMatchObject({ id: context.id })
    expect((await client.callTool({ name: 'create_view', arguments: { context_of: api.id } })).isError).toBe(true)
    expect((await client.callTool({ name: 'create_view', arguments: {} })).isError).toBe(true)

    // Inside the API its system is a boundary around the frame and the database.
    await call('open_view', { inside_box_id: api.id })
    await expect(editor.enclosing).toBeVisible()
    expect(await call('read_diagram')).toMatchObject({
      enclosing: { id: shop.id, kind: 'softwareSystem', name: 'Online Shop', members: [db.id] },
      view: { enclosing: true },
    })
    await call('set_enclosing_boundary', { shown: false })
    await expect(editor.enclosing).toHaveCount(0)
    const hidden = await call('read_diagram')
    expect(hidden.enclosing).toBeUndefined()
    expect(hidden).toMatchObject({ view: { enclosing: false } })
    await call('set_enclosing_boundary', { shown: true })
    await expect(editor.enclosing).toBeVisible()
    await call('open_view', { view_id: 'landscape' })
    expect((await client.callTool({ name: 'set_enclosing_boundary', arguments: { shown: true } })).isError).toBe(true)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent defines a stereotype in a profile, applies it to a class with its tagged values and exports the profile to XMI', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    // One change: the profile (applied to the workspace), the stereotype with its tags, the metaclass and the extension.
    const defined = await call('define_stereotype', { profile: 'Persistence', name: 'Entity', extends: ['Class'], tags: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer', defaultValue: '0' }] })
    expect(defined).toMatchObject({ changed: true, profile: { name: 'Persistence', applied: true }, stereotype: { name: 'Entity', extends: ['Class'], tags: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer', defaultValue: '0' }] } })
    await editor.expectShape(editor.element('Persistence'), 'folder')
    const history = await call('read_history')
    expect(JSON.stringify(history)).toContain('Defined the stereotype «Entity» of the profile \\"Persistence\\", extending Class')
    // Its profile diagram, where the stereotype extends its metaclass.
    await call('open_view', { view_id: (defined.profile as { view_id: string }).view_id })
    await expect(editor.notation).toHaveAccessibleName('Notation: UML profile diagram')
    await expect(editor.umlRelationship('Extension')).toHaveCount(1)
    await call('open_view', { view_id: 'landscape' })

    // Applied to a class, with a tagged value: one that does not fit its type is a hint.
    const order = await call('add_box', { name: 'Order', uml: { metaclass: 'Class' } })
    const applied = await call('apply_stereotype', { box_id: order.id, stereotype: 'Entity', tagged_values: { table: 'orders', rows: 'many' } })
    expect(applied).toMatchObject({ box_id: order.id, stereotypes: ['Entity'], tagged_values: { Entity: { table: 'orders', rows: 'many' } } })
    expect(applied.hints).toEqual([expect.stringContaining('rows = many for «Entity», which is no Integer')])
    await call('apply_stereotype', { box_id: order.id, stereotype: 'Entity', tagged_values: { rows: '12' } })
    await expect(editor.element('Order').getByRole('list', { name: 'Tagged values' }).getByRole('listitem')).toHaveText(['table = orders', 'rows = 12'])
    const plain = await call('add_box', { name: 'Note', kind: 'box' })
    const notUml = await client.callTool({ name: 'apply_stereotype', arguments: { box_id: plain.id, stereotype: 'Entity' } })
    expect(notUml.isError).toBe(true)
    expect(await call('read_workspace')).toMatchObject({ profiles: [{ name: 'Persistence', applied: true, stereotypes: [{ name: 'Entity', extends: ['Class'] }] }] })

    const xmi = await call('export_diagram', { format: 'xmi' })
    expect(xmiProblems(xmi.text as string)).toEqual([])
    const instance = readXmi(xmi.text as string).root.children.find((child) => child.local === 'Entity')
    expect(instance?.attributes).toMatchObject({ base_Class: order.id, table: 'orders', rows: '12' })
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a UML interaction overview: interaction uses behind a decision open into their sequence diagrams, a ref names one too', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const checkout = await call('create_interaction', { name: 'Checkout' })
    const process = await call('create_view', { name: 'Order process' })
    await call('open_view', { view_id: process.id })
    await call('set_view_notation', { notation: 'umlInteractionOverview' })
    await expect(editor.notation).toHaveAccessibleName('Notation: UML interaction overview diagram')
    const start = await call('add_box', { name: 'Start', uml: { metaclass: 'InitialNode' } })
    const paid = await call('add_box', { name: 'Paid?', uml: { metaclass: 'DecisionNode' } })
    // A node names the interaction it stands for by its ID; one that names none gets one when it is opened.
    const use = await call('add_box', { name: 'Checkout', uml: { metaclass: 'InteractionUse', interaction: checkout.interaction_id } })
    const refund = await call('add_box', { name: 'Refund', uml: { metaclass: 'InteractionUse' } })
    await editor.expectNode(editor.element('Checkout'), 'InteractionUse')
    const nothing = await client.callTool({ name: 'add_box', arguments: { name: 'Nothing', uml: { metaclass: 'InteractionUse', interaction: 'nothing' } } })
    expect(nothing.isError).toBe(true)
    expect(JSON.stringify(nothing.content)).toContain(checkout.interaction_id)
    await call('add_relationship', { from: start.id, to: paid.id, uml: { metaclass: 'ControlFlow' } })
    await call('add_relationship', { from: paid.id, to: use.id, uml: { metaclass: 'ControlFlow', guard: 'paid' } })
    await call('add_relationship', { from: paid.id, to: refund.id, uml: { metaclass: 'ControlFlow', guard: 'else' } })
    expect(await call('read_diagram')).toMatchObject({
      notation: 'umlInteractionOverview',
      boxes: expect.arrayContaining([expect.objectContaining({ id: use.id, uml: { metaclass: 'InteractionUse', interaction: checkout.interaction_id } })]),
    })
    const plantuml = await call('export_diagram', { format: 'plantuml' })
    expect(plantuml.text).toContain('if (Paid?) then ([paid])\n  :ref Checkout;')

    // Opening one shows its sequence diagram: the one there is.
    const opened = await call('open_view', { inside_box_id: use.id })
    expect(opened).toMatchObject({ view: { id: checkout.id, kind: 'interaction', notation: 'umlSequence', interaction_id: checkout.interaction_id } })
    await expect(page.getByRole('complementary', { name: 'Sequence' })).toBeVisible()
    // One that names none gets a new interaction and its sequence diagram, under its name.
    await call('open_view', { view_id: process.id })
    const made = await call('open_view', { inside_box_id: refund.id })
    expect(made).toMatchObject({ view: { name: 'Refund', kind: 'interaction', notation: 'umlSequence', interaction_id: expect.any(String) } })
    const refunding = (made.view as { interaction_id: string }).interaction_id
    expect(refunding).not.toBe(checkout.interaction_id)

    // A ref fragment in the Checkout sequence diagram names the Refund interaction by its ID.
    await call('open_view', { view_id: checkout.id })
    const ref = await call('add_fragment', { operator: 'ref', text: 'Refund', interaction_id: refunding })
    expect(ref).toMatchObject({ operator: 'ref', text: 'Refund', interaction_id: refunding })
    expect(await call('read_diagram')).toMatchObject({ interaction: { fragments: [{ id: ref.id, operator: 'ref', interaction_id: refunding }] } })
    expect((await client.callTool({ name: 'add_fragment', arguments: { operator: 'ref', text: 'Nothing', interaction_id: 'nothing' } })).isError).toBe(true)
    await call('open_view', { view_id: process.id })
    expect(await call('read_diagram')).toMatchObject({
      boxes: expect.arrayContaining([expect.objectContaining({ id: refund.id, uml: { metaclass: 'InteractionUse', interaction: refunding } })]),
    })
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent draws a UML timing diagram: state changes, a duration constraint and a message on the bands of an interaction', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const customer = await call('add_box', { name: 'Customer', kind: 'person' })
    const shop = await call('add_box', { name: 'Shop' })
    // A state change needs a view of an interaction open.
    const early = await client.callTool({ name: 'add_state_change', arguments: { lifeline_id: customer.id, at: 0, state: 'Idle' } })
    expect(early.isError).toBe(true)
    expect(JSON.stringify(early.content)).toContain('create_interaction')

    // One more view of an interaction: its lifelines as bands along a time axis.
    const made = await call('create_interaction', { name: 'Order', lifeline_box_ids: [customer.id, shop.id] })
    const timing = await call('create_view', { name: 'Order timing', interaction_id: made.interaction_id, notation: 'umlTiming' })
    expect(timing).toMatchObject({ name: 'Order timing', kind: 'interaction', notation: 'umlTiming', interaction_id: made.interaction_id })
    await expect(page.getByRole('tab', { name: 'Order timing' })).toHaveAttribute('aria-selected', 'true')
    await expect(editor.canvas.getByTestId('timeline')).toHaveCount(2)

    const idle = await call('add_state_change', { lifeline_id: customer.id, at: 0, state: 'Idle' })
    expect(idle).toMatchObject({ id: expect.any(String), lifeline_id: customer.id, at: 0, state: 'Idle' })
    const waiting = await call('add_state_change', { lifeline_id: customer.id, at: 3, state: 'Waiting' })
    await call('add_state_change', { lifeline_id: shop.id, at: 0, state: 'Closed' })
    expect(await call('set_timeline', { lifeline_id: shop.id, style: 'value' })).toMatchObject({ lifeline_id: shop.id, style: 'value' })
    const window = await call('add_time_constraint', { lifeline_id: customer.id, from: 0, to: 3, text: '{t..t+3}' })
    expect(window).toMatchObject({ id: expect.any(String), lifeline_id: customer.id, from: 0, to: 3, text: '{t..t+3}' })
    expect(await call('add_message', { from: customer.id, to: shop.id, kind: 'async', text: 'order()', at: 3 })).toMatchObject({ number: 1, at: 3 })
    await expect(editor.canvas.getByTestId('state-change')).toHaveCount(3)
    await expect(editor.canvas.getByTestId('timeline').nth(1)).toHaveAttribute('data-style', 'value')
    await expect(editor.canvas.getByTestId('time-constraint')).toHaveText('{t..t+3}')
    await expect(editor.canvas.getByTestId('timing-message')).toHaveCount(1)

    expect(await call('read_diagram')).toMatchObject({
      view: { id: timing.id, notation: 'umlTiming' },
      interaction: {
        id: made.interaction_id,
        timelines: [{ lifeline_id: customer.id, style: 'state' }, { lifeline_id: shop.id, style: 'value' }],
        state_changes: [{ id: idle.id, state: 'Idle', at: 0 }, { lifeline_id: shop.id, state: 'Closed', at: 0 }, { id: waiting.id, state: 'Waiting', at: 3 }],
        time_constraints: [{ id: window.id, from: 0, to: 3, text: '{t..t+3}' }],
        messages: [{ text: 'order()', at: 3 }],
      },
      key: expect.arrayContaining([expect.objectContaining({ id: 'uml:timing-state' }), expect.objectContaining({ id: 'uml:timing-value' }), expect.objectContaining({ id: 'uml:timing-constraint' })]),
    })

    // Moved, refused where it cannot be, deleted.
    expect(await call('edit_state_change', { state_change_id: waiting.id, at: 4 })).toMatchObject({ id: waiting.id, at: 4, state: 'Waiting' })
    expect((await client.callTool({ name: 'edit_state_change', arguments: { state_change_id: waiting.id, at: 0 } })).isError).toBe(true)
    expect((await client.callTool({ name: 'add_time_constraint', arguments: { lifeline_id: shop.id, from: 3, to: 1, text: '{d}' } })).isError).toBe(true)
    const plantuml = (await call('export_diagram', { format: 'plantuml' })).text
    expect(plantuml).toContain('robust "Customer" as Customer')
    expect(plantuml).toContain('concise "Shop" as Shop')
    expect(plantuml).toContain('@4\nCustomer is Waiting')
    expect(plantuml).toContain('Customer -> Shop : order()')
    expect(plantuml).toContain('@0 <-> @3 : {t..t+3}')
    // Mermaid and D2 have no timing diagram (issue #38): the agent is told so, and which format has one.
    for (const [format, name] of [['mermaid', 'Mermaid'], ['d2', 'D2']] as const) {
      const refused = await client.callTool({ name: 'export_diagram', arguments: { format } })
      expect(refused.isError).toBe(true)
      expect(JSON.stringify(refused.content)).toContain(`${name} has no timing diagram: export it as PlantUML`)
    }
    await call('delete_state_change', { state_change_id: idle.id })
    await call('delete_time_constraint', { constraint_id: window.id })
    await expect(editor.canvas.getByTestId('state-change')).toHaveCount(2)
    await expect(editor.canvas.getByTestId('time-constraint')).toHaveCount(0)

    // The message is one of the interaction: the sequence diagram shows it.
    await call('open_view', { view_id: made.id })
    await expect(editor.interactionMessages).toHaveText(['order()'])
    // An example goes onto no drawing of an interaction (J90): its cards are lifelines.
    const example = await client.callTool({ name: 'load_example', arguments: { example: 'aws-data-lake' } })
    expect(example.isError).toBe(true)
    expect(JSON.stringify(example.content)).toContain('its cards are its lifelines')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent puts an OCL invariant on a class, checks objects against it, breaks and mends its text and deletes it', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const person = await call('add_box', { name: 'Person', uml: { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }] } })
    const p1 = await call('add_box', { name: 'p1', uml: { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: '-1' }] } })
    const p2 = await call('add_box', { name: 'p2', uml: { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: '5' }] } })

    // A note stuck on the class, its OCL in braces.
    const added = await call('add_constraint', { box_id: person.id, specification: 'inv: self.age >= 0' })
    expect(added).toMatchObject({ changed: true, box_id: person.id, name: 'inv: self.age >= 0', specification: 'inv: self.age >= 0', parses: true })
    await expect(editor.element('inv: self.age >= 0').getByTestId('constraint-text')).toHaveText('{inv: self.age >= 0}')
    await expect(editor.pinOf('inv: self.age >= 0')).toHaveAccessibleName('Stuck on Person')
    const missing = await client.callTool({ name: 'add_constraint', arguments: { box_id: 'nobody', specification: 'inv: true' } })
    expect(missing.isError).toBe(true)

    // What each object says: p1 breaks it, p2 holds it; the hint is check_diagram's too.
    const checked = await call('check_constraints')
    expect(checked).toEqual({
      constraints: [{
        id: added.id,
        name: 'inv: self.age >= 0',
        specification: 'inv: self.age >= 0',
        context: { box_id: person.id, name: 'Person', level: 'instances' },
        results: [
          { box_id: p1.id, name: 'p1', clause: 'self.age >= 0', outcome: 'breaks' },
          { box_id: p2.id, name: 'p2', clause: 'self.age >= 0', outcome: 'holds' },
        ],
      }],
    })
    const hints = await call('check_diagram')
    expect(hints.hints).toEqual([{ rule: 'ocl.invariant', rule_set: 'ocl', severity: 'warning', box_id: p1.id, message: "Object 'p1' breaks an invariant of Class 'Person': self.age >= 0" }])
    await expect(editor.hintMark('p1')).toBeVisible()

    // A text that does not parse is kept, and says where it fails.
    const broken = await call('edit_constraint', { constraint_id: added.id, specification: 'inv: self.age >=' })
    expect(broken).toMatchObject({ changed: true, id: added.id, specification: 'inv: self.age >=', parses: false, problem: { line: 1, column: 17 } })
    expect(await call('check_constraints', { constraint_id: added.id })).toMatchObject({ constraints: [{ id: added.id, problem: { line: 1, column: 17 }, results: [] }] })
    await expect(editor.hintMark('p1')).toHaveCount(0)
    await call('edit_constraint', { constraint_id: added.id, specification: 'inv: self.age >= 0' })
    await expect(editor.hintMark('p1')).toBeVisible()

    expect(await call('delete_constraint', { constraint_id: added.id })).toMatchObject({ changed: true })
    await expect(editor.element('inv: self.age >= 0')).toHaveCount(0)
    await expect(editor.hintMarks).toHaveCount(0)
    expect(await call('check_constraints')).toEqual({ constraints: [] })
    const notOne = await client.callTool({ name: 'delete_constraint', arguments: { constraint_id: p1.id } })
    expect(notOne.isError).toBe(true)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent puts an OCL constraint on an association: a note tied to the line, checked against it', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const person = await call('add_box', { name: 'Person', uml: { metaclass: 'Class' } })
    const order = await call('add_box', { name: 'Order', uml: { metaclass: 'Class' } })
    const places = await call('add_relationship', { from: person.id, to: order.id, label: 'places', uml: { metaclass: 'Association', target: { multiplicity: '1' } } })
    const many = 'inv: self.memberEnd->exists(upper > 1)'

    // On the relationship: a note beside the line, a dashed line from it to the line.
    const added = await call('add_constraint', { relationship_id: places.id, specification: many })
    expect(added).toMatchObject({ changed: true, relationship_id: places.id, name: many, specification: many, parses: true })
    await expect(editor.element(many).getByTestId('constraint-text')).toHaveText(`{${many}}`)
    await expect(editor.tethers).toHaveCount(1)
    // A box or a relationship, not both.
    const both = await client.callTool({ name: 'add_constraint', arguments: { box_id: person.id, relationship_id: places.id, specification: 'inv: true' } })
    expect(both.isError).toBe(true)

    // Checked against the association as an element of the model: one to one breaks it.
    expect(await call('check_constraints')).toEqual({
      constraints: [{
        id: added.id,
        name: many,
        specification: many,
        context: { relationship_id: places.id, name: 'places', level: 'element' },
        results: [{ relationship_id: places.id, name: 'places', clause: 'self.memberEnd->exists(upper > 1)', outcome: 'breaks' }],
      }],
    })
    const hints = await call('check_diagram')
    expect(hints.hints).toEqual([{ rule: 'ocl.invariant', rule_set: 'ocl', severity: 'warning', relationship_id: places.id, message: "Association 'places' breaks an invariant of Association 'places': self.memberEnd->exists(upper > 1)" }])

    // It goes with its relationship.
    await call('delete_relationships', { relationship_ids: [places.id] })
    await expect(editor.element(many)).toHaveCount(0)
    expect(await call('check_constraints')).toEqual({ constraints: [] })
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent checks a definition, an initial value at a create message and calls in order with check_constraints (#43)', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const account = await call('add_box', { name: 'Account', uml: { metaclass: 'Class', attributes: [{ name: 'balance', type: 'Integer' }], operations: [{ name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }], returnType: 'Integer' }] } })
    const acc = await call('add_box', { name: 'acc', uml: { metaclass: 'InstanceSpecification', classifier: 'Account', slots: [{ feature: 'balance', value: '100' }] } })
    const clerk = await call('add_box', { name: 'Clerk', uml: { metaclass: 'Class' } })
    const defined = await call('add_constraint', { box_id: account.id, specification: 'def: overdrawn : Boolean = balance < 0\ndef: balance : Integer = 1\ninv solvent: not overdrawn' })
    const initial = await call('add_constraint', { box_id: account.id, specification: 'context Account::balance : Integer\ninit: 0' })
    const withdraw = await call('add_constraint', { box_id: account.id, specification: 'context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: balance = balance@pre - amount' })
    await call('create_interaction', { name: 'Open', lifeline_box_ids: [clerk.id, acc.id] })
    const made = await call('add_message', { from: clerk.id, to: acc.id, kind: 'create', text: 'new' })
    const first = await call('add_message', { from: clerk.id, to: acc.id, kind: 'sync', text: 'withdraw(30)', operation: 'withdraw' })
    const second = await call('add_message', { from: clerk.id, to: acc.id, kind: 'sync', text: 'withdraw(80)', operation: 'withdraw' })

    const at = (message: Record<string, unknown>, text: string) => ({ interaction_id: expect.any(String), message_id: message.id, text })
    const shadows = "defines balance, which Class 'Account' has: a definition may not take the name of an attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)"
    const context = { box_id: account.id, name: 'Account', level: 'instances' }
    const { constraints } = await call('check_constraints')
    expect(constraints).toEqual([
      // The invariant reads what the definition defines; the definition of balance is not read, and said.
      {
        id: defined.id, name: 'overdrawn', specification: expect.any(String), context, conflicts: [shadows],
        // Again after each call (#44): after the second, whose precondition breaks, the balance is not known.
        results: [
          { box_id: acc.id, name: 'acc', clause: 'not overdrawn', invariant: 'solvent', outcome: 'holds' },
          { box_id: acc.id, name: 'acc', clause: 'not overdrawn', invariant: 'solvent', call: at(first, 'withdraw(30)'), outcome: 'holds' },
          {
            box_id: acc.id, name: 'acc', clause: 'not overdrawn', invariant: 'solvent', call: at(second, 'withdraw(80)'), outcome: 'undecided',
            reason: 'balance after withdraw(80) is not known: its precondition enough does not hold, and a postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3)',
          },
        ],
      },
      // The initial value at the create message, against the slot the object diagram gives acc.
      {
        id: initial.id, name: expect.any(String), specification: expect.any(String), context,
        results: [{ box_id: acc.id, name: 'acc', clause: '0', clause_kind: 'init', initial: 'balance', call: at(made, 'new'), outcome: 'breaks', said: '100', initial_value: '0' }],
      },
      // The second call sees the 70 the first left, which its postcondition determines.
      {
        id: withdraw.id, name: 'enough', specification: expect.any(String), context,
        results: [
          { box_id: acc.id, name: 'acc', clause: 'amount <= balance', clause_kind: 'pre', clause_name: 'enough', operation: 'Account::withdraw', call: at(first, 'withdraw(30)'), outcome: 'holds' },
          { box_id: acc.id, name: 'acc', clause: 'balance = balance@pre - amount', clause_kind: 'post', operation: 'Account::withdraw', call: at(first, 'withdraw(30)'), outcome: 'holds', determines: { balance: '70' } },
          { box_id: acc.id, name: 'acc', clause: 'amount <= balance', clause_kind: 'pre', clause_name: 'enough', operation: 'Account::withdraw', call: at(second, 'withdraw(80)'), outcome: 'breaks' },
          {
            box_id: acc.id, name: 'acc', clause: 'balance = balance@pre - amount', clause_kind: 'post', operation: 'Account::withdraw', call: at(second, 'withdraw(80)'), outcome: 'undecided',
            reason: 'balance after withdraw(80) is not known: its precondition enough does not hold, and a postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3)',
          },
        ],
      },
    ])
    // check_diagram says the same as hints.
    const hints = (await call('check_diagram')).hints as { rule: string; rule_set: string; box_id: string }[]
    expect(hints.filter((hint) => hint.rule_set === 'ocl' && hint.rule !== 'ocl.undecided').map((hint) => [hint.rule, hint.box_id])).toEqual([
      ['ocl.definition', defined.id],
      ['ocl.init', acc.id],
      ['ocl.precondition', acc.id],
    ])
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent checks invariants after each call, links a postcondition sets, calls inside a ref and a stereotype\'s definitions with check_constraints (#44)', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const customer = await call('add_box', { name: 'Customer', uml: { metaclass: 'Class', attributes: [{ name: 'vip', type: 'Boolean' }] } })
    const account = await call('add_box', { name: 'Account', uml: { metaclass: 'Class', operations: [{ name: 'transfer', parameters: [{ name: 'to', type: 'Customer' }] }, { name: 'upgrade' }] } })
    await call('add_relationship', { from: account.id, to: customer.id, label: 'owns', uml: { metaclass: 'Association', source: { role: 'accounts', multiplicity: '*' }, target: { role: 'owner', multiplicity: '1' } } })
    const ann = await call('add_box', { name: 'ann', uml: { metaclass: 'InstanceSpecification', classifier: 'Customer', slots: [{ feature: 'vip', value: 'false' }] } })
    const bob = await call('add_box', { name: 'bob', uml: { metaclass: 'InstanceSpecification', classifier: 'Customer', slots: [{ feature: 'vip', value: 'true' }] } })
    const acc = await call('add_box', { name: 'acc', uml: { metaclass: 'InstanceSpecification', classifier: 'Account' } })
    await call('add_relationship', { from: acc.id, to: ann.id, uml: { metaclass: 'Link', association: 'owns', source: { role: 'accounts' }, target: { role: 'owner' } } })
    const clerk = await call('add_box', { name: 'Clerk', uml: { metaclass: 'Class' } })
    const transfer = await call('add_constraint', { box_id: account.id, specification: 'context Account::transfer(to : Customer)\npost: owner = to' })
    const upgrade = await call('add_constraint', { box_id: account.id, specification: 'context Account::upgrade()\npre premium: owner.vip' })
    const few = await call('add_constraint', { box_id: customer.id, specification: 'inv few: accounts->size() <= 1' })

    // "Move" moves acc to bob; "Month" uses it, then upgrades acc: on the state Move left, bob a VIP.
    const move = await call('create_interaction', { name: 'Move', lifeline_box_ids: [clerk.id, acc.id] })
    const moved = await call('add_message', { from: clerk.id, to: acc.id, kind: 'sync', text: 'transfer(bob)', operation: 'transfer' })
    await call('create_interaction', { name: 'Month', lifeline_box_ids: [clerk.id, acc.id] })
    const use = await call('add_fragment', { operator: 'ref', text: 'Move', interaction_id: move.interaction_id })
    const upgraded = await call('add_message', { from: clerk.id, to: acc.id, kind: 'sync', text: 'upgrade()', operation: 'upgrade' })

    const at = (message: Record<string, unknown>, text: string, via?: Record<string, unknown>) => ({
      interaction_id: expect.any(String), message_id: message.id, text,
      ...(via && { via: [{ interaction_id: expect.any(String), fragment_id: via.id, text: 'Move' }] }),
    })
    const checked = (await call('check_constraints')).constraints as { id: string; results: Record<string, unknown>[] }[]
    const of = (constraint: Record<string, unknown>) => checked.find((one) => one.id === constraint.id)!.results
    // The link the postcondition sets is carried: on its own and walked into from Month's ref.
    expect(of(transfer)).toEqual([
      { box_id: acc.id, name: 'acc', clause: 'owner = to', clause_kind: 'post', operation: 'Account::transfer', call: at(moved, 'transfer(bob)'), outcome: 'holds', determines: { owner: 'bob' } },
      { box_id: acc.id, name: 'acc', clause: 'owner = to', clause_kind: 'post', operation: 'Account::transfer', call: at(moved, 'transfer(bob)', use), outcome: 'holds', determines: { owner: 'bob' } },
    ])
    expect(of(upgrade)).toEqual([
      { box_id: acc.id, name: 'acc', clause: 'owner.vip', clause_kind: 'pre', clause_name: 'premium', operation: 'Account::upgrade', call: at(upgraded, 'upgrade()'), outcome: 'holds' },
    ])
    // The invariant of the customers, after the call that changed their links: which accounts they have is not known.
    const why = (name: string) => `accounts after transfer(bob) is not known: the call changes the owner of acc, at whose other end ${name} is`
    expect(of(few)).toEqual([
      { box_id: ann.id, name: 'ann', clause: 'accounts->size() <= 1', invariant: 'few', outcome: 'holds' },
      { box_id: bob.id, name: 'bob', clause: 'accounts->size() <= 1', invariant: 'few', outcome: 'holds' },
      { box_id: ann.id, name: 'ann', clause: 'accounts->size() <= 1', invariant: 'few', call: at(moved, 'transfer(bob)'), outcome: 'undecided', reason: why('ann') },
      { box_id: bob.id, name: 'bob', clause: 'accounts->size() <= 1', invariant: 'few', call: at(moved, 'transfer(bob)'), outcome: 'undecided', reason: why('bob') },
      { box_id: ann.id, name: 'ann', clause: 'accounts->size() <= 1', invariant: 'few', call: at(moved, 'transfer(bob)', use), outcome: 'undecided', reason: why('ann') },
      { box_id: bob.id, name: 'bob', clause: 'accounts->size() <= 1', invariant: 'few', call: at(moved, 'transfer(bob)', use), outcome: 'undecided', reason: why('bob') },
      // No postcondition of upgrade says who owns acc after it: any customer may be its owner.
      ...['ann', 'bob'].map((name) => ({
        box_id: name === 'ann' ? ann.id : bob.id, name, clause: 'accounts->size() <= 1', invariant: 'few', call: at(upgraded, 'upgrade()'), outcome: 'undecided',
        reason: `accounts after upgrade() is not known: ${name} may be at the other end of the owner of acc, which is not known after it`,
      })),
    ])

    // A stereotype's definition, read by its invariant on each box it is applied to.
    const defined = await call('define_stereotype', { profile: 'Persistence', name: 'Entity', extends: ['Class'], tags: [{ name: 'table', type: 'String' }] })
    await call('open_view', { view_id: (defined.profile as { view_id: string }).view_id })
    const stored = await call('add_constraint', { box_id: (defined.stereotype as { id: string }).id, specification: 'def: named : Boolean = table <> null\ninv stored: named' })
    await call('apply_stereotype', { box_id: account.id, stereotype: 'Entity' })
    await call('apply_stereotype', { box_id: customer.id, stereotype: 'Entity', tagged_values: { table: 'customers' } })
    expect((await call('check_constraints', { constraint_id: stored.id })).constraints).toEqual([{
      id: stored.id, name: 'named', specification: expect.any(String), context: { box_id: (defined.stereotype as { id: string }).id, name: 'Entity', level: 'stereotype' },
      results: [
        { box_id: customer.id, name: 'Customer', clause: 'named', invariant: 'stored', outcome: 'holds' },
        { box_id: account.id, name: 'Account', clause: 'named', invariant: 'stored', outcome: 'breaks' },
      ],
    }])
    const hints = (await call('check_diagram')).hints as { rule: string; box_id: string; message: string }[]
    expect(hints.filter((hint) => hint.rule === 'uml.stereotype-constraint').map((hint) => [hint.box_id, hint.message])).toEqual([
      [account.id, "Class 'Account' breaks the invariant stored of «Entity»: named"],
    ])
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test("J7 An agent imports another tool's interaction overview and timing diagram as XMI, and exports them whole (#42)", async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    // The overview comes onto the visible view, which the answer names; each interaction it calls is a sequence diagram beside it.
    const before = (await call('read_diagram')) as { view: { id: string } }
    const overview = await call('import_diagram', { format: 'xmi', text: CAMEO_OVERVIEW_XMI })
    expect(overview).toMatchObject({ view_id: before.view.id, report: '4 elements and 3 relationships read, laid out as in the file.' })
    const read = (await call('read_diagram')) as { notation: string; boxes: { name: string; uml?: { metaclass: string; interaction?: string } }[]; referred: Record<string, { name: string }> }
    expect(read.notation).toBe('umlInteractionOverview')
    const checkout = read.boxes.find((one) => one.name === 'Checkout')!
    expect(checkout.uml?.metaclass).toBe('InteractionUse')
    expect(read.referred[checkout.uml!.interaction!]?.name).toBe('Checkout')
    // Exported, the interaction a node calls is there whole: its lifelines and its messages.
    const { text } = (await call('export_diagram', { format: 'xmi' })) as { text: string }
    expect(xmiProblems(text)).toEqual([])
    const all = [...readXmi(text).byId.values()]
    const called = all.find((one) => one.attributes['xmi:type'] === 'uml:Interaction' && one.attributes.name === 'Checkout')!
    expect(called.children.filter((one) => one.local === 'lifeline').map((one) => one.attributes.name)).toEqual(['Cart', 'Payments'])
    expect(called.children.filter((one) => one.local === 'message').map((one) => one.attributes.name)).toEqual(['pay()', 'paid'])

    // A timing diagram is a timing diagram of its own, which opens; the answer names it.
    const timing = (await call('import_diagram', { format: 'xmi', text: PAPYRUS_TIMING_XMI })) as { view_id: string }
    expect(timing.view_id).not.toBe(before.view.id)
    const timed = (await call('read_diagram')) as { view: { id: string }; notation: string; interaction: { state_changes: { state: string; at: number }[]; time_constraints: { text: string }[] } }
    expect(timed.view.id).toBe(timing.view_id)
    expect(timed.notation).toBe('umlTiming')
    expect(timed.interaction.state_changes.map((one) => [one.state, one.at])).toEqual([['Idle', 0], ['Closed', 0], ['Waiting', 3], ['Open', 3]])
    expect(timed.interaction.time_constraints.map((one) => one.text)).toEqual(['{t..t+3}', '{t <= 5}'])
    const { text: timingText } = (await call('export_diagram', { format: 'xmi' })) as { text: string }
    expect(xmiProblems(timingText)).toEqual([])
    expect([...readXmi(timingText).byId.values()].filter((one) => one.attributes['xmi:type'] === 'uml:StateInvariant')).toHaveLength(4)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent imports XMI of another tool and is told what was left out', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    // Enterprise Architect's XMI 2.1 (made up): its classes and use cases come in where its diagram had them.
    const imported = await call('import_diagram', { format: 'xmi', text: EA_XMI })
    expect(imported).toMatchObject({
      report: '6 elements and 3 relationships read, laid out as in the file. 1 InformationFlow skipped: not supported.',
    })
    for (const name of ['Customer', 'Order', 'Party', 'Clerk', 'Pay', 'Log in']) await expect(editor.element(name)).toBeVisible()
    expect(await call('read_diagram')).toMatchObject({
      notation: 'umlClass',
      boxes: expect.arrayContaining([expect.objectContaining({ name: 'Customer', uml: expect.objectContaining({ metaclass: 'Class', stereotypes: ['entity'] }) })]),
    })
    // What is no XMI is refused in words.
    const refused = await client.callTool({ name: 'import_diagram', arguments: { format: 'xmi', text: '<nothing/>' } })
    expect(refused.isError).toBe(true)
    expect(JSON.stringify(refused.content)).toContain('no UML model')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent moves a box into another and out to the top, and leaves a part off an added view', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const platform = await call('add_box', { name: 'Ride Platform', kind: 'softwareSystem' })
    const billing = await call('add_box', { name: 'Billing', kind: 'container' })
    await expect(editor.element('Billing')).toBeVisible()
    // Into another box (J121): gone from the Overview, a part of the platform, same ID.
    expect(await call('move_box_into', { box_id: billing.id, into_box_id: platform.id })).toMatchObject({ id: billing.id, parent: platform.id })
    await expect(editor.element('Billing')).toHaveCount(0)
    expect(await call('read_workspace')).toMatchObject({ boxes: expect.arrayContaining([expect.objectContaining({ id: billing.id, parent: platform.id })]) })
    // Not into itself, nor where it is already.
    const refused = await client.callTool({ name: 'move_box_into', arguments: { box_id: platform.id, into_box_id: platform.id } })
    expect(refused.isError).toBe(true)
    expect(JSON.stringify(refused.content)).toContain('cannot move')
    // Out to the top again, without into_box_id.
    expect(await call('move_box_into', { box_id: billing.id })).toMatchObject({ id: billing.id })
    await expect(editor.element('Billing')).toBeVisible()
    await call('move_box_into', { box_id: billing.id, into_box_id: platform.id })

    // A part on an added view inside a box is left off it (J94).
    await call('open_view', { inside_box_id: platform.id })
    await call('create_view', { name: 'Runtime', copy: true })
    await expect(editor.element('Billing')).toBeVisible()
    await call('leave_off_view', { box_ids: [billing.id] })
    await expect(editor.element('Billing')).toHaveCount(0)
    await expect(editor.leftOffNote).toHaveText(/Left off this view:\s*Billing/)
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent takes a tutorial with the learner: starts it in an empty workspace, reads where it is, checks, solves a step and jumps to a module', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  let client = new Client({ name: 'tutorial-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  let call = toolCaller(client)
  const refusal = async (name: string, args: Record<string, unknown> = {}) => {
    const answer = await client.callTool({ name, arguments: args })
    expect(answer.isError, JSON.stringify(answer.content)).toBe(true)
    return JSON.stringify(answer.content)
  }

  try {
    // The catalogue: both courses can be taken.
    expect(await call('list_tutorials')).toMatchObject({
      tutorials: expect.arrayContaining([
        expect.objectContaining({ id: 'fixture', name: 'How courses work', available: true, started: false }),
        expect.objectContaining({ id: 'c4', name: 'The C4 model', available: true, started: false }),
      ]),
    })
    // No course here yet: the status says how to start one.
    expect(await refusal('tutorial_status')).toContain('start_tutorial')

    // Only in an empty workspace: another one would end the pairing, which the agent is told.
    const shop = await call('add_box', { name: 'Shop', kind: 'softwareSystem' })
    expect(await refusal('start_tutorial', { tutorial_id: 'fixture' })).toContain('empty workspace')
    await expect(editor.lesson).toHaveCount(0)
    await call('delete_boxes', { box_ids: [shop.id] })
    expect(await refusal('start_tutorial', { tutorial_id: 'chess' })).toContain('list_tutorials')

    // Started here: the lesson opens beside the canvas, and the agent stays paired.
    expect(await call('start_tutorial', { tutorial_id: 'fixture' })).toMatchObject({ tutorial_id: 'fixture', step: { id: 'add-platform' } })
    await expect(editor.lessonStep).toHaveText('Add the platform')
    await expect(editor.element('Rider')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Agent sharing active' })).toBeVisible()
    expect(await call('list_tutorials')).toMatchObject({ tutorials: expect.arrayContaining([expect.objectContaining({ id: 'fixture', started: true, here: true })]) })

    // Where the learner is, and each check with why it is not done.
    expect(await call('tutorial_status')).toMatchObject({
      tutorial_id: 'fixture',
      module: { index: 0, id: 'first-box', title: 'A first box' },
      modules: [{ index: 0, done: false }, { index: 1, done: false }, { index: 2, done: false }],
      step: { id: 'add-platform', kind: 'do', number: 1, of: 2, done: false, hints: expect.arrayContaining([expect.stringContaining('Add shape')]) },
      checks: [
        { id: 'platform', pass: false, why: expect.stringContaining('There is no software system "Ride Platform" yet') },
        { id: 'platform-described', pass: false },
      ],
      steps_done: 0,
      steps: 7,
    })

    // The learner (here the agent) adds the box: the check ticks for both.
    await call('add_box', { name: 'Ride Platform', kind: 'softwareSystem' })
    expect(await call('check_tutorial_step')).toMatchObject({
      step_id: 'add-platform',
      done: false,
      checks: [{ id: 'platform', pass: true }, { id: 'platform-described', pass: false, why: expect.stringContaining('has no description yet') }],
    })
    await expect(editor.lessonCheck('Add the software system Ride Platform')).not.toContainText('Not done')
    await expect(editor.lessonCheck('Say what Ride Platform does')).toContainText('Not done')

    // "Do it for me" from the agent: one change, ticked in the lesson, taken back by one undo.
    expect(await call('solve_tutorial_step')).toMatchObject({ step_id: 'add-platform', changed: true, done: true })
    await expect(editor.lessonCheck('Say what Ride Platform does')).not.toContainText('Not done')
    expect(await call('solve_tutorial_step')).toMatchObject({ changed: false, done: true })
    await editor.undo()
    await expect(editor.lessonCheck('Say what Ride Platform does')).toContainText('Not done')
    await expect(editor.element('Ride Platform')).toBeVisible()
    await call('solve_tutorial_step')
    await expect(editor.lessonCheck('Say what Ride Platform does')).not.toContainText('Not done')

    // A quiz: the agent reads the question and the options, never the answer or the explanations.
    await editor.lessonPress('Next')
    await expect(editor.lessonStep).toHaveText('What kind of box?')
    const quiz = await call('tutorial_status')
    expect(quiz).toMatchObject({
      step: { id: 'platform-kind', kind: 'quiz' },
      quiz: { type: 'choose', question: 'Why is Ride Platform a software system?', answers: 'one', answered: false, options: expect.arrayContaining([{ id: 'owned', text: 'It delivers something to its users, and one team owns it' }]) },
      steps_done: 1,
    })
    expect(JSON.stringify(quiz)).not.toContain('built and run by one team')
    expect(JSON.stringify(quiz)).not.toContain('"right"')
    expect(await refusal('solve_tutorial_step')).toContain('quiz')
    // The learner answers it.
    await editor.lesson.getByRole('radio', { name: 'It delivers something to its users, and one team owns it' }).check()
    await editor.lessonPress('Check answer')

    // A jump to a module: its checkpoint in place of the diagram, the lesson at its first step.
    expect(await refusal('load_tutorial_checkpoint', { module: 7 })).toContain('module')
    expect(await call('load_tutorial_checkpoint', { module: 1 })).toMatchObject({ module: { index: 1, id: 'who-uses-it' }, step: { id: 'mend-line', kind: 'fix' } })
    await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 1 of 4')
    await expect(editor.relationship('uses')).toHaveCount(1)
    expect(await call('tutorial_status')).toMatchObject({
      module: { index: 1 },
      step: { id: 'mend-line' },
      checks: [{ id: 'line-says', pass: false, why: expect.stringContaining('"uses" tells nothing') }, { id: 'rider-described', pass: false }],
    })
    expect(await call('solve_tutorial_step')).toMatchObject({ step_id: 'mend-line', done: true })
    await expect(editor.relationship('Finds and rents bikes with')).toHaveCount(1)

    // The lesson and the agent keep one bookmark: a reload keeps the agent's jump, and opens the first step not done
    // from the module jumped to, not the quiz the learner left before it.
    expect(await call('tutorial_status')).toMatchObject({ module: { index: 1 }, step: { id: 'mend-line', done: true } })
    await page.reload()
    await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 2 of 4')
    await expect(editor.lessonStep).toHaveText('Sort the boxes')
    // A reload ends the pairing (a browser lets agents in again by itself only when told to): the agent is paired again.
    await client.close()
    const again = await editor.connectAgent()
    client = new Client({ name: 'tutorial-journey', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(again.url), { requestInit: { headers: { Authorization: `Bearer ${again.token}` } } }))
    call = toolCaller(client)

    // A sort answered wrong: the agent learns which cards are misplaced, never the group they belong in (#57).
    const card = (name: string) => editor.lesson.getByRole('button', { name, exact: true })
    const group = (name: string) => editor.lesson.getByRole('group', { name, exact: true })
    await card('Rider').dragTo(group('Person'))
    await card('Ride Platform').dragTo(group('Person'))
    await editor.lessonPress('Check answer')
    const sorted = await call('tutorial_status')
    expect(sorted).toMatchObject({ step: { id: 'sort-boxes' }, quiz: { type: 'sort', answered: true, right: false, misplaced: ['platform'] }, steps_done: 3 })
    expect(JSON.stringify(sorted)).not.toContain('what Bike Share builds and runs')
    await card('Ride Platform').dragTo(group('Software system'))
    await editor.lessonPress('Check answer')
    expect(await call('tutorial_status')).toMatchObject({ quiz: { right: true }, steps_done: 4 })

    // A jump forgets the answers of the steps to be done again (#57): only the first module stays done.
    expect(await call('load_tutorial_checkpoint', { module: 1 })).toMatchObject({ step: { id: 'mend-line' }, steps_done: 2 })

    // In a module of the learner's own, a jump would replace their diagram: the agent is warned first (#57).
    expect(await call('load_tutorial_checkpoint', { module: 2 })).toMatchObject({ step: { id: 'own-system' } })
    await call('add_box', { name: 'Book Club', kind: 'softwareSystem' })
    await expect(editor.element('Book Club')).toBeVisible()
    expect(await refusal('load_tutorial_checkpoint', { module: 0 })).toContain('overwrite')
    await expect(editor.element('Book Club')).toBeVisible()
    expect(await call('load_tutorial_checkpoint', { module: 0, overwrite: true })).toMatchObject({ step: { id: 'add-platform' } })
    await expect(editor.element('Book Club')).toHaveCount(0)
    await expect(editor.element('Rider')).toBeVisible()
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test("J7 An agent changes a box's kind, keeping its ID, name and relationships, and is told what it may not become", async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    const staff = await call('add_box', { name: 'Staff' })
    const backend = await call('add_box', { name: 'Backend', kind: 'container', technology: 'Go' })
    await expect(editor.element('Backend')).toBeVisible()
    await call('add_relationship', { from: staff.id, to: backend.id, label: 'Repairs bikes using' })
    // A plain box becomes a person (J122): same ID, same name, its line kept.
    expect(await call('change_box_kind', { box_id: staff.id, kind: 'person' })).toMatchObject({ id: staff.id, kind: 'person', dropped: [] })
    await expect(editor.element('Staff')).toContainText('Person')
    // A container becomes a software system: what it cannot carry is said.
    expect(await call('change_box_kind', { box_id: backend.id, kind: 'softwareSystem' })).toMatchObject({ id: backend.id, kind: 'softwareSystem', dropped: ['its technology "Go"'] })
    await expect(editor.element('Backend')).toContainText('Software system')
    expect(await call('read_workspace')).toMatchObject({
      boxes: expect.arrayContaining([expect.objectContaining({ id: staff.id, name: 'Staff', kind: 'person' }), expect.objectContaining({ id: backend.id, name: 'Backend', kind: 'softwareSystem' })]),
      relationships: [expect.objectContaining({ from: staff.id, to: backend.id, label: 'Repairs bikes using' })],
    })
    // With an outline, or as a UML class.
    expect(await call('change_box_kind', { box_id: backend.id, kind: 'container', shape: 'cylinder' })).toMatchObject({ kind: 'container', shape: 'cylinder' })
    expect(await call('change_box_kind', { box_id: backend.id, kind: 'box', uml: { metaclass: 'Class' } })).toMatchObject({ kind: 'box', uml: { metaclass: 'Class' } })
    // Or as a SysML part def: its UML goes, as a kind without UML has none.
    expect(await call('change_box_kind', { box_id: backend.id, kind: 'box', sysml: { metaclass: 'PartDefinition' } })).toMatchObject({ kind: 'box', sysml: { metaclass: 'PartDefinition' }, dropped: [] })
    await expect(editor.element('Backend').getByTestId('sysml-keyword')).toHaveText('«part def»')
    // Or as a shape of a cloud's library (J76): its icon, large; a box is added as one too.
    expect(await call('change_box_kind', { box_id: backend.id, kind: 'box', shape: 'icon', icon: 'aws-aws-lambda' })).toMatchObject({ kind: 'box', shape: 'icon', icon: 'aws-aws-lambda' })
    await expect(editor.element('Backend').getByRole('img', { name: 'AWS Lambda' })).toBeVisible()
    await call('add_box', { name: 'Files', shape: 'icon', icons: ['aws-amazon-simple-storage-service'] })
    await expect(editor.element('Files').getByRole('img')).toBeVisible()
    // Refused where the model forbids it, in words: a port stands on the border of a box.
    const refused = await client.callTool({ name: 'change_box_kind', arguments: { box_id: staff.id, kind: 'box', uml: { metaclass: 'Port' } } })
    expect(refused.isError).toBe(true)
    expect(JSON.stringify(refused.content)).toContain('stands in none')
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test("J7 An agent imports another tool's ref with gates and reads each gate, on its message and on the ref (#45)", async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    // MagicDraw's "Checkout" pays through the gates of its ref Pay; Pay's log() goes out through a gate nothing binds.
    const imported = await call('import_diagram', { format: 'xmi', text: CAMEO_GATE_XMI })
    expect(imported.report).toContain('1 message skipped: on a gate that binds to no message.')
    await expect(page.getByRole('tab', { name: 'Checkout', exact: true })).toHaveAttribute('aria-selected', 'true')
    const read = await call('read_diagram')
    const ref = (read.interaction as { fragments: { id: string }[] }).fragments[0]!.id
    const [shop, bank] = ['Shop', 'Bank'].map((name) => (read.boxes as { id: string; name: string }[]).find((one) => one.name === name)!.id)
    expect(read).toMatchObject({
      interaction: {
        messages: [
          { text: 'buy()' },
          { id: expect.any(String), text: 'pay(30)', from: shop, to: bank, gate: { end: 'to', name: 'pay', ref_id: ref } },
          { text: 'paid', from: bank, to: shop, gate: { end: 'from', name: 'paid', ref_id: ref } },
          { text: 'done' },
        ],
        fragments: [{ operator: 'ref', text: 'Pay', gates: [{ name: 'pay', direction: 'in' }, { name: 'paid', direction: 'out' }] }],
      },
    })
    const messages = (read.interaction as { messages: { id: string }[] }).messages
    expect((read.interaction as { fragments: { gates: { message_id: string }[] }[] }).fragments[0]!.gates.map((gate) => gate.message_id)).toEqual([messages[1]!.id, messages[2]!.id])
    // Inside Pay, the formal gates: no ref of its own.
    await page.getByRole('button', { name: 'Open fragment ref Pay' }).click()
    expect(await call('read_diagram')).toMatchObject({
      interaction: { messages: [{ text: 'pay(amount)', from: shop, to: bank, gate: { end: 'from', name: 'pay' } }, { text: 'paid', from: bank, to: shop, gate: { end: 'to', name: 'paid' } }] },
    })
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})

test('J7 An agent changes nothing while the person looks at the past, and move_history brings them back to now (J150)', async ({ editor, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'editor-tools-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = toolCaller(client)

  try {
    await call('add_box', { name: 'Shop' })
    await call('add_box', { name: 'Billing' })
    await editor.openHistory()
    await editor.pickChange(1)
    await expect(editor.pastBar).toContainText('Viewing change 1 of 2')

    const refused = await client.callTool({ name: 'add_box', arguments: { name: 'Bank' } })
    expect(refused.isError).toBe(true)
    const said = JSON.stringify(refused.content)
    expect(said).toContain('viewing the past')
    expect(said).toContain('move_history')
    expect(await call('read_history')).toMatchObject({ position: 1, total: 2 })
    await expect(editor.element('Bank')).toHaveCount(0)

    // go_to the last position ends the look back; the agent's own go_to enters none.
    await call('move_history', { action: 'go_to', position: 2 })
    await expect(editor.pastBar).toHaveCount(0)
    await call('move_history', { action: 'go_to', position: 1 })
    await expect(editor.pastBar).toHaveCount(0)
    await call('move_history', { action: 'go_to', position: 2 })
    await call('add_box', { name: 'Bank' })
    await expect(editor.element('Bank')).toBeVisible()
    expect(await call('read_history')).toMatchObject({ position: 3, total: 3 })
    expect(consoleErrors).toEqual([])
  } finally {
    await client.close()
  }
})
