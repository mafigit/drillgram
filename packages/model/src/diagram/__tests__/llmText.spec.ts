import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { bookshopExample } from '../examples'
import { applyEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { addDecision, linkDecision } from '../decisions'
import { tagObject } from '../tags'
import { addObject, connect, emptyWorkspace, ROOT_VIEW_ID } from '../workspace'
import type { Workspace } from '../workspace'
import { workspaceAsMarkdown } from '../llmText'

function shop(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Customer', { description: 'Buys books' })
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Online Shop', { description: 'Sells books online' })
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Billing', { external: true })
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'OnlineShop', 'Places orders in')
  ws = { ...ws, model: { ...ws.model, connections: ws.model.connections.map((c) => ({ ...c, technology: 'HTTPS' })) } }
  ws = tagObject(ws, 'OnlineShop', 'Ownership', 'Team A')
  ws = tagObject(ws, 'Billing', 'Ownership', 'Team B')
  return ws
}

describe('the workspace as Markdown for a language model', () => {
  it('lists the boxes, the relationships, the diagrams and the tags, by name and id', () => {
    const text = workspaceAsMarkdown({ name: 'My workspace', view: ROOT_VIEW_ID, workspace: shop() })
    expect(text).toMatch(/^# My workspace\n/)
    expect(text).toContain('- **Customer** (person, id `Customer`): Buys books')
    expect(text).toContain('- **Online Shop** (software system, id `OnlineShop`): Sells books online\n  - Tags: Ownership: Team A')
    expect(text).toContain('- **Billing** (external software system, id `Billing`)\n  - Tags: Ownership: Team B')
    expect(text).toContain('- Customer → Online Shop: Places orders in [HTTPS]')
    expect(text).toContain('- **Overview** (id `landscape`): Customer, Online Shop, Billing')
    expect(text).toContain('## Tags\n\n- **Ownership**\n  - Team A: Online Shop\n  - Team B: Billing')
  })

  it('nests a box under the one it is a part of, and says what it is made with', () => {
    const ws = bookshopExample()
    const text = workspaceAsMarkdown({ name: 'Bookshop', view: ROOT_VIEW_ID, workspace: ws })
    const system = ws.model.objects.find((o) => o.kind === 'softwareSystem' && ws.model.objects.some((c) => c.parent === o.id))!
    const container = ws.model.objects.find((o) => o.parent === system.id && o.technology)!
    expect(text).toContain(`\n  - **${container.name}** (container: ${container.technology}, id \`${container.id}\`)`)
  })

  it('writes the architecture decisions with the boxes they are about', () => {
    let ws = shop()
    ws = addDecision(ws, { title: 'Bill through Billing', date: '2026-01-01', context: 'We bill monthly.', decision: 'Use **Billing**.' })
    ws = linkDecision(ws, 1, { boxes: ['Billing'] })
    const text = workspaceAsMarkdown({ name: 'W', view: ROOT_VIEW_ID, workspace: ws })
    expect(text).toContain('### ADR-001: Bill through Billing\n\nStatus: proposed, 2026-01-01. About: Billing.\n\n#### Context\n\nWe bill monthly.\n\n#### Decision\n\nUse **Billing**.')
  })

  it('names a box by its id too where two boxes have its name', () => {
    let ws = shop()
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Customer')
    ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'Customer2', 'Talks to')
    expect(workspaceAsMarkdown({ name: 'W', view: ROOT_VIEW_ID, workspace: ws })).toContain('- Customer (`Customer`) → Customer (`Customer2`): Talks to')
  })

  it('names every box of any workspace the editor makes, and keeps each list item on its lines', () => {
    const names = fc.constantFrom('Shop', 'Bank', 'A *starred* name', 'Two\nlines', 'Ünïcode')
    const event = fc.tuple(names, fc.constantFrom('softwareSystem', 'person', 'box') as fc.Arbitrary<'softwareSystem' | 'person' | 'box'>, fc.option(names)).map(
      ([name, kind, description]): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind, name, ...(description !== null && { details: { description } }) }),
    )
    fc.assert(
      fc.property(fc.array(event, { maxLength: 8 }), (events) => {
        const workspace = events.reduce(applyEvent, emptyWorkspace())
        const text = workspaceAsMarkdown({ name: 'W', view: ROOT_VIEW_ID, workspace })
        for (const object of workspace.model.objects) expect(text).toContain(`id \`${object.id}\``)
        // A line break inside a name or a description stays inside its list item.
        const boxes = /## Boxes\n\n([^#]*)/.exec(text)?.[1] ?? ''
        for (const line of boxes.split('\n').filter((l) => l !== '')) expect(line).toMatch(/^ *- |^  /)
        expect(text.match(/^# .*$/gm)).toEqual(['# W'])
      }),
    )
  })
})
