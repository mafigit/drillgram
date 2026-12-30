import { readFile } from 'node:fs/promises'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J201 An agent works without an open tab: docs/journeys.md#j201-an-agent-works-without-an-open-tab
test('J201 An agent with an access token finds and reads a diagram with no tab open, until the token is revoked', async ({ editor, page, request, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Checkout API')
  const link = page.url()
  for (const name of ['Payments team', 'Payments archive']) expect((await page.request.post('/api/workspaces', { data: { name } })).ok()).toBe(true)

  // A token, under "Account".
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Access tokens' }).click()
  const dialog = page.getByRole('dialog', { name: 'Access tokens' })
  await expect(dialog).toContainText('You have no tokens.')
  await expect(dialog.getByLabel('Name')).toBeFocused()
  await expect(dialog.getByLabel('Ends after (days)')).toHaveValue('90')
  await dialog.getByLabel('Name').fill('Laptop')
  await dialog.getByRole('button', { name: 'Make token' }).click()
  const url = await dialog.getByLabel('MCP URL').inputValue()
  const token = await dialog.getByLabel('Bearer token').inputValue()
  expect(url).toBe(new URL('/mcp', page.url()).href)
  expect(token).toMatch(/^drillgram_[0-9a-f]{64}$/)
  await expect(dialog.getByLabel('Bearer token')).toHaveAttribute('type', 'password')
  await expect(dialog.getByRole('listitem')).toHaveCount(1)
  await expect(dialog.getByRole('listitem')).toContainText('Laptop')
  await expect(dialog.getByRole('listitem')).toContainText('Never used')

  // Nobody has Drillgram open: this is an answer of the server, not the app.
  await page.goto('/api/health')
  const client = new Client({ name: 'drillgram-journey', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  try {
    // Two that fit are asked back, a pasted link is the one it names, with its view.
    const several = await client.callTool({ name: 'open_workspace', arguments: { workspace: 'Payments' } })
    expect(several.isError).toBe(true)
    expect(JSON.stringify(several.content)).toMatch(/Payments team.*Payments archive|Payments archive.*Payments team/)
    const opened = await client.callTool({ name: 'open_workspace', arguments: { workspace: link } })
    expect(opened).toMatchObject({ structuredContent: { workspace: { name: 'My workspace' } } })
    const { diagram } = opened.structuredContent as { diagram: string }
    expect(await client.callTool({ name: 'read_diagram', arguments: { diagram } })).toMatchObject({
      structuredContent: { title: 'Online Shop', elements: [expect.objectContaining({ name: 'Checkout API', kind: 'container' })] },
    })
  } finally {
    await client.close()
  }

  // The token is told once; when it was used is told, and revoked it lets nobody in.
  await editor.open()
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Access tokens' }).click()
  await expect(dialog.getByRole('listitem')).toContainText('Last used')
  await expect(dialog.getByLabel('Bearer token')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Revoke Laptop' }).click()
  await dialog.getByRole('button', { name: 'Revoke', exact: true }).click()
  await expect(dialog).toContainText('You have no tokens.')
  const refused = await request.post(url, {
    headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  })
  expect(refused.status()).toBe(401)
  expect(consoleErrors).toEqual([])
})

test('J201 The tokens fit a narrow screen, however long a name is', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const name = 'The agent on the workstation in the office on the second floor'
  expect((await page.request.post('/api/me/tokens', { data: { name, days: 30 } })).ok()).toBe(true)
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/')
  await new Home(page).menu.click()
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Access tokens' }).click()
  const dialog = page.getByRole('dialog', { name: 'Access tokens' })
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByRole('button', { name: 'Make token' }).click()
  await expect(dialog.getByRole('listitem')).toHaveCount(2)
  await expect(dialog.getByLabel('Bearer token')).toBeVisible()
  expect(await dialog.evaluate((it) => it.scrollWidth - it.clientWidth)).toBeLessThanOrEqual(0)
  await expect(dialog.getByRole('button', { name: `Revoke ${name}` }).first()).toBeInViewport({ ratio: 1 })
  expect(consoleErrors).toEqual([])
})

test('J201 A new token stays in sight while the window gets narrow and wide again', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Access tokens' }).click()
  const dialog = page.getByRole('dialog', { name: 'Access tokens' })
  await dialog.getByLabel('Name').fill('Laptop')
  await dialog.getByRole('button', { name: 'Make token' }).click()
  const token = await dialog.getByLabel('Bearer token').inputValue()
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    // Home folds its sidebar to the button "Menu", or shows it again (under the dialog, so no role is asked for).
    await expect(page.getByLabel('Menu', { exact: true })).toHaveCount(width < 600 ? 1 : 0)
    await expect(dialog.getByLabel('Bearer token')).toHaveValue(token)
  }
  // Closed, it is gone for good, and the page takes presses again.
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Access tokens' }).click()
  await expect(dialog.getByRole('listitem')).toHaveCount(1)
  await expect(dialog.getByLabel('Bearer token')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J201 An agent that may change draws in a diagram people have open, and undoes its own changes alone', async ({ editor, page, consoleErrors }) => {
  await page.request.patch('/api/me', { data: { name: 'Ada' } })
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await expect(page).toHaveURL(/\/view\/inside-/)
  const inside = page.url()

  // Two tokens: reading is what one gets unless asked for more, and the list tells them apart.
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Access tokens' }).click()
  const dialog = page.getByRole('dialog', { name: 'Access tokens' })
  await expect(dialog.getByLabel('It may')).toHaveValue('read')
  const url = await (async () => {
    await dialog.getByLabel('Name').fill('Reader')
    await dialog.getByRole('button', { name: 'Make token' }).click()
    return dialog.getByLabel('MCP URL').inputValue()
  })()
  const reads = await dialog.getByLabel('Bearer token').inputValue()
  await dialog.getByLabel('Name').fill('Laptop')
  await dialog.getByLabel('It may').selectOption('Read and change')
  await dialog.getByRole('button', { name: 'Make token' }).click()
  await expect(dialog.getByLabel('Bearer token')).not.toHaveValue(reads)
  const changes = await dialog.getByLabel('Bearer token').inputValue()
  await expect(dialog.getByRole('listitem')).toContainText([/Laptop\s*Reads and changes/, /Reader\s*Only reads/])
  // The next one only reads again, unless it is asked for.
  await expect(dialog.getByLabel('It may')).toHaveValue('read')
  await page.keyboard.press('Escape')
  await editor.openHistory()

  const agents: Client[] = []
  const agentWith = async (token: string) => {
    const client = new Client({ name: 'drillgram-journey', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
    agents.push(client)
    return client
  }
  try {
    const reader = await agentWith(reads)
    const laptop = await agentWith(changes)
    const opened = await laptop.callTool({ name: 'open_workspace', arguments: { workspace: new URL(inside).pathname.split('/')[2]! } })
    const { diagram } = opened.structuredContent as { diagram: string }
    const refused = await reader.callTool({ name: 'add_box', arguments: { diagram, name: 'Payments' } })
    expect(refused).toMatchObject({ isError: true })
    expect(JSON.stringify(refused.content)).toContain('This access token only reads. Nothing was changed.')

    // On the Overview, while the person looks at the inside of a box: what they look at stays, and the history tells.
    const add = async (name: string, at = diagram) => {
      expect(await laptop.callTool({ name: 'add_box', arguments: { diagram: at, name, kind: 'softwareSystem' } })).toMatchObject({ structuredContent: { name } })
    }
    await add('Payments')
    await expect(editor.changes).toHaveText([/^Added software system "Online Shop"\s*by Ada/, /^Agent: Added software system "Payments"\s*by Ada/])
    expect(page.url()).toBe(inside)

    // Where the person is it comes in as they look, and what both draw at one moment is all there.
    await editor.backTo('Overview')
    await expect(editor.element('Payments')).toBeVisible()
    await Promise.all([add('Mailer'), editor.addElement('Person', 'Customer')])
    for (const name of ['Online Shop', 'Payments', 'Mailer', 'Customer']) await expect(editor.element(name)).toBeVisible()
    await expect(editor.changes).toHaveCount(4)

    // The person takes back the agent's change as any other; the agent does not take back theirs.
    await add('Ledger')
    await expect(editor.element('Ledger')).toBeVisible()
    await editor.undo()
    await expect(editor.element('Ledger')).toHaveCount(0)
    await editor.addElement('Person', 'Clerk')
    await expect.poll(async () => JSON.stringify(await laptop.callTool({ name: 'read_diagram', arguments: { diagram } }))).toContain('Clerk')
    const notIts = await laptop.callTool({ name: 'move_history', arguments: { diagram, action: 'undo' } })
    expect(notIts).toMatchObject({ isError: true })
    expect(JSON.stringify(notIts.content)).toContain('you did not make')
    await add('Archive')
    await expect(editor.element('Archive')).toBeVisible()
    expect((await laptop.callTool({ name: 'move_history', arguments: { diagram, action: 'undo' } })).isError).toBeFalsy()
    await expect(editor.element('Archive')).toHaveCount(0)
    await expect(editor.element('Clerk')).toBeVisible()

    // Signs the server has no font for: written as they were said, and undone.
    const description = 'Orders → bank, ≤ 3 days ✓ 🚀 注文を受け付けて発送します。'
    const signs = await laptop.callTool({ name: 'add_box', arguments: { diagram, name: 'Bank', kind: 'softwareSystem', description } })
    expect(signs).toMatchObject({ structuredContent: { name: 'Bank' } })
    const read = await laptop.callTool({ name: 'read_diagram', arguments: { diagram } })
    expect((read.structuredContent as { elements: { name: string; description?: string }[] }).elements.find((box) => box.name === 'Bank')?.description).toBe(description)
    await expect(editor.element('Bank')).toContainText(description)
    expect((await laptop.callTool({ name: 'move_history', arguments: { diagram, action: 'undo' } })).isError).toBeFalsy()
    await expect(editor.element('Bank')).toHaveCount(0)
  } finally {
    for (const client of agents) await client.close()
  }
  // As the server has it.
  await page.reload()
  for (const name of ['Online Shop', 'Payments', 'Mailer', 'Customer', 'Clerk']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J201 The pictures an agent gets of a diagram with icons and lines are those the app exports', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop', { description: 'Sells books online' })
  await editor.addElement('Software System', 'Ledger')
  await editor.addElement('Software System', 'Bank')
  await editor.connect('Online Shop', 'Bank', 'Pays with')
  await editor.connect('Online Shop', 'Ledger', 'Books in')
  await editor.openIconPicker('Ledger')
  await editor.iconPicker.getByRole('combobox', { name: 'Find an icon' }).fill('postgres')
  await editor.iconPicker.getByRole('option', { name: 'PostgreSQL', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(editor.element('Ledger').getByRole('img', { name: 'PostgreSQL' })).toBeVisible()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
  const ofTheApp = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(ofTheApp.match(/<image /g)).toHaveLength(2)
  for (const label of ['Pays with', 'Books in']) expect(ofTheApp).toContain(label)

  const { token } = (await (await page.request.post('/api/me/tokens', { data: { name: 'Laptop', days: 30, mayChange: true } })).json()) as { token: string }
  const diagram = new URL(page.url()).pathname
  const client = new Client({ name: 'drillgram-journey', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', page.url()), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  try {
    const exported = await client.callTool({ name: 'export_diagram', arguments: { diagram, format: 'svg' } })
    // The app's file carries its fonts besides.
    expect((exported.structuredContent as { text: string }).text).toBe(ofTheApp.replace(/<style>.*?<\/style>/s, ''))

    const png = await client.callTool({ name: 'export_diagram', arguments: { diagram, format: 'png' } })
    const [image, ...words] = png.content as { type: string; data: string; mimeType: string }[]
    expect(image).toMatchObject({ type: 'image', mimeType: 'image/png' })
    expect(words).toEqual([])
    const download = await editor.exportAs('PNG')
    expect(png.structuredContent).toMatchObject({ file_name: download.suggestedFilename(), format: 'png', scale: 2 })
    const ofTheAppToo = (await readFile(await download.path())).toString('base64')
    const { sizes, apart, drawn } = await compared(page, image!.data, ofTheAppToo)
    expect(sizes[0]).toEqual(sizes[1])
    // The edges of letters, which each paints in its own way; what is drawn is far more.
    expect(apart).toBeLessThan(0.02)
    expect(drawn).toBeGreaterThan(5 * apart)

    // What no font of the server's has is a frame, and is named; an arrow it has.
    await client.callTool({ name: 'add_box', arguments: { diagram, name: 'Audit', kind: 'softwareSystem', description: 'Orders → bank 🚀' } })
    const signs = await client.callTool({ name: 'export_diagram', arguments: { diagram, format: 'png' } })
    expect(signs.structuredContent).toMatchObject({ format: 'png', signs_without_a_font: ['🚀'] })
    expect((signs.content as { text?: string }[])[1]!.text).toContain('🚀')
  } finally {
    await client.close()
  }
  expect(consoleErrors).toEqual([])
})

test('J201 An agent looks at a part of a diagram close up, the same without a tab and with one', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop', { description: 'Sells books online' })
  await editor.addElement('Software System', 'Ledger')
  await editor.addElement('Software System', 'Bank')
  await editor.connect('Online Shop', 'Bank', 'Pays with')
  await editor.connect('Online Shop', 'Ledger', 'Books in')
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')

  const diagram = new URL(page.url()).pathname
  const alone = await agentOf(page)
  const { url, token } = await editor.connectAgent()
  const paired = new Client({ name: 'drillgram-journey', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
  await paired.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  type Area = { x: number; y: number; width: number; height: number }
  type Shown = { width: number; height: number; scale: number; area: Area; diagram_area: Area }
  /** The same asked of both: what each says of its picture, and the pictures. */
  const both = async (part: object) => {
    const asked = { format: 'png', ...part }
    const said = [await alone.callTool({ name: 'export_diagram', arguments: { diagram, ...asked } }), await paired.callTool({ name: 'export_diagram', arguments: asked })]
    const [without, withTab] = said.map((one) => {
      const { width, height, scale, area, diagram_area } = answer(one) as unknown as Shown
      return { width, height, scale, area, diagram_area }
    }) as [Shown, Shown]
    expect(without).toEqual(withTab)
    const { sizes, apart, drawn } = await compared(page, ...(said.map((one) => (one.content as { data: string }[])[0]!.data) as [string, string]))
    expect(sizes).toEqual([[without.width, without.height], [without.width, without.height]])
    // The edges of letters, which each paints in its own way.
    expect(apart).toBeLessThan(0.03)
    expect(drawn).toBeGreaterThan(3 * apart)
    return without
  }
  try {
    const read = answer(await alone.callTool({ name: 'read_diagram', arguments: { diagram } })) as {
      boxes: { id: string; name: string }[]; positions: Record<string, { x: number; y: number }>; sizes: Record<string, { width: number; height: number }>; usual_size: { width: number; height: number }
    }
    expect(answer(await paired.callTool({ name: 'read_diagram', arguments: {} }))).toMatchObject({ sizes: read.sizes, usual_size: read.usual_size })
    const placeOf = (name: string): Area => {
      const { id } = read.boxes.find((box) => box.name === name)!
      return { ...read.positions[id]!, ...(read.sizes[id] ?? read.usual_size) }
    }
    const holds = (outer: Area, inner: Area) => outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height

    const whole = await both({})
    const ledger = await both({ boxes: ['ledger'] })
    expect(ledger.scale).toBe(2)
    expect(holds(ledger.area, placeOf('Ledger'))).toBe(true)
    expect(ledger.area.width).toBeLessThan(placeOf('Ledger').width + 100)
    expect(ledger.diagram_area).toEqual(whole.diagram_area)

    const two = await both({ boxes: ['Ledger', 'Bank'] })
    for (const name of ['Ledger', 'Bank']) expect(holds(two.area, placeOf(name))).toBe(true)

    // The place and the size it is read with are the picture, from edge to edge.
    const bank = placeOf('Bank')
    expect(await both({ area: bank })).toMatchObject({ area: bank, width: 2 * bank.width, height: 2 * bank.height, scale: 2 })

    for (const [part, words] of [
      [{ boxes: ['Mailer'] }, /no box .*"Mailer".*read_diagram/i],
      [{ boxes: ['Ledger'], area: bank }, /either boxes or an area/i],
      [{ area: { x: 90_000, y: 90_000, width: 100, height: 100 } }, /outside.*diagram/i],
    ] as const) {
      const refused = [await alone.callTool({ name: 'export_diagram', arguments: { diagram, format: 'png', ...part } }), await paired.callTool({ name: 'export_diagram', arguments: { format: 'png', ...part } })]
      for (const one of refused) {
        expect(one.isError).toBe(true)
        expect((one.content as { text: string }[])[0]!.text).toMatch(words)
      }
      expect(refused[0]!.content).toEqual(refused[1]!.content)
    }
  } finally {
    await alone.close()
    await paired.close()
  }
  expect(consoleErrors).toEqual([])
})

/** Two PNGs beside each other: their sizes, the share of pixels that are clearly another colour, and of those that are not the canvas's. */
const compared = (page: Page, one: string, other: string) =>
  page.evaluate(async (pngs) => {
    const pictures = await Promise.all(
      pngs.map(async (png) => {
        const image = new Image()
        image.src = `data:image/png;base64,${png}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        return context.getImageData(0, 0, canvas.width, canvas.height)
      }),
    )
    const [a, b] = pictures as [ImageData, ImageData]
    const far = (n: number, from: (at: number) => number, most: number) => [0, 1, 2].some((c) => Math.abs(a.data[n + c]! - from(c)) > most)
    let [apart, drawn] = [0, 0]
    for (let n = 0; n < a.data.length; n += 4) {
      if (far(n, (c) => b.data[n + c]!, 64)) apart++
      if (far(n, (c) => a.data[c]!, 8)) drawn++
    }
    const all = a.data.length / 4
    return { sizes: [[a.width, a.height], [b.width, b.height]], apart: apart / all, drawn: drawn / all }
  }, [one, other])

/** An agent with a token of the person's that may change, made without the dialog. */
async function agentOf(page: Page): Promise<Client> {
  const { token } = (await (await page.request.post('/api/me/tokens', { data: { name: 'Laptop', days: 30, mayChange: true } })).json()) as { token: string }
  const client = new Client({ name: 'drillgram-journey', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', page.url()), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  return client
}

const answer = (said: { structuredContent?: unknown; isError?: boolean; content: unknown }) => {
  expect(said.isError, JSON.stringify(said.content)).toBeFalsy()
  return said.structuredContent as Record<string, unknown>
}

test('J201 An agent finds icons of the app and of the space, and puts them on boxes people see', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const { id: space } = (await (await page.request.post('/api/spaces', { data: { name: 'Platform' } })).json()) as { id: string }
  const leaf = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 20C4 9 11 4 20 4c0 9-5 16-16 16z"/></svg>'
  expect((await page.request.put(`/api/spaces/${space}/icons/demo`, { data: { name: 'Demo Icons', licence: 'MIT', author: 'Demo Studio', icons: { leaf } } })).ok()).toBe(true)
  const { id } = (await (await page.request.post('/api/workspaces', { data: { name: 'Checkout', space } })).json()) as { id: string }
  await page.goto(`/w/${id}`)
  await editor.addElement('Software System', 'Ledger')
  await editor.addElement('Software System', 'Garden')
  await editor.openHistory()
  const client = await agentOf(page)
  try {
    const diagram = `/w/${id}`
    const call = async (name: string, args: object) => answer(await client.callTool({ name, arguments: { diagram, ...args } }))
    expect(await call('search_icons', { query: 'postgresql' })).toMatchObject({ icons: expect.arrayContaining([{ name: 'postgresql', title: 'PostgreSQL', set: 'brands', licence: 'CC0-1.0', where: 'app' }]) })
    expect(await call('search_icons', { query: 'demo:' })).toEqual({ icons: [{ name: 'demo:leaf', title: 'leaf', where: 'space', set: 'Demo Icons', licence: 'MIT', author: 'Demo Studio' }] })
    await call('set_box_icons', { box_id: 'Ledger', icons: ['postgresql'] })
    await expect(editor.element('Ledger').getByRole('img', { name: 'PostgreSQL' })).toBeVisible()
    await call('set_box_icons', { box_id: 'Garden', icons: ['demo:leaf'] })
    await expect(editor.element('Garden').getByRole('img', { name: 'demo:leaf' })).toBeVisible()
    // Each is one step of the history, the picture of the space's icon in it.
    await expect(editor.changes).toHaveCount(4)
    // A cloud's frame has its icon too. What the agent is given of all this is what the app exports.
    await call('group_boxes', { box_ids: ['Ledger'], name: 'Cloud', style: 'awsCloud' })
    await expect(editor.changes).toHaveCount(5)
    const ofTheApp = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
    expect(ofTheApp.match(/<image /g)!.length).toBeGreaterThan(4)
    expect((await call('export_diagram', { format: 'svg' })).text).toBe(ofTheApp.replace(/<style>.*?<\/style>/s, ''))
    for (let n = 0; n < 2; n++) await call('move_history', { action: 'undo' })
    await expect(editor.element('Garden').getByRole('img', { name: 'demo:leaf' })).toHaveCount(0)
  } finally {
    await client.close()
  }
  expect(consoleErrors).toEqual([])
})

test('J201 An agent gathers a landscape from the workspaces of the teams, and brings it up to date', async ({ editor, page, newAccount, browserOf, consoleErrors }) => {
  await editor.open()
  await editor.newWorkspace('Payments team')
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Ride Platform')
  await editor.connect('Customer', 'Ride Platform', 'Uses')
  await editor.newWorkspace('Core team')
  await editor.addElement('Software System', 'Fleet Registry')
  // Somebody else's, which this person may not open.
  const ben = await browserOf(await newAccount('Ben'))
  expect((await ben.page.request.post('/api/workspaces', { data: { name: 'Acquisition' } })).ok()).toBe(true)
  await editor.newWorkspace('Landscape')
  await editor.openHistory()
  const client = await agentOf(page)
  try {
    const diagram = new URL(page.url()).pathname
    const call = (name: string, args: object = {}) => client.callTool({ name, arguments: { diagram, ...args } })
    const refused = await call('gather_workspaces', { workspaces: ['Payments team', 'Acquisition'] })
    expect(refused).toMatchObject({ isError: true })
    const [asked, others] = JSON.stringify(refused.content).split('The others are')
    expect(asked).toContain('Unknown workspace: Acquisition')
    expect(others).toMatch(/Payments team.*Core team/)
    expect(others).not.toContain('Acquisition')

    answer(await call('gather_workspaces', { workspaces: ['Payments team', 'Core team'] }))
    for (const name of ['Customer', 'Ride Platform', 'Fleet Registry']) await expect(editor.element(name)).toBeVisible()
    await expect(editor.element('Customer')).toContainText('from Payments team')
    await expect(editor.changes).toHaveText([/^Agent: Gathered from "Payments team" and "Core team": 3 added/])

    await editor.openWorkspace('Core team')
    await editor.rename('Fleet Registry', 'Bikes')
    await editor.openWorkspace('Landscape')
    answer(await call('update_from_sources'))
    await expect(editor.element('Bikes')).toContainText('from Core team')
    await expect(editor.element('Fleet Registry')).toHaveCount(0)
    answer(await call('move_history', { action: 'undo' }))
    await expect(editor.element('Fleet Registry')).toBeVisible()
  } finally {
    await client.close()
  }
  expect(consoleErrors).toEqual([])
})
