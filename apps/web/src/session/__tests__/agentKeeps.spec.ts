import { describe, expect, it } from 'vitest'
import { CARD, ROOT_VIEW_ID, applyEvent, constraintName, emptyWorkspace } from '@drillgram/model'
import type { ObjectDetails, Workspace } from '@drillgram/model'
import { sysmlBoxes, umlBoxes } from '../../components/canvas/__tests__/everyPart'
import { runAgentTool } from '../../lib/agentEditor'
import { parseAgentTool } from '../../lib/agentTools'
import { sessionEditor } from '../editor'
import { memoryStore } from '../memoryStore'
import { openSession } from '../session'
import type { Platform } from '../session'

// A tool that is told one thing changes that thing alone: what the box says beside it stays, all of it,
// whatever it is in UML or in SysML. The forms have the same rule (components/__tests__/boxFormKeeps.spec.ts).

const platform: Platform = { cardRoom: () => CARD, labelSize: (text) => ({ width: text.length * 7 + 12, height: 22 }), engine: () => undefined }

/** A constraint is named by its text, whatever a tool calls it. */
const boxOf = (details: ObjectDetails) => applyEvent(emptyWorkspace(), { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: details.uml?.metaclass === 'Constraint' ? constraintName(details.uml.specification!) : 'Box', details: { ...details, shape: 'cylinder' } })

/** The box after the tool ran on it. */
async function after(ws: Workspace, name: string, args: Record<string, unknown>) {
  const store = memoryStore(ws)
  const { id } = ws.model.objects[0]!
  await runAgentTool(await parseAgentTool({ name, args: { [name === 'edit_constraint' ? 'constraint_id' : 'box_id']: id, ...args } }), sessionEditor(openSession(store), platform), new AbortController().signal)
  return store.workspace.value.model.objects.find((object) => object.id === id)!
}

const all = [...umlBoxes.map((uml): [string, ObjectDetails] => [`UML ${uml.metaclass}`, { uml }]), ...sysmlBoxes.map((sysml): [string, ObjectDetails] => [`SysML ${sysml.metaclass}`, { sysml }])]

describe("an agent's tools change what they are told to and nothing beside it", () => {
  it.each(all)('edit_box with a description keeps all a %s says', async (_, details) => {
    const ws = boxOf(details)
    expect(await after(ws, 'edit_box', { description: 'What it does' })).toEqual({ ...ws.model.objects[0]!, description: 'What it does' })
  })

  it.each(all.filter(([, { uml }]) => uml))('apply_stereotype adds to a %s its stereotype alone', async (_, details) => {
    const ws = boxOf(details)
    const { uml, ...rest } = ws.model.objects[0]!
    const now = await after(ws, 'apply_stereotype', { stereotype: 'remote' })
    expect(now).toEqual({ ...rest, uml: { ...uml, stereotypes: [...(uml!.stereotypes ?? []), 'remote'] } })
  })

  it('edit_constraint changes the OCL of a constraint and keeps what else it says', async () => {
    const ws = boxOf({ uml: umlBoxes.find(({ metaclass }) => metaclass === 'Constraint')! })
    const { uml } = ws.model.objects[0]!
    expect((await after(ws, 'edit_constraint', { specification: 'inv: false' })).uml).toEqual({ ...uml, specification: 'inv: false' })
  })
})
