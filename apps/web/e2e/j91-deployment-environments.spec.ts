import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J91 One deployment diagram per environment:
// docs/journeys.md#j91-one-deployment-diagram-per-environment
test('J91 The same containers are deployed in Development and in Live, each drawn with its own instances', async ({ editor, page, consoleErrors, browserName }) => {
  test.slow(browserName === 'webkit', 'Two environments built by hand, each opened and checked: more than 30 seconds in WebKit on a CI runner.')
  await editor.open()
  await editor.addElement('Software System', 'Internet Banking System')
  await editor.addElement('Software System', 'Core Banking System', { external: true })
  await editor.drillDown('Internet Banking System')
  await editor.addElement('Container', 'Backend', { technology: 'Java' })
  await editor.addElement('Container', 'Database', { technology: 'MySQL' })
  await editor.connect('Backend', 'Database', 'Reads from and writes to', 'SQL')
  await editor.addExisting('Core Banking System')
  await editor.connect('Backend', 'Core Banking System', 'Makes API requests to', 'XML/HTTPS')
  await editor.backTo('Overview')

  // Development: the laptop runs the backend, Docker on it the database; corebanking-dev.
  await editor.addView('Development', { empty: true })
  await editor.addElement('Deployment Node', 'Developer Laptop', { technology: 'macOS' })
  await editor.addElement('Deployment Node', 'corebanking-dev', { technology: 'Ubuntu' })
  await editor.drillDown('Developer Laptop')
  await editor.addElement('Deployment Node', 'Docker', { technology: 'Docker' })
  await editor.addExisting('Backend')
  await editor.drillDown('Docker')
  await editor.addExisting('Database')
  await editor.backTo('Overview: Development')
  await editor.drillDown('corebanking-dev')
  await editor.addExisting('Core Banking System')
  await editor.backTo('Overview: Development')

  // Live: the same containers, on AWS; corebanking-live.
  await editor.addView('Live', { empty: true })
  await editor.addElement('Deployment Node', 'Amazon Web Services', { technology: 'AWS' })
  await editor.addElement('Deployment Node', 'corebanking-live', { technology: 'Ubuntu' })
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
  await editor.drillDown('corebanking-live')
  await editor.addExisting('Core Banking System')
  await editor.backTo('Overview: Live')

  const tab = (name: string) => editor.views.filter({ hasText: name })
  const live = async () => {
    await tab('Live').click()
    await expect(editor.heading).toHaveText('Deployment View: Overview - Live')
    await expect(editor.relationships).toHaveAccessibleName('Amazon Web Services to corebanking-live: Makes API requests to [XML/HTTPS]')
    await editor.drillDown('Amazon Web Services')
    // Around the frame what Live's instances are connected to; nothing of Development.
    await expect(editor.element('corebanking-live')).toBeVisible()
    await expect(editor.element('corebanking-dev')).toHaveCount(0)
    await expect(editor.element('Developer Laptop')).toHaveCount(0)
    await expect(editor.relationship('Reads from and writes to')).toHaveAccessibleName('Fargate to RDS: Reads from and writes to [SQL]')
    await expect(editor.relationship('Makes API requests to')).toHaveAccessibleName('Fargate to corebanking-live: Makes API requests to [XML/HTTPS]')
  }
  const development = async () => {
    await editor.backTo('Overview')
    await tab('Development').click()
    await expect(editor.heading).toHaveText('Deployment View: Overview - Development')
    await expect(editor.relationships).toHaveAccessibleName('Developer Laptop to corebanking-dev: Makes API requests to [XML/HTTPS]')
    await editor.drillDown('Developer Laptop')
    await expect(editor.element('Backend')).toBeVisible()
    expect(await editor.insideBoundary('Backend')).toBe(true)
    await expect(editor.relationship('Reads from and writes to')).toHaveAccessibleName('Backend to Docker: Reads from and writes to [SQL]')
    await expect(editor.relationship('Makes API requests to')).toHaveAccessibleName('Backend to corebanking-dev: Makes API requests to [XML/HTTPS]')
    await expect(editor.element('corebanking-live')).toHaveCount(0)
    await expect(editor.element('Fargate')).toHaveCount(0)
  }
  await live()
  await development()

  // Where used lists every node a container is deployed in.
  await editor.backTo('Overview')
  await editor.views.nth(0).click()
  await editor.drillDown('Internet Banking System')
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
  // Titled as every diagram is (J93): its type and scope.
  expect(mermaid).toContain('title Deployment View: Overview - Live')
  expect(mermaid).toContain('  Deployment_Node(AmazonWebServices, "Amazon Web Services", "AWS") {\n    Deployment_Node(Fargate, "Fargate", "AWS Fargate") {\n      Container(Backend, "Backend", "Java")\n    }')
  expect(mermaid).toContain('    System_Ext(CoreBankingSystem, "Core Banking System")')
  expect(mermaid).toContain('  Rel(Backend, Database, "Reads from and writes to", "SQL")')
  expect(mermaid).not.toContain('corebanking-dev')
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toContain('"AmazonWebServices": "Amazon Web Services\\n[Deployment Node: AWS]"')

  // Read back: new nodes, with the same Backend deployed in them once more.
  await editor.addView('Read back', { empty: true })
  await editor.importMermaid(mermaid)
  await expect(editor.element('Amazon Web Services')).toBeVisible()
  await expect(editor.relationships).toHaveAccessibleName('Amazon Web Services to corebanking-live: Makes API requests to [XML/HTTPS]')
  await editor.drillDown('Amazon Web Services')
  await expect(editor.relationship('Reads from and writes to')).toHaveAccessibleName('Fargate to RDS: Reads from and writes to [SQL]')
  await editor.drillDown('Fargate')
  await expect(editor.element('Backend')).toBeVisible()
  expect(await editor.insideBoundary('Backend')).toBe(true)
  await editor.whereUsed('Backend')
  await expect(deployment).toHaveText(['Developer Laptop', 'Fargate', 'Fargate'])
  expect(consoleErrors).toEqual([])
})
