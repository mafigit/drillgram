import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

// J91 One deployment diagram per environment:
// docs/journeys.md#j91-one-deployment-diagram-per-environment
// Each environment is drawn by hand once; what else is asked of them starts from a workspace's file.

/** The platform's containers and "Development", as a workspace's file holds them once drawn by hand; `live`: "Live" too. */
function platform({ live }: { live: boolean }) {
  const node = (id: string, name: string, technology: string, parent?: string) => ({ id, kind: 'deploymentNode', name, technology, ...(parent && { parent }) })
  const inside = (scope: string, cards: string[], deployed: string[]) => ({
    id: `inside-${scope}`,
    scope,
    positions: Object.fromEntries(cards.map((id, i) => [id, { x: 40 + i * 320, y: 40 }])),
    connections: [],
    ...(deployed.length > 0 && { deployed }),
  })
  const environment = (id: string, name: string, [left, right]: [string, string]) => ({ id, name, positions: { [left]: { x: 540, y: 280 }, [right]: { x: 860, y: 280 } }, connections: [] })
  const objects = [
    { id: 'RidePlatform', kind: 'softwareSystem', name: 'Ride Platform' },
    { id: 'FleetRegistry', kind: 'softwareSystem', name: 'Fleet Registry', external: true },
    { id: 'Backend', kind: 'container', name: 'Backend', parent: 'RidePlatform', technology: 'Java' },
    { id: 'Database', kind: 'container', name: 'Database', parent: 'RidePlatform', technology: 'MySQL' },
    node('DeveloperLaptop', 'Developer Laptop', 'macOS'),
    node('registrydev', 'registry-dev', 'Ubuntu'),
    node('Docker', 'Docker', 'Docker', 'DeveloperLaptop'),
    ...(live
      ? [node('AmazonWebServices', 'Amazon Web Services', 'AWS'), node('registrylive', 'registry-live', 'Ubuntu'), node('Fargate', 'Fargate', 'AWS Fargate', 'AmazonWebServices'), node('RDS', 'RDS', 'Amazon RDS', 'AmazonWebServices')]
      : []),
  ]
  const connections = [
    { id: 'c1', from: 'Backend', to: 'Database', label: 'Reads from and writes to', technology: 'SQL' },
    { id: 'c2', from: 'Backend', to: 'FleetRegistry', label: 'Makes API requests to', technology: 'XML/HTTPS' },
  ]
  const views = [
    { id: 'landscape', positions: { RidePlatform: { x: 540, y: 280 }, FleetRegistry: { x: 860, y: 280 } }, connections: [] },
    { ...inside('RidePlatform', ['Backend', 'Database', 'FleetRegistry'], []), connections: ['c1', 'c2'] },
    environment('view-1', 'Development', ['DeveloperLaptop', 'registrydev']),
    inside('DeveloperLaptop', ['Docker', 'Backend'], ['Backend']),
    inside('Docker', ['Database'], ['Database']),
    inside('registrydev', ['FleetRegistry'], ['FleetRegistry']),
    ...(live
      ? [
          environment('view-2', 'Live', ['AmazonWebServices', 'registrylive']),
          inside('AmazonWebServices', ['Fargate', 'RDS'], []),
          inside('Fargate', ['Backend'], ['Backend']),
          inside('RDS', ['Database'], ['Database']),
          inside('registrylive', ['FleetRegistry'], ['FleetRegistry']),
        ]
      : []),
  ]
  return { model: { objects, connections }, views }
}

/** Opens the app on that platform, on its Overview. */
async function openPlatform(editor: DiagramEditor, drawn: { live: boolean }): Promise<void> {
  await editor.open()
  const from = editor.page.url()
  await editor.importWorkspace('Ride Platform', [{ id: 'brought', type: 'change', at: '2026-12-28T09:00:00.000Z', event: { type: 'workspaceBrought', workspace: platform(drawn) } }])
  await editor.page.waitForURL((now) => now.href !== from && /\/w\/[\w-]+$/.test(now.pathname))
  await expect(editor.element('Ride Platform')).toBeVisible()
}

const tab = (editor: DiagramEditor, name: string) => editor.views.filter({ hasText: name })

/** From the Overview: "Live" and the inside of its "Amazon Web Services" draw the instances of Live alone. */
async function expectLive(editor: DiagramEditor): Promise<void> {
  await tab(editor, 'Live').click()
  await expect(editor.heading).toHaveText('Overview: Live')
  await expect(editor.relationships).toHaveAccessibleName('Amazon Web Services to registry-live: Makes API requests to [XML/HTTPS]')
  await editor.drillDown('Amazon Web Services')
  // Around the frame what Live's instances are connected to; nothing of Development.
  await expect(editor.element('registry-live')).toBeVisible()
  await expect(editor.element('registry-dev')).toHaveCount(0)
  await expect(editor.element('Developer Laptop')).toHaveCount(0)
  await expect(editor.relationship('Reads from and writes to')).toHaveAccessibleName('Fargate to RDS: Reads from and writes to [SQL]')
  await expect(editor.relationship('Makes API requests to')).toHaveAccessibleName('Fargate to registry-live: Makes API requests to [XML/HTTPS]')
}

/** From anywhere below the Overview: "Development" and the inside of its "Developer Laptop" draw the instances of Development alone. */
async function expectDevelopment(editor: DiagramEditor): Promise<void> {
  await editor.backTo('Overview')
  await tab(editor, 'Development').click()
  await expect(editor.heading).toHaveText('Overview: Development')
  await expect(editor.relationships).toHaveAccessibleName('Developer Laptop to registry-dev: Makes API requests to [XML/HTTPS]')
  await editor.drillDown('Developer Laptop')
  await expect(editor.element('Backend')).toBeVisible()
  expect(await editor.insideBoundary('Backend')).toBe(true)
  await expect(editor.relationship('Reads from and writes to')).toHaveAccessibleName('Backend to Docker: Reads from and writes to [SQL]')
  await expect(editor.relationship('Makes API requests to')).toHaveAccessibleName('Backend to registry-dev: Makes API requests to [XML/HTTPS]')
  await expect(editor.element('registry-live')).toHaveCount(0)
  await expect(editor.element('Fargate')).toHaveCount(0)
}

/** "Where used" of the selected card lists these nodes it is deployed in. */
async function expectDeployedIn(editor: DiagramEditor, name: string, nodes: string[]): Promise<void> {
  await expect(editor.usages(name).getByRole('list', { name: 'Deployment' }).getByRole('listitem')).toHaveText(nodes)
}

test('J91 The containers of a system are deployed in the nodes of an environment, drawn by hand and kept', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Ride Platform')
  await editor.addElement('Software System', 'Fleet Registry', { external: true })
  await editor.drillDown('Ride Platform')
  await editor.addElement('Container', 'Backend', { technology: 'Java' })
  await editor.addElement('Container', 'Database', { technology: 'MySQL' })
  await editor.connect('Backend', 'Database', 'Reads from and writes to', 'SQL')
  await editor.addExisting('Fleet Registry')
  await editor.connect('Backend', 'Fleet Registry', 'Makes API requests to', 'XML/HTTPS')
  await editor.backTo('Overview')

  // Development: the laptop runs the backend, Docker on it the database; registry-dev.
  await editor.addView('Development', { empty: true })
  await editor.addElement('Deployment Node', 'Developer Laptop', { technology: 'macOS' })
  await editor.addElement('Deployment Node', 'registry-dev', { technology: 'Ubuntu' })
  await editor.drillDown('Developer Laptop')
  await editor.addElement('Deployment Node', 'Docker', { technology: 'Docker' })
  await editor.addExisting('Backend')
  await editor.drillDown('Docker')
  await editor.addExisting('Database')
  await editor.backTo('Overview: Development')
  await editor.drillDown('registry-dev')
  await editor.addExisting('Fleet Registry')
  await expectDevelopment(editor)

  // Kept as it was.
  await page.reload()
  await expectDevelopment(editor)
  expect(consoleErrors).toEqual([])
})

test('J91 The same containers are deployed in Development and in Live, each drawn with its own instances', async ({ editor, page, consoleErrors }) => {
  await openPlatform(editor, { live: false })

  // Live: the same containers, on AWS; registry-live.
  await editor.addView('Live', { empty: true })
  await editor.addElement('Deployment Node', 'Amazon Web Services', { technology: 'AWS' })
  await editor.addElement('Deployment Node', 'registry-live', { technology: 'Ubuntu' })
  await editor.drillDown('Amazon Web Services')
  await editor.addElement('Deployment Node', 'Fargate', { technology: 'AWS Fargate' })
  await editor.addElement('Deployment Node', 'RDS', { technology: 'Amazon RDS' })
  await editor.drillDown('Fargate')
  await editor.addExisting('Backend')
  await expect(editor.element('Backend')).toBeVisible()
  expect(await editor.insideBoundary('Backend')).toBe(true)
  await editor.backTo('Amazon Web Services')
  await editor.drillDown('RDS')
  await editor.addExisting('Database')
  await editor.backTo('Overview: Live')
  await editor.drillDown('registry-live')
  await editor.addExisting('Fleet Registry')
  await editor.backTo('Overview: Live')
  await expectLive(editor)
  await expectDevelopment(editor)

  // Where used lists every node a container is deployed in.
  await editor.backTo('Overview')
  await editor.views.nth(0).click()
  await editor.drillDown('Ride Platform')
  await editor.whereUsed('Backend')
  await expectDeployedIn(editor, 'Backend', ['Developer Laptop', 'Fargate'])
  await editor.usages('Backend').getByRole('button', { name: 'Close' }).click()

  // Kept as it was.
  await page.reload()
  await editor.backTo('Overview')
  await expectLive(editor)
  expect(consoleErrors).toEqual([])
})

test('J91 Delete takes the one instance off its node, the other environment keeps its own; undone and kept', async ({ editor, page, consoleErrors }) => {
  await openPlatform(editor, { live: true })
  await expectLive(editor)
  await editor.drillDown('Fargate')
  await editor.delete('Backend')
  await expect(editor.element('Backend')).toHaveCount(0)
  await editor.backTo('Amazon Web Services')
  await expect(editor.relationships).toHaveCount(0)
  await expectDevelopment(editor)

  // Undo brings it back.
  await editor.undo()
  await editor.backTo('Overview')
  await expectLive(editor)

  // Kept as it was.
  await page.reload()
  await editor.backTo('Overview')
  await expectLive(editor)
  await expectDevelopment(editor)
  expect(consoleErrors).toEqual([])
})

test('J91 An environment is exported as a deployment diagram, and its Mermaid read back deploys the same containers once more', async ({ editor, consoleErrors }) => {
  await openPlatform(editor, { live: true })

  // Export the Live diagram: Mermaid's C4Deployment, the nodes nested, the instances in them.
  await tab(editor, 'Live').click()
  const mermaid = await readFile(await (await editor.exportAs('Mermaid')).path(), 'utf8')
  expect(mermaid).toMatch(/^C4Deployment\n/)
  // Titled with its name: the workspace is drawn in no notation (J93).
  expect(mermaid).toContain('title Overview: Live')
  expect(mermaid).toContain('  Deployment_Node(AmazonWebServices, "Amazon Web Services", "AWS") {\n    Deployment_Node(Fargate, "Fargate", "AWS Fargate") {\n      Container(Backend, "Backend", "Java")\n    }')
  expect(mermaid).toContain('    System_Ext(FleetRegistry, "Fleet Registry")')
  expect(mermaid).toContain('  Rel(Backend, Database, "Reads from and writes to", "SQL")')
  expect(mermaid).not.toContain('registry-dev')
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toContain('"AmazonWebServices": "Amazon Web Services\\n[Deployment Node: AWS]"')

  // Read back: new nodes, with the same Backend deployed in them once more.
  await editor.addView('Read back', { empty: true })
  await editor.importMermaid(mermaid)
  await expect(editor.element('Amazon Web Services')).toBeVisible()
  await expect(editor.relationships).toHaveAccessibleName('Amazon Web Services to registry-live: Makes API requests to [XML/HTTPS]')
  await editor.drillDown('Amazon Web Services')
  await expect(editor.relationship('Reads from and writes to')).toHaveAccessibleName('Fargate to RDS: Reads from and writes to [SQL]')
  await editor.drillDown('Fargate')
  await expect(editor.element('Backend')).toBeVisible()
  expect(await editor.insideBoundary('Backend')).toBe(true)
  await editor.whereUsed('Backend')
  await expectDeployedIn(editor, 'Backend', ['Developer Laptop', 'Fargate', 'Fargate'])
  expect(consoleErrors).toEqual([])
})

/** What Drillgram's XMI keeps on an element of its own. */
const kept = (attributes: string) => `<xmi:Extension extender="Drillgram" extenderID="https://github.com/mafigit/drillgram"><drillgram ${attributes}/></xmi:Extension>`

/** A deployment diagram with a boundary, as Drillgram's XMI writes one (its profile left out): "Cloud" around "Fargate", which runs "Backend", and "Gateway" outside it that forwards to it. */
const CLOUD = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101" xmlns:C4="https://github.com/mafigit/drillgram/xmi/C4">
  <uml:Model xmi:id="drillgram-model">
    ${kept('version="1" level="deployment" elements="Fargate Backend Gateway" relationships="Gateway.to.Cloud"')}
    <packagedElement xmi:type="uml:Class" xmi:id="Fargate" name="Fargate">${kept('uml="none"')}</packagedElement>
    <packagedElement xmi:type="uml:Class" xmi:id="Backend" name="Backend">${kept('uml="none" inside="Fargate"')}</packagedElement>
    <packagedElement xmi:type="uml:Class" xmi:id="Gateway" name="Gateway">${kept('uml="none"')}</packagedElement>
    <packagedElement xmi:type="uml:Class" xmi:id="Cloud" name="Cloud">${kept('role="boundary" members="Fargate" uml="none"')}</packagedElement>
    <packagedElement xmi:type="uml:Usage" xmi:id="Gateway.to.Cloud" name="Forwards to" client="Gateway" supplier="Cloud">${kept('uml="none"')}</packagedElement>
  </uml:Model>
  <C4:DeploymentNode xmi:id="Fargate.C4" base_Element="Fargate" technology="AWS Fargate"/>
  <C4:Container xmi:id="Backend.C4" base_Element="Backend" technology="Java"/>
  <C4:DeploymentNode xmi:id="Gateway.C4" base_Element="Gateway"/>
  <C4:SoftwareSystem xmi:id="Cloud.C4" base_Element="Cloud"/>
</xmi:XMI>`

test('J91 The boundary of a deployment diagram comes in as a box with its nodes inside, and the line to it', async ({ editor, page, consoleErrors }) => {
  await openPlatform(editor, { live: false })
  await editor.addView('From a file', { empty: true })
  await (await editor.importXmi(CLOUD)).getByRole('button', { name: 'Close' }).click()
  const expectCloud = async () => {
    await expect(editor.element('Cloud')).toBeVisible()
    await expect(editor.element('Gateway')).toBeVisible()
    await expect(editor.element('Fargate')).toHaveCount(0)
    await expect(editor.relationships).toHaveAccessibleName('Gateway to Cloud: Forwards to')
  }
  await expectCloud()

  // Kept, no end of a line missing: the page opens with it.
  await page.reload()
  await expectCloud()
  await editor.drillDown('Cloud')
  await expect(editor.element('Fargate')).toBeVisible()
  await editor.drillDown('Fargate')
  await expect(editor.element('Backend')).toBeVisible()
  await editor.whereUsed('Backend')
  await expectDeployedIn(editor, 'Backend', ['Developer Laptop', 'Fargate'])
  expect(consoleErrors).toEqual([])
})

test('J91 A deployment diagram imported onto a flow brings its boxes there, as any other diagram', async ({ editor, consoleErrors }) => {
  await openPlatform(editor, { live: false })
  await editor.newFlow('Rollout')
  await editor.importMermaid('C4Deployment\n  Deployment_Node(cluster, "Cluster") {\n    Container(api, "Backend", "Java")\n  }\n  Deployment_Node(edge, "Edge") {\n  }')
  await expect(editor.element('Cluster')).toBeVisible()
  await expect(editor.element('Edge')).toBeVisible()
  await editor.drillDown('Cluster')
  await expect(editor.element('Backend')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
