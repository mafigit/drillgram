import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J91 One deployment diagram per environment:
// docs/journeys.md#j91-one-deployment-diagram-per-environment
test('J91 The same containers are deployed in Development and in Live, each drawn with its own instances', async ({ editor, page, consoleErrors }) => {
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
  await editor.backTo('Overview: Development')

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

  const tab = (name: string) => editor.views.filter({ hasText: name })
  const live = async () => {
    await tab('Live').click()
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
  const development = async () => {
    await editor.backTo('Overview')
    await tab('Development').click()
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
  await live()
  await development()

  // Where used lists every node a container is deployed in.
  await editor.backTo('Overview')
  await editor.views.nth(0).click()
  await editor.drillDown('Ride Platform')
  await editor.whereUsed('Backend')
  const deployment = editor.usages('Backend').getByRole('list', { name: 'Deployment' }).getByRole('listitem')
  await expect(deployment).toHaveText(['Developer Laptop', 'Fargate'])
  await editor.usages('Backend').getByRole('button', { name: 'Close' }).click()

  // Delete takes the one instance off Fargate; Development keeps its own. Undo brings it back.
  await editor.backTo('Overview')
  await live()
  await editor.drillDown('Fargate')
  await editor.delete('Backend')
  await expect(editor.element('Backend')).toHaveCount(0)
  await editor.backTo('Amazon Web Services')
  await expect(editor.relationships).toHaveCount(0)
  await development()
  await editor.undo()
  await editor.backTo('Overview')
  await live()

  // Kept as it was.
  await page.reload()
  await editor.backTo('Overview')
  await live()
  await development()

  // Export the Live diagram: Mermaid's C4Deployment, the nodes nested, the instances in them.
  await editor.backTo('Overview')
  await tab('Live').click()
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
  await expect(deployment).toHaveText(['Developer Laptop', 'Fargate', 'Fargate'])
  expect(consoleErrors).toEqual([])
})
