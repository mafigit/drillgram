import { test, expect } from './fixtures.ts'

// J22 Focus on one object: docs/journeys.md#j22-focus-on-one-object
test('J22 Clicking an object fades everything it is not directly connected to, its connectors flow', async ({ editor }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Mail Server')
  await editor.addElement('Software System', 'Billing')
  await editor.connect('Customer', 'Online Shop', 'Buys in')
  await editor.connect('Mail Server', 'Billing', 'Sends invoices for')
  await editor.addElement('Software System', 'Archive')

  const clear = ['Customer', 'Online Shop']
  const faded = ['Mail Server', 'Billing', 'Archive']
  const expectAllClear = async () => {
    for (const name of [...clear, ...faded]) await expect(await editor.drawn(editor.element(name))).toHaveCSS('opacity', '1')
    await expect(await editor.drawn(editor.relationship('Buys in'))).toHaveCSS('opacity', '1')
    await expect(await editor.drawn(editor.relationship('Sends invoices for'))).toHaveCSS('opacity', '1')
  }
  await editor.clickCanvas()
  await expectAllClear()

  await editor.element('Online Shop').click()
  for (const name of clear) await expect(await editor.drawn(editor.element(name))).toHaveCSS('opacity', '1')
  // Stepped back, still readable.
  for (const name of faded) await expect(await editor.drawn(editor.element(name))).toHaveCSS('opacity', '0.55')
  await expect(await editor.drawn(editor.relationship('Buys in'))).toHaveCSS('opacity', '1')
  await expect(await editor.drawn(editor.relationship('Sends invoices for'))).not.toHaveCSS('opacity', '1')

  // The selected card's connectors show which way they run: dashes along the line, from its
  // source to its target (the path is the connector's own, which ends at the arrowhead).
  const flow = (await editor.drawn(editor.relationship('Buys in'))).getByTestId('connection-flow')
  await expect(flow).toHaveCount(1)
  expect(await flow.getAttribute('d')).toBe(await (await editor.drawnPath(editor.relationship('Buys in'))).getAttribute('d'))
  await expect(flow).not.toHaveCSS('stroke-dasharray', 'none')
  await expect((await editor.drawn(editor.relationship('Sends invoices for'))).getByTestId('connection-flow')).toHaveCount(0)

  // Its other end selected, the connector flows the same way.
  await editor.element('Customer').click()
  await expect(flow).toHaveCount(1)

  await editor.clickCanvas()
  await expectAllClear()
  await expect(editor.canvas.getByTestId('connection-flow')).toHaveCount(0)

  // A card connected to nothing has nothing to bring forward: nothing fades.
  await editor.element('Archive').click()
  await expectAllClear()
})
