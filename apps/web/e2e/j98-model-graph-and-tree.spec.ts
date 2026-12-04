import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { DiagramEditor } from './pages/editor.ts'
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
  await expect(editor.element('Database')).toHaveClass(/selected/)

  // Again: the same places.
  await editor.openModelGraph()
  await expect(graph.getByTestId('graph-canvas')).toHaveAttribute('aria-busy', 'false')
  expect(await places()).toEqual(first)
  // The button does what the double-click does.
  await editor.graphNode('Customer [Person]').click()
  await graph.getByRole('button', { name: 'Open on its diagram' }).click()
  await expect(editor.title).toHaveText('Overview')
  await expect(editor.element('Customer')).toHaveClass(/selected/)
  expect(consoleErrors).toEqual([])
})

test('J98 The model as a tree: boxes nested, deployment nodes with what runs in them, a filter, a line opens its diagram', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await drawShop(editor)
  // Locked, it is read-only all the same.
  await editor.lockButton.click()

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
  await expect(editor.element('Database')).toHaveClass(/selected/)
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
  await expect(viewer.element('API')).toHaveClass(/selected/)
  await viewer.openModelTree()
  await viewer.treeLine('Customer [Person]').click()
  await expect(viewer.title).toHaveText('Overview')
  expect(consoleErrors).toEqual([])
})

// The graph and the tree stand with the zoom beside the matrix, the tags and the decisions (J88,
// J12, J101): together they must not run under the toolbar of the canvas, which grows while a
// card is selected, nor under each other, on a desktop and on a tablet (a phone: J65).
test('J98 The buttons beside the zoom keep clear of the toolbar and of each other, with a card selected', async ({ page, editor }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Load an example' }).click()
  await editor.element('Web Shop').click()
  await expect(editor.element('Web Shop').getByRole('button', { name: 'Edit' })).toBeVisible()
  const toolbar = page.getByRole('toolbar', { name: 'Diagram tools' })
  await expect(toolbar.getByRole('button', { name: 'Delete' })).toBeEnabled()
  const names = ['Dependency matrix', 'Tags and perspectives', 'Model graph', 'Model tree', 'Decisions', 'Zoom out', 'Zoom in', 'Fit to screen', 'Keyboard shortcuts']
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  for (const name of names) {
    const others = Object.fromEntries(names.filter((other) => other !== name).map((other) => [`button "${other}"`, button(other)]))
    expect(await editor.outOfSight([button(name)], { toolbar, ...others }), name).toEqual([])
    expect(await editor.reachable(button(name)), name).toBe(true)
  }
  // Nor does the key in the other corner, which lists more now (J92).
  expect(await editor.outOfSight(await editor.key.getByRole('listitem').all(), { toolbar })).toEqual([])
})

test('J98 A selected card\'s main actions stand in a bar of their own, at full size however far out the diagram is', async ({ page, editor }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Load an example' }).click()
  await editor.element('Web Shop').click()
  const toolbar = page.getByRole('toolbar', { name: 'Selected card' })
  // Clear of the toolbar, the buttons beside the zoom, the title, and the cards the fit placed.
  await expect(toolbar).toBeVisible()
  const over = { tools: page.getByRole('toolbar', { name: 'Diagram tools' }), zoom: page.getByRole('button', { name: 'Zoom out' }), title: page.getByRole('heading', { level: 2 }) }
  expect(await editor.outOfSight([toolbar], over)).toEqual([])
  expect(await editor.outOfSight(await editor.cards.all(), { bar: toolbar })).toEqual([])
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
  const zoom = () => editor.canvas.evaluate((canvas) => Number(getComputedStyle(canvas.querySelector('.vue-flow')!).getPropertyValue('--zoom')))
  while ((await zoom()) < 0.75) await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(toolbar).toBeHidden()
  await editor.fitToScreen()
  // A person opens nothing (J3): no Open for it.
  await editor.element('Customer').click()
  await expect(toolbar.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await expect(toolbar.getByRole('button', { name: 'Open', exact: true })).toHaveCount(0)
})
