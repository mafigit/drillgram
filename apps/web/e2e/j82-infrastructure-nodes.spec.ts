import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J82 Infrastructure nodes stand on deployment views only:
// docs/journeys.md#j82-infrastructure-nodes-stand-on-deployment-views-only
test('J82 An infrastructure node stands on the views it was put on, and nothing of it comes anywhere else', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'API', { technology: 'Go' })
  await editor.backTo('Overview')

  // A deployment view of the Overview: the container, and in front of it a load balancer.
  await editor.addView('Deployment', { empty: true })
  await editor.addExisting('API')
  await editor.pickShape('Infrastructure Node')
  const form = page.getByRole('form', { name: 'New infrastructure node' })
  await form.getByRole('textbox', { name: 'Technology' }).fill('nginx')
  await editor.openBoxStyle(form)
  await form.getByRole('combobox', { name: 'Shape' }).selectOption({ label: 'Load balancer' })
  await form.getByRole('textbox', { name: 'Title' }).fill('Load Balancer')
  await page.keyboard.press('Enter')
  const balancer = editor.element('Load Balancer')
  await expect(balancer).toBeVisible()
  await expect(balancer.getByTestId('card-type')).toHaveText('Infrastructure node: nginx')
  await expect(balancer.getByTestId('card-shape')).toHaveAttribute('data-shape', 'loadBalancer')
  await expect(editor.key).toContainText('Infrastructure Node')
  await editor.connect('Load Balancer', 'API', 'Forwards requests to', 'HTTPS')
  await expect(editor.relationship('Forwards requests to [HTTPS]')).toBeVisible()

  // The static diagrams: no load balancer comes there by itself, no box because of it, no line.
  const structures = async () => {
    await editor.views.nth(0).click()
    await expect(editor.title).toHaveText('Overview')
    await expect(editor.element('Online Shop')).toBeVisible()
    await expect(editor.element('Load Balancer')).toHaveCount(0)
    await expect(editor.relationships).toHaveCount(0)
    await expect(editor.key).not.toContainText('Infrastructure Node')
    await editor.drillDown('Online Shop')
    await expect(editor.title).toHaveText('Online Shop')
    await expect(editor.element('API')).toBeVisible()
    await expect(editor.element('Load Balancer')).toHaveCount(0)
    await expect(editor.relationships).toHaveCount(0)
    await expect(editor.boundaryRelationships).toHaveCount(0)
    await editor.backTo('Overview')
  }
  await structures()

  // On the deployment view it is as it was drawn, and so is the export.
  await editor.views.nth(1).click()
  await expect(editor.title).toHaveText('Overview: Deployment')
  await expect(editor.relationships).toHaveAccessibleName('Load Balancer to API: Forwards requests to [HTTPS]')
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('Load Balancer')
  expect(svg).toContain('Infrastructure node: nginx')
  expect(svg).toContain('Infrastructure Node')
  const mermaid = await readFile(await (await editor.exportAs('Mermaid')).path(), 'utf8')
  expect(mermaid).toContain('Container(LoadBalancer, "Load Balancer", "nginx")')
  expect(mermaid).toContain('Rel(LoadBalancer, API, "Forwards requests to", "HTTPS")')
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toContain('"LoadBalancer": "Load Balancer\\n[Infrastructure Node: nginx]"')

  // Kept as it was, and still nowhere else.
  await page.reload()
  await expect(editor.element('Load Balancer')).toBeVisible()
  await expect(editor.relationships).toHaveCount(1)
  await structures()

  // Delete takes its card off a view; on the last view it stands on, it deletes it.
  await editor.addView('Network', { empty: true })
  await editor.addExisting('Load Balancer')
  await editor.delete('Load Balancer')
  await expect(editor.element('Load Balancer')).toHaveCount(0)
  await editor.views.nth(1).click()
  await expect(editor.title).toHaveText('Overview: Deployment')
  await expect(editor.element('Load Balancer')).toBeVisible()
  await editor.delete('Load Balancer')
  await expect(editor.element('Load Balancer')).toHaveCount(0)
  await expect(editor.relationships).toHaveCount(0)
  await page.getByRole('button', { name: 'Add existing object' }).click()
  await expect(page.getByRole('option', { name: 'Online Shop' })).toBeVisible()
  await expect(page.getByRole('option', { name: 'Load Balancer' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await editor.undo()
  await expect(editor.element('Load Balancer')).toBeVisible()
  await expect(editor.relationship('Forwards requests to [HTTPS]')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
