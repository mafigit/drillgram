import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { DiagramEditor, MODEL_VIEWS } from './pages/editor.ts'
import { viewerURL } from './support/viewer.ts'

// J98 See the model as a graph and as a tree: docs/journeys.md#j98-see-the-model-as-a-graph-and-as-a-tree

/** The model of the journey: a shop with three containers, a customer, a payment provider, a server. */
async function drawShop(editor: DiagramEditor) {
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payments', { external: true })
  await editor.connect('Customer', 'Online Shop', 'Places orders in')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App', { technology: 'Vue' })
  await editor.addElement('Container', 'API', { technology: 'Go', description: 'Takes the orders' })
  await editor.addElement('Container', 'Database', { technology: 'PostgreSQL' })
  await editor.connect('Web App', 'API', 'Calls', 'JSON/HTTPS')
  await editor.connect('API', 'Database', 'Reads from', 'SQL')
  await editor.addExisting('Payments')
  await editor.connect('API', 'Payments', 'Charges through')
  await editor.backTo('Overview')
  // A deployment node with API deployed in it.
  await editor.addView('Deployment', { empty: true })
  await editor.addElement('Deployment Node', 'Server', { technology: 'Ubuntu' })
  await editor.drillDown('Server')
  await editor.addExisting('API')
  await editor.backTo('Overview')
}

test('J98 The whole model as a force-directed graph: neighbours in focus, a box opened on its diagram, exported', async ({ page, editor, hasTouch, consoleErrors }) => {
  await editor.open()
  await drawShop(editor)

  const graph = await editor.openModelGraph()
  // Laid out off the main thread: busy, then done.
  await expect(graph.getByTestId('graph-canvas')).toHaveAttribute('aria-busy', 'false')
  await expect(editor.graphNodes).toHaveCount(7)
  await expect(editor.graphNode('API [Container: Go]')).toBeVisible()
  await expect(editor.graphNode('Payments [External system]')).toBeVisible()
  await expect(editor.graphNode('Server [Deployment node: Ubuntu]')).toBeVisible()
  // Every connection an edge, with its label on hover; parts linked to their parent, thin and apart.
  const edges = graph.getByTestId('graph-edge')
  await expect(edges).toHaveCount(4)
  await expect(graph.getByLabel('API to Database: Reads from [SQL]')).toHaveCount(1)
  await expect(graph.getByTestId('graph-edge').filter({ has: page.locator('title', { hasText: 'Reads from [SQL]' }) })).toHaveCount(1)
  await expect(graph.getByTestId('graph-part')).toHaveCount(3)
  await expect(graph.getByTestId('graph-deployed')).toHaveCount(1)
  const key = graph.getByRole('list', { name: 'Graph key' })
  await expect(key).toContainText('Connection')
  await expect(key).toContainText('Part of')
  await expect(key).toContainText('Deployed in')
  await expect(key).toContainText('Container')

  // The same model is laid out the same way every time.
  const places = async () => Promise.all((await editor.graphNodes.all()).map((node) => node.getAttribute('transform')))
  const first = await places()

  // A press on a node: it and its neighbours in focus, the rest faded.
  await editor.graphNode('API [Container: Go]').click()
  await expect(editor.graphNode('API [Container: Go]')).toHaveAttribute('data-focus', 'picked')
  for (const name of ['Web App [Container: Vue]', 'Database [Container: PostgreSQL]', 'Payments [External system]', 'Online Shop [Software system]', 'Server [Deployment node: Ubuntu]']) {
    await expect(editor.graphNode(name)).toHaveAttribute('data-focus', 'neighbour')
  }
  await expect(editor.graphNode('Customer [Person]')).toHaveAttribute('data-focus', 'faded')
  // Pan and zoom: the wheel zooms, a drag on the empty graph pans (a tablet has no wheel).
  const viewport = graph.getByTestId('graph-viewport')
  const before = await viewport.getAttribute('transform')
  if (!hasTouch) {
    await graph.getByTestId('graph-canvas').hover({ position: { x: 20, y: 20 } })
    await page.mouse.wheel(0, -300)
    await expect(viewport).not.toHaveAttribute('transform', before!)
  }
  const zoomed = await viewport.getAttribute('transform')
  await editor.dragGraph({ x: -60, y: -40 })
  await expect(viewport).not.toHaveAttribute('transform', zoomed!)
  await expect(editor.graphNode('API [Container: Go]')).toHaveAttribute('data-focus', 'picked')
  // "Fit" shows the whole graph again.
  await graph.getByRole('button', { name: 'Fit the graph' }).click()
  await expect(viewport).toHaveAttribute('transform', before!)

  // Exported: a picture and the model as a graph of nodes and edges.
  const svg = await readFile(await (await editor.exportGraph('SVG')).path(), 'utf8')
  expect(svg).toContain('<svg')
  expect(svg).toContain('Database')
  expect(svg).toContain('Part of')
  expect((await editor.exportGraph('PNG')).suggestedFilename()).toBe('my-workspace-graph.png')
  const json = JSON.parse(await readFile(await (await editor.exportGraph('JSON')).path(), 'utf8')) as {
    nodes: { id: string; name: string; kind: string }[]
    edges: { from: string; to: string; type: string; label?: string }[]
  }
  expect(json.nodes.map((node) => node.name).sort()).toEqual(['API', 'Customer', 'Database', 'Online Shop', 'Payments', 'Server', 'Web App'])
  expect(json.edges.filter((edge) => edge.type === 'connection')).toHaveLength(4)
  expect(json.edges.filter((edge) => edge.type === 'partOf')).toHaveLength(3)
  expect(json.edges.filter((edge) => edge.type === 'deployedIn')).toHaveLength(1)

  // A double-click opens the box's diagram with the box selected.
  await editor.graphNode('Database [Container: PostgreSQL]').dblclick()
  await expect(graph).toHaveCount(0)
  await expect(editor.title).toHaveText('Online Shop')
  await editor.expectSelected(editor.element('Database'))

  // Again: the same places.
  await editor.openModelGraph()
  await expect(graph.getByTestId('graph-canvas')).toHaveAttribute('aria-busy', 'false')
  expect(await places()).toEqual(first)
  // The button does what the double-click does.
  await editor.graphNode('Customer [Person]').click()
  await graph.getByRole('button', { name: 'Open on its diagram' }).click()
  await expect(editor.title).toHaveText('Overview')
  await editor.expectSelected(editor.element('Customer'))
  expect(consoleErrors).toEqual([])
})

// Like the graph view of a note app: the boxes spread out, each linked group drawn together with
// room around it, and never one box on another, also on a model as large as the example.
test('J98 The graph of a large model is spread out: no box lies on another', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  const graph = await editor.openModelGraph()
  await expect(graph.getByTestId('graph-canvas')).toHaveAttribute('aria-busy', 'false')
  await expect(editor.graphNodes).toHaveCount(37)
  const boxes = await Promise.all((await editor.graphNodes.all()).map(async (node) => ({ name: await node.getAttribute('aria-label'), ...(await node.boundingBox())! })))
  const onEachOther = boxes.flatMap((p, i) =>
    boxes.slice(i + 1).flatMap((q) => (p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height ? [`${p.name} on ${q.name}`] : [])),
  )
  expect(onEachOther).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('J98 The model as a tree: boxes nested, deployment nodes with what runs in them, a filter, a line opens its diagram', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await drawShop(editor)
  // Locked, it is read-only all the same.
  await editor.toggleLock()

  const tree = await editor.openModelTree()
  const shop = editor.treeLine('Online Shop [Software system]')
  await expect(shop).toBeVisible()
  await expect(editor.treeItem('Online Shop [Software system]').getByRole('group').getByRole('button')).toHaveText([/Web App\s*\[Container: Vue\]/, /API\s*\[Container: Go\]/, /Database\s*\[Container: PostgreSQL\]/])
  await expect(editor.treeLine('API [Container: Go]')).toHaveAttribute('title', 'Takes the orders')
  await expect(editor.treeItem('Server [Deployment node: Ubuntu]').getByRole('group').getByRole('button')).toHaveText([/API\s*\[Container: Go\]\s*deployed/])
  await expect(editor.treeLine('Customer [Person]')).toBeVisible()

  // The filter keeps what matches, and the boxes it is in.
  await tree.getByRole('searchbox', { name: 'Filter' }).fill('postgres')
  await expect(tree.getByRole('tree').getByRole('button')).toHaveText([/Online Shop/, /Database/])
  await tree.getByRole('searchbox', { name: 'Filter' }).fill('')
  await expect(editor.treeLine('Customer [Person]')).toBeVisible()

  // A line opens its diagram with the box selected.
  await editor.treeLine('Database [Container: PostgreSQL]').click()
  await expect(tree).toHaveCount(0)
  await expect(editor.title).toHaveText('Online Shop')
  await editor.expectSelected(editor.element('Database'))
  // A graph opens when locked too.
  await editor.openModelGraph()
  await expect(editor.graphNodes).toHaveCount(7)
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})

test('J98 The graph and the tree in the viewer, read-only', async ({ page, editor, consoleErrors }, testInfo) => {
  await editor.open()
  await drawShop(editor)
  await editor.views.nth(0).click()
  const download = await editor.exportAs('Viewer')
  const file = testInfo.outputPath('shop.json')
  await download.saveAs(file)
  const text = await readFile(file, 'utf8')
  await page.route(`${viewerURL}/diagrams/shop.json`, (route) => route.fulfill({ contentType: 'application/json', body: text }))
  const viewer = new DiagramEditor(page)
  await page.goto(`${viewerURL}/viewer.html?src=diagrams/shop.json`)
  await expect(viewer.element('Customer')).toBeVisible()

  await viewer.openModelGraph()
  await expect(viewer.graphNodes).toHaveCount(7)
  await viewer.graphNode('API [Container: Go]').dblclick()
  await expect(viewer.title).toHaveText('Online Shop')
  await viewer.expectSelected(viewer.element('API'))
  await viewer.openModelTree()
  await viewer.treeLine('Customer [Person]').click()
  await expect(viewer.title).toHaveText('Overview')
  expect(consoleErrors).toEqual([])
})

// The other views of the model are one menu beside the zoom, each entry named in words: a row of
// icons named only in their tooltips said nothing to a finger, which never sees a tooltip.
test('J98 "Model views" is one labelled menu: each entry with its icon and its name, an open panel checked', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop', { description: 'Sells books' })
  const button = editor.modelViewsButton
  await expect(button).toBeVisible()
  // Its name in words where there is room (a tablet and up), an icon named "Model views" on a phone.
  const wide = page.viewportSize()!.width >= 640
  if (wide) await expect(button.getByText('Model views', { exact: true })).toBeVisible()
  else expect((await button.boundingBox())!.width).toBeLessThanOrEqual(40)
  // No longer a row of icons of their own by the zoom ("Decisions" stands in the top bar too, J101).
  for (const name of MODEL_VIEWS) await expect(editor.canvas.getByRole('button', { name, exact: true })).toHaveCount(0)

  await button.click()
  await expect(editor.modelViewsMenu).toBeVisible()
  for (const name of MODEL_VIEWS) {
    const entry = editor.modelViewEntry(name)
    await expect(entry, name).toBeVisible()
    await expect(entry, name).toHaveText(name)
    await expect(entry.locator('svg'), name).toBeVisible()
  }
  // No UML in use here: no "New sequence diagram" (J117).
  await expect(editor.modelViewEntry('New sequence diagram')).toHaveCount(0)
  // A panel that is closed is not checked; Escape closes the menu.
  await expect(editor.modelViewEntry('Decisions')).toHaveAttribute('aria-checked', 'false')
  await expect(editor.modelViewEntry('Tags and perspectives')).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')
  await expect(editor.modelViewsMenu).toBeHidden()

  // An entry does what its button did: a panel opens, and the entry says it is open.
  await editor.modelView('Decisions')
  await expect(editor.decisionsPanel).toBeVisible()
  await button.click()
  await expect(editor.modelViewEntry('Decisions')).toHaveAttribute('aria-checked', 'true')
  await editor.modelView('Decisions')
  await expect(editor.decisionsPanel).toBeHidden()
  await editor.modelView('Tags and perspectives')
  await expect(editor.tagsPanel).toBeVisible()
  await button.click()
  await expect(editor.modelViewEntry('Tags and perspectives')).toHaveAttribute('aria-checked', 'true')
  await editor.modelView('Tags and perspectives')
  await expect(editor.tagsPanel).toBeHidden()
  await editor.openMatrix()
  await expect(editor.matrix).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor.matrix).toBeHidden()

  // Locked, they are all there: they only look. ("New sequence diagram", where UML is in use, is not: J117.)
  await editor.toggleLock()
  await button.click()
  for (const name of MODEL_VIEWS) await expect(editor.modelViewEntry(name), name).toBeVisible()
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})

// "Model views" stands with the zoom (and, where the header has no room, the count of hints, J87):
// they must not run under the toolbar of the canvas, which grows while a card is selected, nor
// under each other, on a desktop and on a tablet (a phone: J65). Nor must the menu's entries.
test('J98 The buttons beside the zoom keep clear of the toolbar and of each other, with a card selected', async ({ page, editor, hasTouch }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await editor.element('Web Shop').click()
  // Selected: its Edit on its own chip, or far out in the bar over it (J169).
  await expect(editor.element('Web Shop').getByRole('button', { name: 'Edit' }).or(editor.selectedCardButton('Edit'))).toBeVisible()
  const toolbar = page.getByRole('toolbar', { name: 'Diagram tools' })
  await expect(toolbar.getByRole('button', { name: 'Delete' })).toBeEnabled()
  // A touch screen lists no keys without a keyboard (J35).
  const names = ['Model views', 'Zoom out', 'Zoom in', 'Fit to screen', ...(hasTouch ? [] : ['Keyboard shortcuts'])]
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  for (const name of names) {
    const others = Object.fromEntries(names.filter((other) => other !== name).map((other) => [`button "${other}"`, button(other)]))
    expect(await editor.outOfSight([button(name)], { toolbar, ...others }), name).toEqual([])
    expect(await editor.reachable(button(name)), name).toBe(true)
  }
  // Nor does the key in the other corner, which lists more now (J92).
  expect(await editor.outOfSight(await editor.key.getByRole('listitem').all(), { toolbar })).toEqual([])
  await editor.modelViewsButton.click()
  for (const name of MODEL_VIEWS) {
    const entry = editor.modelViewEntry(name)
    expect(await editor.onScreen(entry), name).toBe(true)
    expect(await editor.reachable(entry), name).toBe(true)
    expect(await editor.outOfSight([entry], { toolbar }), name).toEqual([])
  }
})

test('J98 A selected card\'s main actions stand in a bar of their own, at full size however far out the diagram is', async ({ page, editor }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await editor.element('Web Shop').click()
  const toolbar = page.getByRole('toolbar', { name: 'Selected card' })
  // Clear of the toolbar, the buttons beside the zoom, the title, and the cards the fit placed.
  await expect(toolbar).toBeVisible()
  const over = {
    tools: page.getByRole('toolbar', { name: 'Diagram tools' }),
    zoom: page.getByRole('button', { name: 'Zoom out' }),
    title: page.getByRole('heading', { level: 2 }),
    key: editor.key.locator('xpath=..'),
  }
  expect(await editor.outOfSight([toolbar], over)).toEqual([])
  // On an upright tablet the fit shows the part that reads (#78): the bar is over none of it.
  expect(await editor.fitFaults({ bar: toolbar })).toEqual([])
  // The card itself says only its name and kind far out: the bar says what it is and does.
  const about = toolbar.getByText('Lets customers browse and buy books.')
  await expect(about).toBeVisible()
  await expect(about).toContainText('Software system')
  // Beside the card, at most 24 px off, the line says what the card is; further off (a tablet,
  // where the cards around Web Shop leave the bar no room that near) it names the card first (#73).
  const says = 'Software system · Lets customers browse and buy books.'
  await expect
    .poll(async () => {
      const bar = await editor.selectedCardBar('Web Shop')
      if (!bar) return 'not placed'
      const title = await about.getAttribute('title')
      return title === (bar.gap > 24 ? `Web Shop · ${says}` : says) ? 'says it as it stands' : `${bar.gap} px off, it says "${title}"`
    })
    .toBe('says it as it stands')
  for (const name of ['Open', 'Edit', 'Icons', 'Connect to…']) {
    const button = toolbar.getByRole('button', { name, exact: true })
    await expect(button, name).toBeVisible()
    expect((await button.boundingBox())!.height, name).toBeGreaterThanOrEqual(24)
  }
  await toolbar.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('form', { name: 'Edit software system' })).toBeVisible()
  await page.keyboard.press('Escape')
  await toolbar.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(editor.title).toHaveText('Web Shop')
  // Near, the card's own buttons are big enough: no bar.
  await editor.backTo('Overview')
  await editor.element('Web Shop').click()
  await expect(toolbar).toBeVisible()
  const zoom = () => editor.zoom()
  while ((await zoom()) < 0.95) await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(toolbar).toBeHidden()
  await editor.fitToScreen()
  // A person opens nothing (J3): no Open for it.
  await editor.element('Customer').click()
  await expect(toolbar.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await expect(toolbar.getByRole('button', { name: 'Open', exact: true })).toHaveCount(0)
})

test.describe('the bar of a selected card, frame by frame', () => {
  // The browser's own frames: what the page asks for while all rests is counted of those (support/ownFrames.ts).
  test.use({ ownFrames: true })

  test('J98 The bar of a selected card asks for no frame while nothing moves, and goes with its card once something does', async ({ page, editor, hasTouch, consoleErrors }) => {
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.element('Web Shop')).toBeVisible()
    const asked = await editor.framesAsked()
    const rests = (after: string) => expect.poll(asked, `Frames asked for once all rests after ${after}`).toBe(0)
    await rests('the diagram was opened')
    await editor.element('Web Shop').click()
    const bar = page.getByRole('toolbar', { name: 'Selected card' })
    await expect(bar).toBeVisible()
    await rests('a card was selected')

    /** How far the bar's middle is from its card's. */
    const off = async () => {
      const [a, b] = [(await bar.boundingBox())!, (await editor.element('Web Shop').boundingBox())!]
      return { x: Math.round(a.x + a.width / 2 - b.x - b.width / 2), y: Math.round(a.y + a.height / 2 - b.y - b.height / 2) }
    }
    const near = (one: { x: number; y: number }, other: { x: number; y: number }) => Math.hypot(one.x - other.x, one.y - other.y) <= 2
    const beside = (after: string) => expect.poll(async () => (await editor.selectedCardBar('Web Shop'))?.gap ?? 999, `How far the bar is from its card after ${after}`).toBeLessThanOrEqual(hasTouch ? 200 : 24)

    // The view, then the card, in a hand: the bar is as far from the card half way as before.
    let before = await off()
    await editor.pan({ x: 60, y: 24 }, () => expect.poll(async () => near(await off(), before), 'The bar goes with the view').toBe(true))
    await beside('the view moved')
    await rests('the view moved')
    if (!hasTouch) {
      before = await off()
      const card = (await editor.element('Web Shop').boundingBox())!
      const [x, y] = [card.x + card.width / 2, card.y + card.height / 2]
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 30, y + 90, { steps: 5 })
      await expect.poll(async () => near(await off(), before), 'The bar goes with the card').toBe(true)
      expect((await editor.element('Web Shop').boundingBox())!.y, 'The card moved').toBeGreaterThan(card.y + 40)
      await page.mouse.up()
      // There the cards around leave it no place right beside its own: over none of them, as wherever it comes to rest.
      await rests('the card was moved')
      expect((await editor.outOfSight(await editor.cards.all(), { bar })).filter((fault) => fault.endsWith('under the bar'))).toEqual([])
      await editor.undo()
      await expect.poll(async () => Math.abs((await editor.element('Web Shop').boundingBox())!.y - card.y)).toBeLessThan(3)
      await beside('the card went back')
      await rests('the card went back')
    }

    // The window, and what opens over the canvas.
    const size = page.viewportSize()!
    await page.setViewportSize({ width: size.width - 160, height: size.height - 60 })
    await editor.fitToScreen()
    await rests('the window is another size')
    expect(await editor.outOfSight([bar], { tools: page.getByRole('toolbar', { name: 'Diagram tools' }) })).toEqual([])
    await editor.openDecisions()
    await expect.poll(() => editor.outOfSight([bar], { decisions: editor.decisionsPanel })).toEqual([])
    await rests('a panel opened')
    expect(consoleErrors).toEqual([])
  })
})

test('J98 The bar of a selected card keeps clear of the key and the other panels, on a low screen too', async ({ page, editor, hasTouch }) => {
  if (!hasTouch) await page.setViewportSize({ width: 1280, height: 600 })
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  const toolbar = page.getByRole('toolbar', { name: 'Selected card' })
  const over = {
    tools: page.getByRole('toolbar', { name: 'Diagram tools' }),
    zoom: page.getByRole('button', { name: 'Zoom out' }),
    title: page.getByRole('heading', { level: 2 }),
    key: editor.key.locator('xpath=..'),
  }
  // The cards of the lowest rows, beside the key and over the toolbar.
  for (const name of ['Sign-in Provider', 'Customer Accounts', 'Inventory', 'E-mail Provider', 'SMS Gateway', 'Card Processor']) {
    // On so low a screen, or an upright tablet, the fit shows the part that reads (#78): the rest
    // is dragged into sight, as far as it takes.
    await editor.dragIntoSight(name)
    await editor.element(name).click()
    await expect(toolbar, name).toBeVisible()
    await expect.poll(() => editor.outOfSight([toolbar], over), name).toEqual([])
    expect(await editor.outOfSight([editor.element(name)], { bar: toolbar }), name).toEqual([])
  }
})

test('J98 The bar of a selected card keeps clear of a panel open beside the canvas, the decisions', async ({ page, editor, hasTouch }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  await editor.openDecisions()
  const toolbar = page.getByRole('toolbar', { name: 'Selected card' })
  // Every card the panel leaves free: its bar lies over none of the panel, whose words it hid (#62).
  let tried = 0
  for (const card of await editor.cards.all()) {
    const name = (await card.getAttribute('aria-label')) ?? '?'
    // Not one the fit leaves off the canvas, where it shows the part that reads (#78).
    if (!(await editor.apart(card, editor.decisionsPanel)) || !(await editor.onScreen(card))) continue
    // Where nothing lies over the card: the labels of the card selected before are shown, larger
    // far out (J9), and may lie over a part of it.
    const position = await editor.pressPointOf(card)
    await (hasTouch ? card.tap({ position }) : card.click({ position }))
    await expect(toolbar, name).toBeVisible()
    await expect(editor.decisionsPanel).toBeVisible()
    await expect.poll(() => editor.outOfSight([toolbar], { decisions: editor.decisionsPanel }), name).toEqual([])
    tried++
  }
  expect(tried).toBeGreaterThan(3)
})
