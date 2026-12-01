import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { DECISION_STATUSES, adrName, decisionCounts, decisionsAbout, decisionsMarkdown, statusText } from '../decisions'
import type { Decision } from '../decisions'
import { applyEvent, describeEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { startHistory, record, undo } from '../history'
import { DiagramFormatError } from '../model'
import { ROOT_VIEW_ID, emptyWorkspace, parseWorkspace, serializeWorkspace, validateWorkspace } from '../workspace'
import type { Workspace } from '../workspace'
import { readDiagramFile, writeDiagramFile } from '../diagramFile'

// J101: architecture decisions next to the boxes they are about, in Nygard's format.

const DAY = '2026-01-01'
const apply = (ws: Workspace, ...events: WorkspaceEvent[]) => events.reduce(applyEvent, ws)
const add = (name: string, view = ROOT_VIEW_ID): WorkspaceEvent => ({ type: 'objectAdded', view, kind: 'container', name })
const decide = (title: string, about: { boxes?: string[]; connections?: string[] } = {}, more: Partial<Extract<WorkspaceEvent, { type: 'decisionAdded' }>> = {}): WorkspaceEvent => ({
  type: 'decisionAdded',
  title,
  date: DAY,
  ...about,
  ...more,
})

/** "API" reading from "DB" on the Overview. */
function shop(): Workspace {
  return apply(emptyWorkspace(), add('API'), add('DB'), { type: 'connected', view: ROOT_VIEW_ID, from: 'API', to: 'DB', label: 'Reads from' })
}
const reads = (ws: Workspace) => ws.model.connections[0]!.id

describe('decisions', () => {
  it('numbers decisions in order, proposed and dated, about the boxes and connections the model has', () => {
    const ws = shop()
    const made = apply(
      ws,
      decide('Use PostgreSQL', { boxes: ['DB', 'Nowhere', 'DB'], connections: [reads(ws)] }, { context: ' Orders need transactions. ', decision: 'We use **PostgreSQL**.' }),
      decide('Use a managed database'),
    )
    expect(made.decisions).toEqual<Decision[]>([
      { number: 1, title: 'Use PostgreSQL', status: 'proposed', date: DAY, context: 'Orders need transactions.', decision: 'We use **PostgreSQL**.', boxes: ['DB'], connections: [reads(ws)] },
      { number: 2, title: 'Use a managed database', status: 'proposed', date: DAY },
    ])
    expect(adrName(1)).toBe('ADR-001')
    expect(adrName(12)).toBe('ADR-012')
    expect(adrName(1234)).toBe('ADR-1234')
  })

  it('adds nothing without a title or a day, and nothing superseded', () => {
    const ws = shop()
    expect(applyEvent(ws, decide('  '))).toBe(ws)
    expect(applyEvent(ws, { type: 'decisionAdded', title: 'Use PostgreSQL', date: 'today' })).toBe(ws)
    expect(applyEvent(ws, decide('Use PostgreSQL', {}, { status: 'superseded' }))).toBe(ws)
    expect(applyEvent(ws, decide('Use PostgreSQL', {}, { status: 'accepted' })).decisions?.[0]?.status).toBe('accepted')
  })

  it('edits what is given and keeps the rest; an empty title changes nothing', () => {
    const ws = apply(shop(), decide('Use PostgreSQL', {}, { context: 'Orders need transactions.' }))
    const edited = applyEvent(ws, { type: 'decisionEdited', number: 1, title: 'Use a managed PostgreSQL', consequences: 'We pay for it.' })
    expect(edited.decisions?.[0]).toMatchObject({ title: 'Use a managed PostgreSQL', context: 'Orders need transactions.', consequences: 'We pay for it.' })
    expect(applyEvent(edited, { type: 'decisionEdited', number: 1, context: '' }).decisions?.[0]?.context).toBeUndefined()
    expect(applyEvent(ws, { type: 'decisionEdited', number: 1, title: ' ' })).toBe(ws)
    expect(applyEvent(ws, { type: 'decisionEdited', number: 9, title: 'Elsewhere' })).toBe(ws)
    expect(applyEvent(ws, { type: 'decisionEdited', number: 1, title: 'Use PostgreSQL' })).toBe(ws)
  })

  it('is superseded only by another decision that is there, and loses it with any other status', () => {
    const ws = apply(shop(), decide('Use PostgreSQL'), decide('Use a managed database'))
    expect(applyEvent(ws, { type: 'decisionStatusSet', number: 1, status: 'superseded' })).toBe(ws)
    expect(applyEvent(ws, { type: 'decisionStatusSet', number: 1, status: 'superseded', by: 1 })).toBe(ws)
    expect(applyEvent(ws, { type: 'decisionStatusSet', number: 1, status: 'superseded', by: 7 })).toBe(ws)
    const superseded = applyEvent(ws, { type: 'decisionStatusSet', number: 1, status: 'superseded', by: 2 })
    expect(superseded.decisions?.[0]).toMatchObject({ status: 'superseded', supersededBy: 2 })
    expect(statusText(superseded.decisions![0]!)).toBe('Superseded by ADR-002')
    const accepted = applyEvent(superseded, { type: 'decisionStatusSet', number: 1, status: 'accepted' })
    expect(accepted.decisions?.[0]?.supersededBy).toBeUndefined()
    expect(statusText(accepted.decisions![0]!)).toBe('Accepted')
  })

  it('links and unlinks boxes and connections, each once', () => {
    const ws = apply(shop(), decide('Use PostgreSQL', { boxes: ['DB'] }))
    const linked = applyEvent(ws, { type: 'decisionLinked', number: 1, boxes: ['API', 'DB', 'Nowhere'], connections: [reads(ws)] })
    expect(linked.decisions?.[0]).toMatchObject({ boxes: ['DB', 'API'], connections: [reads(ws)] })
    expect(applyEvent(linked, { type: 'decisionLinked', number: 1, boxes: ['API'] })).toBe(linked)
    const unlinked = applyEvent(linked, { type: 'decisionUnlinked', number: 1, boxes: ['DB', 'API'], connections: [reads(ws)] })
    expect(unlinked.decisions?.[0]?.boxes).toBeUndefined()
    expect(unlinked.decisions?.[0]?.connections).toBeUndefined()
    expect(decisionsAbout(linked, 'API')).toEqual([1])
    expect(decisionCounts(apply(linked, decide('Cache', { boxes: ['API'] }))).get('API')).toBe(2)
  })

  it('deletes a decision; one it superseded stays superseded, by none; the next number follows the highest left', () => {
    const ws = apply(shop(), decide('Use PostgreSQL'), decide('Use a managed database'), { type: 'decisionStatusSet', number: 1, status: 'superseded', by: 2 })
    const gone = applyEvent(ws, { type: 'decisionRemoved', number: 2 })
    expect(gone.decisions).toEqual([{ number: 1, title: 'Use PostgreSQL', status: 'superseded', date: DAY }])
    expect(statusText(gone.decisions![0]!)).toBe('Superseded')
    expect(applyEvent(gone, decide('Again')).decisions?.map((d) => d.number)).toEqual([1, 2])
    expect(applyEvent(applyEvent(gone, { type: 'decisionRemoved', number: 1 }), decide('First')).decisions).toEqual([{ number: 1, title: 'First', status: 'proposed', date: DAY }])
    expect(Object.hasOwn(applyEvent(gone, { type: 'decisionRemoved', number: 1 }), 'decisions')).toBe(false)
  })

  it('keeps its decisions over any other change, and lets go of a box or connection that is deleted; undo brings them back', () => {
    const ws = shop()
    const decided = apply(ws, decide('Use PostgreSQL', { boxes: ['API', 'DB'], connections: [reads(ws)] }))
    const moved = applyEvent(decided, { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: 'API', to: { x: 600, y: 400 } }] })
    expect(moved.decisions).toBe(decided.decisions)
    const added = applyEvent(decided, add('Cache'))
    expect(added.decisions).toEqual(decided.decisions)
    const deleted = applyEvent(decided, { type: 'cardsRemoved', view: ROOT_VIEW_ID, objects: ['DB'] })
    expect(deleted.decisions?.[0]).toMatchObject({ boxes: ['API'] })
    expect(deleted.decisions?.[0]?.connections).toBeUndefined()
    validateWorkspace(deleted)

    let history = record(startHistory(decided), { type: 'objectsRemoved', objects: ['DB'] }, DAY)
    expect(history.states.at(-1)!.decisions?.[0]?.boxes).toEqual(['API'])
    history = undo(history)
    expect(history.states[history.cursor]!.decisions?.[0]?.boxes).toEqual(['API', 'DB'])
  })

  it('says each change in words for the history', () => {
    const ws = apply(shop(), decide('Use PostgreSQL'), decide('Use a managed database'))
    expect(describeEvent(shop(), decide('Use PostgreSQL'))).toBe('Added the decision ADR-001 "Use PostgreSQL"')
    expect(describeEvent(ws, { type: 'decisionEdited', number: 2, title: 'X' })).toBe('Changed ADR-002')
    expect(describeEvent(ws, { type: 'decisionStatusSet', number: 1, status: 'accepted' })).toBe('Marked ADR-001 accepted')
    expect(describeEvent(ws, { type: 'decisionStatusSet', number: 1, status: 'superseded', by: 2 })).toBe('Marked ADR-001 superseded by ADR-002')
    expect(describeEvent(ws, { type: 'decisionLinked', number: 2, boxes: ['DB'] })).toBe('Linked ADR-002 to "DB"')
    expect(describeEvent(ws, { type: 'decisionLinked', number: 2, boxes: ['DB', 'API'] })).toBe('Linked ADR-002 to 2 boxes')
    expect(describeEvent(ws, { type: 'decisionLinked', number: 2, connections: [reads(ws)] })).toBe('Linked ADR-002 to the connection "API" to "DB"')
    expect(describeEvent(ws, { type: 'decisionUnlinked', number: 2, boxes: ['DB'] })).toBe('Took "DB" off ADR-002')
    expect(describeEvent(ws, { type: 'decisionRemoved', number: 1 })).toBe('Deleted ADR-001 "Use PostgreSQL"')
  })

  it('is saved and read back with the workspace, and in the viewer\'s file', () => {
    const ws = shop()
    const decided = apply(ws, decide('Use PostgreSQL', { boxes: ['DB'], connections: [reads(ws)] }, { decision: 'We use it.' }), decide('Later'), {
      type: 'decisionStatusSet', number: 1, status: 'superseded', by: 2,
    })
    expect(parseWorkspace(serializeWorkspace(decided))).toEqual(decided)
    expect(readDiagramFile(writeDiagramFile({ name: 'Shop', view: ROOT_VIEW_ID, workspace: decided }, DAY)).workspace.decisions).toEqual(decided.decisions)
  })

  it('refuses decisions that are not as they are kept', () => {
    const ws = shop()
    const broken = (decisions: unknown) => () => validateWorkspace({ ...ws, decisions } as Workspace)
    const fine = { number: 1, title: 'Use PostgreSQL', status: 'accepted', date: DAY }
    expect(broken([fine])).not.toThrow()
    expect(broken('none')).toThrow(DiagramFormatError)
    expect(broken([{ ...fine, number: 0 }])).toThrow(DiagramFormatError)
    expect(broken([fine, fine])).toThrow('Two decisions are ADR-001')
    expect(broken([{ ...fine, title: ' ' }])).toThrow(DiagramFormatError)
    expect(broken([{ ...fine, status: 'maybe' }])).toThrow(DiagramFormatError)
    expect(broken([{ ...fine, date: '1 January' }])).toThrow(DiagramFormatError)
    expect(broken([{ ...fine, boxes: ['Nowhere'] }])).toThrow('ADR-001 is about a box that is not there')
    expect(broken([{ ...fine, connections: ['c9'] }])).toThrow(DiagramFormatError)
    expect(broken([{ ...fine, supersededBy: 2 }])).toThrow(DiagramFormatError)
    expect(broken([{ ...fine, status: 'superseded', supersededBy: 2 }])).toThrow(DiagramFormatError)
    expect(broken([{ ...fine, context: 4 }])).toThrow(DiagramFormatError)
  })

  it('gives a workspace that is valid after any sequence of changes to decisions and boxes', () => {
    const numbers = fc.integer({ min: 0, max: 5 })
    const names = fc.subarray(['API', 'DB', 'Cache', 'Nowhere'])
    const status = fc.constantFrom(...DECISION_STATUSES)
    const event: fc.Arbitrary<WorkspaceEvent> = fc.oneof(
      fc.record({ type: fc.constant('decisionAdded' as const), title: fc.string({ maxLength: 8 }), date: fc.constantFrom(DAY, 'x'), boxes: names, status }),
      fc.record({ type: fc.constant('decisionEdited' as const), number: numbers, title: fc.option(fc.string({ maxLength: 8 }), { nil: undefined }), context: fc.option(fc.string({ maxLength: 8 }), { nil: undefined }) }),
      fc.record({ type: fc.constant('decisionStatusSet' as const), number: numbers, status, by: fc.option(numbers, { nil: undefined }) }),
      fc.record({ type: fc.constant('decisionLinked' as const), number: numbers, boxes: names }),
      fc.record({ type: fc.constant('decisionUnlinked' as const), number: numbers, boxes: names }),
      fc.record({ type: fc.constant('decisionRemoved' as const), number: numbers }),
      fc.constantFrom<WorkspaceEvent>(add('Cache'), { type: 'objectsRemoved', objects: ['DB'] }, { type: 'cardsRemoved', view: ROOT_VIEW_ID, objects: ['Cache'] }, { type: 'connectionsRemoved', connections: ['c1'] }),
    )
    fc.assert(
      fc.property(fc.array(event, { maxLength: 25 }), (events) => {
        const ws = events.reduce(applyEvent, shop())
        validateWorkspace(ws)
        expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
        // The same change twice is the change once (all but adding, which adds one more).
        for (const e of events.filter((one) => one.type !== 'decisionAdded' && one.type !== 'objectAdded')) {
          const once = applyEvent(ws, e)
          expect(applyEvent(once, e)).toEqual(once)
        }
      }),
    )
  })

  it('writes every decision as one Markdown document of ADRs', () => {
    const ws = shop()
    const decided = apply(
      ws,
      decide('Use PostgreSQL', { boxes: ['API', 'DB'], connections: [reads(ws)] }, { context: 'Orders need transactions.', decision: 'We use **PostgreSQL**.' }),
      decide('Use a managed database'),
      { type: 'decisionStatusSet', number: 1, status: 'superseded', by: 2 },
    )
    const names = { box: (id: string) => `${id} (Container)`, connection: () => 'API to DB: Reads from' }
    expect(decisionsMarkdown(decided, names)).toBe(
      [
        '# Architecture decisions',
        '',
        '## ADR-001: Use PostgreSQL',
        '',
        '- Status: Superseded by ADR-002',
        '- Date: 2026-01-01',
        '- About: API (Container), DB (Container), API to DB: Reads from',
        '',
        '### Context',
        '',
        'Orders need transactions.',
        '',
        '### Decision',
        '',
        'We use **PostgreSQL**.',
        '',
        '### Consequences',
        '',
        '_Not written yet._',
        '',
        '## ADR-002: Use a managed database',
        '',
        '- Status: Proposed',
        '- Supersedes: ADR-001',
        '- Date: 2026-01-01',
        '',
        '### Context',
        '',
        '_Not written yet._',
        '',
        '### Decision',
        '',
        '_Not written yet._',
        '',
        '### Consequences',
        '',
        '_Not written yet._',
        '',
      ].join('\n'),
    )
    expect(decisionsMarkdown(shop(), names)).toBe('# Architecture decisions\n\nNo decisions yet.\n')
  })
})
