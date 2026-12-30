import { describe, expect, it } from 'vitest'
import { CARD, ROOT_VIEW_ID, emptyWorkspace } from '@drillgram/model'
import type { ModelObject, ObjectDetails, UmlElement } from '@drillgram/model'
import { runAgentTool } from '../../lib/agentEditor'
import { parseAgentTool } from '../../lib/agentTools'
import { sessionEditor } from '../editor'
import { memoryStore } from '../memoryStore'
import { openSession } from '../session'
import type { Platform } from '../session'

// The title of an OCL constraint (J113): taken from its OCL while it has none of its own, and then it
// follows its OCL; one that was typed, or came with a file, stays until it is emptied.

const platform: Platform = { cardRoom: () => CARD, labelSize: (text) => ({ width: text.length * 7 + 12, height: 22 }), engine: () => undefined }
const rule = (specification: string): { shape: 'stickyNote'; uml: UmlElement } => ({ shape: 'stickyNote', uml: { metaclass: 'Constraint', specification } })

/** The editor of a workspace with one box, and what that box is after each change. */
function editing(box: Omit<ModelObject, 'id' | 'kind'>) {
  const ws = emptyWorkspace()
  const store = memoryStore({ ...ws, model: { ...ws.model, objects: [{ id: 'a', kind: 'box', ...box }] }, views: ws.views.map((view) => (view.id === ROOT_VIEW_ID ? { ...view, positions: { a: { x: 0, y: 0 } } } : view)) })
  const editor = sessionEditor(openSession(store), platform)
  const now = () => store.workspace.value.model.objects.find(({ id }) => id === 'a')!
  return {
    save: (title: string, details: ObjectDetails) => {
      store.dispatch(editor.editBox('a', title, details))
      return now().name
    },
    tool: async (name: string, args: Record<string, unknown>) => {
      await runAgentTool(await parseAgentTool({ name, args }), editor, new AbortController().signal)
      return now().name
    },
  }
}

const LONG = `inv: ${'1 + '.repeat(40)}1 > 0`

describe('the title of a constraint', () => {
  it.each([
    ['taken from its OCL follows it', 'inv: self.age >= 0', 'inv: self.age >= 0', 'inv: self.age >= 0', 'inv: self.age >= 18', 'inv: self.age >= 18'],
    ['taken from the name of a clause follows it', 'adult', 'inv adult: self.age >= 18', 'adult', 'inv grown: self.age >= 18', 'grown'],
    ['cut to its first 80 characters follows it', LONG.slice(0, 80).trim(), LONG, LONG.slice(0, 80).trim(), 'inv: true', 'inv: true'],
    ['that is its own stays', 'Of age', 'inv: self.age >= 0', 'Of age', 'inv: self.age >= 18', 'Of age'],
    ['that is its own stays with nothing typed', 'Of age', 'inv: self.age >= 0', 'Of age', 'inv: self.age >= 0', 'Of age'],
    ['typed is kept', 'inv: self.age >= 0', 'inv: self.age >= 0', ' Of age ', 'inv: self.age >= 0', 'Of age'],
    ['typed with another OCL is kept', 'inv: self.age >= 0', 'inv: self.age >= 0', 'Of age', 'inv: self.age >= 18', 'Of age'],
    ['emptied is taken from its OCL again', 'Of age', 'inv: self.age >= 0', ' ', 'inv: self.age >= 18', 'inv: self.age >= 18'],
    ['with its OCL emptied says what it is', 'inv: true', 'inv: true', 'inv: true', '', 'Constraint'],
  ])('%s', (_, name, before, title, after, expected) => {
    expect(editing({ name, ...rule(before) }).save(title, rule(after))).toBe(expected)
  })

  it('is taken from its OCL where the box was a note, which goes by its text, and is the name of any other box', () => {
    expect(editing({ name: 'Ask Ann', shape: 'stickyNote', description: 'Ask Ann' }).save('Ask Ann', rule('inv: true'))).toBe('inv: true')
    expect(editing({ name: 'Ask Ann', shape: 'stickyNote', description: 'Ask Ann' }).save('Of age', rule('inv: true'))).toBe('Of age')
    expect(editing({ name: 'Person', uml: { metaclass: 'Class' } }).save('Person', rule('inv: true'))).toBe('Person')
  })

  it('is the one typed when it is added, else its OCL', () => {
    const store = memoryStore(emptyWorkspace())
    const editor = sessionEditor(openSession(store), platform)
    store.dispatch(editor.addBox('box', 'Of age', rule('inv: true')))
    store.dispatch(editor.addBox('box', '', rule('inv: self.age >= 0')))
    expect(store.workspace.value.model.objects.map(({ name }) => name)).toEqual(['Of age', 'inv: self.age >= 0'])
  })

  it('is no other to an agent that changes the OCL, and the one it gives', async () => {
    const own = { name: 'Of age', ...rule('inv: self.age >= 0') }
    expect(await editing(own).tool('edit_constraint', { constraint_id: 'a', specification: 'inv: self.age >= 18' })).toBe('Of age')
    expect(await editing(own).tool('edit_box', { box_id: 'a', uml: { metaclass: 'Constraint', specification: 'inv: self.age >= 18' } })).toBe('Of age')
    expect(await editing(own).tool('edit_box', { box_id: 'a', name: 'Grown up' })).toBe('Grown up')
    const taken = { name: 'inv: self.age >= 0', ...rule('inv: self.age >= 0') }
    expect(await editing(taken).tool('edit_constraint', { constraint_id: 'a', specification: 'inv: self.age >= 18' })).toBe('inv: self.age >= 18')
    expect(await editing(taken).tool('edit_constraint', { constraint_id: 'a', specification: 'inv: true', name: 'Always' })).toBe('Always')
  })
})
