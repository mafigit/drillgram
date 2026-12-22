// The session in the core against the reference (#119, sessionWorld.ts), slice 3a: comments,
// decisions, constraints, stereotypes, the model's reads, UML and SysML given whole.
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { core, TODAY, roomed, historyOf, runFamilies, inBoth, shop, ids, handMade, answerOf, expectWebAppRooms } from './sessionWorld'
import type { Said } from './sessionWorld'
import { ABOUT_TOOLS, ABOUT, ABOUT_STARTS } from './sessionFamilies'
import type { About } from './sessionFamilies'

/**
 * The fewest calls compared per family of slice 3a, a little below what was measured on
 * 2026-12-21 with the rooms of every kind of card ported (slice 3c: 1000 of 1000 in each family;
 * before it stereotypes 659 and umlSysmlData 708 stopped at a card of UML or SysML): never
 * lowered; raised as slices port more.
 */
const ABOUT_FLOORS: Record<About, number> = { comments: 980, decisions: 980, constraints: 980, stereotypes: 980, modelReads: 980, umlSysmlData: 980, aboutArguments: 980 }

describe('the session in the core against sessionEditor, slice 3a (#119)', () => {
  it('runs seeded sequences of comments, decisions, stereotypes, constraints, the model\'s reads and UML and SysML given whole, mixed with slices 1 and 2, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(ABOUT, 1193, 700, ABOUT_STARTS)
    console.log(`session about: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session about answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    const families = Object.keys(ABOUT) as About[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(ABOUT_FLOORS)) expect(compared.get(family as About), family).toBeGreaterThan(floor)
    // Each tool of the slice did its work at least once, not only refused; so did each tool whose UML and SysML it now takes.
    expect([...ABOUT_TOOLS, 'add_box', 'edit_box', 'add_relationship', 'edit_relationship', 'change_box_kind'].filter((tool) => !answered.has(tool)), 'tools never answered').toEqual([])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

describe('each tool of slice 3a by hand, with its refusals (#119)', () => {
  const [shopId, buyerId] = ids()
  const s = shopId!
  const b = buyerId!
  const line: WorkspaceEvent = { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s } as WorkspaceEvent

  it('comments on a box and at a point, replies, resolves, reopens and deletes, out of undo\'s reach (J17)', async () => {
    const thread = (said: Said[]) => answerOf(said[0])['id'] as string
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'add_comment', args: { text: ' Why two? ', box_id: s } },
      { name: 'add_comment', args: { text: 'Here', at: { x: 40.5, y: 400 } } },
      { name: 'read_comments', args: {} },
      (said) => ({ name: 'reply_to_comment', args: { thread_id: thread(said), text: ' Because. ' } }),
      (said) => ({ name: 'resolve_comment', args: { thread_id: thread(said), resolved: true } }),
      (said) => ({ name: 'resolve_comment', args: { thread_id: thread(said), resolved: true } }),
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_comments', args: {} },
      (said) => ({ name: 'resolve_comment', args: { thread_id: thread(said), resolved: false } }),
      (said) => ({ name: 'delete_comment', args: { thread_id: thread(said) } }),
      { name: 'read_comments', args: {} },
      { name: 'add_comment', args: { text: 'Both', box_id: s, at: { x: 0, y: 0 } } },
      { name: 'add_comment', args: { text: 'None' } },
      { name: 'add_comment', args: { text: '   ', box_id: 'nobody' } },
      { name: 'add_comment', args: { text: 'x', box_id: 'nobody' } },
      { name: 'add_comment', args: { text: 'x'.repeat(4001), at: { x: 0, y: 0 } } },
      { name: 'reply_to_comment', args: { thread_id: 'nope', text: 'x' } },
      { name: 'resolve_comment', args: { thread_id: 'nope', resolved: 'yes' } },
      { name: 'delete_comment', args: { thread_id: 'nope' } },
    ])
    expect(said[0]).toEqual({ answer: { id: thread(said), view: ROOT_VIEW_ID, box_id: s } })
    expect(said[1]).toEqual({ answer: { id: expect.any(String), view: ROOT_VIEW_ID } })
    expect((answerOf(said[2])['threads'] as unknown[]).length).toBe(2)
    expect(said[4]).toEqual({ answer: { changed: true } })
    expect(said[5]).toEqual({ answer: { changed: false } })
    expect(said[11]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_comment: Supply either a box ID or a point.' })
    expect(said[12]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_comment: Supply either a box ID or a point.' })
    expect(said[13]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_comment: text: Too small: expected string to have >=1 characters' })
    expect(said[14]).toEqual({ refused: 'Box nobody is not on this view.' })
    expect(said[15]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_comment: text: Too big: expected string to have <=4000 characters' })
    expect(said[16]).toEqual({ refused: 'Unknown comment thread: nope.' })
    expect(said[17]).toEqual({ refused: 'Input validation error: Invalid arguments for tool resolve_comment: resolved: Invalid input: expected boolean, received string' })
    expect(said[18]).toEqual({ refused: 'Unknown comment thread: nope.' })
  })

  it('comments on a card of a view inside a box at its middle, whatever its size', async () => {
    const said = await inBoth(emptyWorkspace(), [...shop, { type: 'cardResized', view: ROOT_VIEW_ID, object: s, size: { width: 300, height: 200 } } as WorkspaceEvent], [
      { name: 'add_comment', args: { text: 'Big', box_id: s } },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_comment', args: { text: 'Inside', at: { x: -5, y: 1e6 } } },
      { name: 'add_comment', args: { text: 'Gone', box_id: b } },
      { name: 'read_comments', args: {} },
    ])
    expect((answerOf(said[4])['threads'] as { at: unknown }[])[0]!.at).toEqual({ x: 150, y: 100 })
  })

  it('records decisions about boxes and relationships, edits, links, supersedes, deletes, lists and reads them (J101)', async () => {
    const said = await inBoth(emptyWorkspace(), [...shop, line], [
      { name: 'add_decision', args: { title: ' Use Postgres ', context: 'We need a store.', decision: 'We will use Postgres.', box_ids: [s], relationship_ids: ['c1'] } },
      { name: 'add_decision', args: { title: 'Use a queue', status: 'accepted' } },
      { name: 'list_decisions', args: {} },
      { name: 'list_decisions', args: { status: 'accepted' } },
      { name: 'read_decision', args: { number: 1 } },
      { name: 'edit_decision', args: { number: 1, title: 'Use PostgreSQL', date: '2026-01-02', consequences: '', status: 'deprecated' } },
      { name: 'edit_decision', args: { number: 1 } },
      { name: 'link_decision', args: { number: 2, box_ids: [b] } },
      { name: 'unlink_decision', args: { number: 1, box_ids: [s], relationship_ids: ['c1'] } },
      { name: 'supersede_decision', args: { number: 1, by: 2 } },
      { name: 'read_decision', args: { number: 2 } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
      { name: 'delete_decision', args: { number: 2 } },
      { name: 'add_decision', args: { title: 'Third' } },
      { name: 'read_decision', args: { number: 2 } },
      { name: 'supersede_decision', args: { number: 3, by: 3 } },
      { name: 'supersede_decision', args: { number: 3, by: 9 } },
      { name: 'link_decision', args: { number: 3 } },
      { name: 'link_decision', args: { number: 3, box_ids: ['nobody'] } },
      { name: 'add_decision', args: { title: 'X', relationship_ids: ['c-nope'] } },
      { name: 'edit_decision', args: { number: 3, date: '2026-1-2' } },
      { name: 'add_decision', args: { title: '', status: 'superseded' } },
      { name: 'list_decisions', args: { status: 'nope' } },
      { name: 'delete_decision', args: { number: 0 } },
      { name: 'edit_decision', args: { number: 9, title: 'X' } },
      { name: 'link_decision', args: { number: 3, box_ids: [s, s] } },
      { name: 'unlink_decision', args: { number: 1.5, relationship_ids: [] } },
      // Neither is there: the one superseded is looked for first.
      { name: 'supersede_decision', args: { number: 8, by: 9 } },
    ])
    expect(said[0]).toEqual({ answer: { number: 1, adr: 'ADR-001', title: 'Use Postgres', status: 'proposed', date: TODAY, context: 'We need a store.', decision: 'We will use Postgres.', consequences: '', box_ids: [s], relationship_ids: ['c1'], supersedes: [] } })
    expect(said[10]).toMatchObject({ answer: { number: 2, supersedes: [1] } })
    expect(said[14]).toMatchObject({ answer: { number: 3, adr: 'ADR-003' } })
    expect(said[15]).toEqual({ refused: 'Unknown decision: 2. list_decisions names them.' })
    expect(said[16]).toEqual({ refused: 'A decision cannot supersede itself.' })
    expect(said[17]).toEqual({ refused: 'Unknown decision: 9. list_decisions names them.' })
    expect(said[18]).toEqual({ refused: 'Input validation error: Invalid arguments for tool link_decision: Supply box IDs or relationship IDs.' })
    expect(said[19]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[20]).toEqual({ refused: 'Unknown relationship: c-nope.' })
    expect(said[21]).toEqual({ refused: 'Input validation error: Invalid arguments for tool edit_decision: date: Invalid string: must match pattern /^\\d{4}-\\d{2}-\\d{2}$/' })
    expect(said[22]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_decision: title: Too small: expected string to have >=1 characters, status: Invalid option: expected one of "proposed"|"accepted"|"deprecated"' })
    expect(said[23]).toEqual({ refused: 'Input validation error: Invalid arguments for tool list_decisions: status: Invalid option: expected one of "proposed"|"accepted"|"deprecated"|"superseded"' })
    expect(said[24]).toEqual({ refused: 'Input validation error: Invalid arguments for tool delete_decision: number: Too small: expected number to be >=1' })
    expect(said.at(-1)).toEqual({ refused: 'Unknown decision: 8. list_decisions names them.' })
  })

  /** A profile not applied to the workspace, its stereotype extending Class, and a class beside it. */
  const profiled = (): Workspace => {
    const ws = handMade([
      { id: 'P', kind: 'box', name: 'Persistence', shape: 'folder', uml: { metaclass: 'Profile' } },
      { id: 'E', kind: 'box', name: 'Entity', parent: 'P', uml: { metaclass: 'Stereotype', attributes: [{ name: 'rows', type: 'Integer' }, { name: 'ratio', type: 'Real' }, { name: 'audited', type: 'Boolean' }, { name: 'most', type: 'UnlimitedNatural' }] } },
      { id: 'M', kind: 'box', name: 'Class', parent: 'P', uml: { metaclass: 'Metaclass' } },
      { id: 'O', kind: 'box', name: 'Order', uml: { metaclass: 'Class' } },
      { id: 'I', kind: 'box', name: 'Payment', uml: { metaclass: 'Interface' } },
      { id: 'N', kind: 'box', name: 'Plain' },
    ] as Workspace['model']['objects'])
    const overview = ws.views[0]!
    return { ...ws, model: { ...ws.model, connections: [{ id: 'x1', from: 'E', to: 'M', uml: { metaclass: 'Extension' } }] as Workspace['model']['connections'] }, views: [{ ...overview, positions: { P: { x: 0, y: 0 }, O: { x: 300, y: 0 }, I: { x: 600, y: 0 }, N: { x: 900, y: 0 } } }] }
  }

  it('defines stereotypes in profiles and applies them with tagged values, saying the hints about them (UML 15/15)', async () => {
    const said = await inBoth(profiled(), [], [
      { name: 'define_stereotype', args: { profile: ' Cloud ', name: 'Service', extends: ['Component', 'Class'], tags: [{ name: 'region', type: 'String' }, { name: 'nodes', type: 'Integer', defaultValue: '3' }] } },
      { name: 'define_stereotype', args: { profile: 'Cloud', name: 'Service', extends: ['Component', 'Class'] } },
      { name: 'define_stereotype', args: { profile: 'Persistence', name: 'Audited', extends: ['Interface'] } },
      { name: 'create_view', args: { name: 'Elsewhere' } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: '«Entity»', tagged_values: { rows: 'many', ratio: '1e3', audited: 'yes', most: '*', nope: 'x' } } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: ' << Audited >> ' } },
      { name: 'apply_stereotype', args: { box_id: 'I', stereotype: 'Audited', tagged_values: { ' 2 ': ' b ', 1: 'a' } } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: 'Entity', tagged_values: { rows: '' } } },
      { name: 'apply_stereotype', args: { box_id: 'I', stereotype: 'Free' } },
      { name: 'apply_stereotype', args: { box_id: 'I', stereotype: '«a»b»' } },
      { name: 'apply_stereotype', args: { box_id: 'I', stereotype: 'Service' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
      { name: 'apply_stereotype', args: { box_id: 'nobody', stereotype: 'Entity' } },
      { name: 'apply_stereotype', args: { box_id: 'N', stereotype: 'Entity' } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: '', tagged_values: { '': 'x', a: 5 } } },
      { name: 'define_stereotype', args: { profile: 'P', name: '', extends: [] } },
      { name: 'define_stereotype', args: { profile: 'P', name: 'S', extends: ['Class'], tags: [{ name: 'x', visibility: 'nope' }] } },
    ])
    expect(said[0]).toMatchObject({ answer: { changed: true, profile: { name: 'Cloud', applied: true }, stereotype: { name: 'Service', extends: ['Component', 'Class'] } } })
    expect(said[1]).toMatchObject({ answer: { changed: false } })
    const hints = answerOf(said[4])['hints'] as string[]
    expect(hints.join('\n')).toContain('which is no Integer')
    expect(hints.join('\n')).toContain('which has no tag nope')
    expect(hints.join('\n')).toContain('which is applied neither to the workspace nor to a box it stands in')
    expect(answerOf(said[5])['hints']).toContain("Class 'Order' has the stereotype «Audited», which extends Interface only: UML applies a stereotype to an instance of a metaclass it extends")
    expect(said[13]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[14]).toEqual({ refused: 'Box N is no UML element: give it a metaclass first (edit_box with uml).' })
    expect(said[15]).toEqual({ refused: 'Input validation error: Invalid arguments for tool apply_stereotype: stereotype: Too small: expected string to have >=1 characters, tagged_values.: Invalid key in record, tagged_values.a: Invalid input: expected string, received number' })
    expect(said[16]).toEqual({ refused: 'Input validation error: Invalid arguments for tool define_stereotype: name: Too small: expected string to have >=1 characters, extends: Too small: expected array to have >=1 items' })
  })

  it('names a box in the hints as the palette does, reads signed numbers as fitting, and leaves out the hints the workspace ignores', async () => {
    const base = profiled()
    const withPart = { ...base, model: { ...base.model, objects: [...base.model.objects, { id: 'W', kind: 'box', name: 'Wheel', uml: { metaclass: 'Property' } }] as Workspace['model']['objects'] } }
    const said = await inBoth(withPart, [{ type: 'hintIgnored', hint: 'uml.stereotype-metaclass:object:O' } as WorkspaceEvent], [
      { name: 'define_stereotype', args: { profile: 'Persistence', name: 'Audited', extends: ['Interface'] } },
      { name: 'create_view', args: { name: 'Elsewhere' } },
      { name: 'apply_stereotype', args: { box_id: 'W', stereotype: 'Entity' } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: 'Entity', tagged_values: { rows: '-3', ratio: '+.5e-2', most: '12' } } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: 'Audited', tagged_values: { nope: '1' } } },
    ])
    const profileHint = (called: string, name: string) => `${called} has the stereotype «${name}» of the profile 'Persistence', which is applied neither to the workspace nor to a box it stands in`
    expect(answerOf(said[2])['hints']).toEqual([
      "Part 'Wheel' has the stereotype «Entity», which extends Class only: UML applies a stereotype to an instance of a metaclass it extends",
      profileHint("Part 'Wheel'", 'Entity'),
    ])
    expect(answerOf(said[3])['hints']).toEqual([profileHint("Class 'Order'", 'Entity')])
    // Its stereotype extends no Class, which the workspace says to leave unsaid; the tag it has not is said.
    expect(answerOf(said[4])['hints']).toEqual([
      "Class 'Order' says nope = 1 for «Audited», which has no tag nope",
      profileHint("Class 'Order'", 'Entity'),
      profileHint("Class 'Order'", 'Audited'),
    ])
  })

  it('applies a stereotype to a box on the open view, its card of UML sized anew as cardRoom.ts sizes it', async () => {
    const from = roomed.length
    const said = await inBoth(profiled(), [], [
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: 'Entity', tagged_values: { rows: '12' } } },
      { name: 'apply_stereotype', args: { box_id: 'I', stereotype: 'Entity' } },
      { name: 'read_diagram', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { changed: true } })
    await expectWebAppRooms(from, ['uml'])
  })

  it('deletes an OCL constraint and its note, refusing a box that is no constraint (UML 10/15)', async () => {
    const base = applyEvent(historyOf(emptyWorkspace(), shop).states.at(-1)!, { type: 'constraintAdded', view: ROOT_VIEW_ID, object: s, specification: 'inv: self.age >= 0' } as WorkspaceEvent)
    const note = base.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!.id
    const said = await inBoth(base, [], [
      { name: 'read_workspace', args: {} },
      { name: 'delete_constraint', args: { constraint_id: s } },
      { name: 'delete_constraint', args: { constraint_id: 'nobody' } },
      { name: 'delete_constraint', args: { constraint_id: '' } },
      { name: 'delete_constraint', args: { constraint_id: note } },
      { name: 'read_history', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[1]).toEqual({ refused: `Box ${s} is no constraint. read_diagram lists the boxes with uml metaclass Constraint.` })
    expect(said[2]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[4]).toEqual({ answer: { changed: true } })
  })

  it('reads the model as a graph and as a dependency matrix, its parts\' relationships one level up (J98)', async () => {
    const server: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'deploymentNode', name: 'Server', at: { x: 0, y: 400 } } as WorkspaceEvent
    const events = [...shop, { type: 'objectAdded', view: `inside-${s}`, kind: 'container', name: 'Web app', details: { technology: 'Vue', description: 'The shop', external: false }, at: { x: 0, y: 0 } } as WorkspaceEvent, server]
    const after = historyOf(emptyWorkspace(), events).states.at(-1)!
    const app = after.model.objects.find((o) => o.name === 'Web app')!.id
    const node = after.model.objects.find((o) => o.name === 'Server')!.id
    const said = await inBoth(emptyWorkspace(), [...events, { type: 'connected', view: `inside-${s}`, from: b, to: app, label: 'Uses', technology: 'HTTPS' } as WorkspaceEvent, line, { type: 'objectPlaced', view: `inside-${node}`, object: app } as WorkspaceEvent], [
      { name: 'read_model_graph', args: {} },
      { name: 'read_dependency_matrix', args: {} },
      { name: 'read_dependency_matrix', args: { inside_box_id: s } },
      { name: 'read_dependency_matrix', args: { inside_box_id: node } },
      { name: 'read_dependency_matrix', args: { inside_box_id: 'nobody' } },
      { name: 'read_dependency_matrix', args: { inside_box_id: '' } },
    ])
    expect(answerOf(said[0])['nodes']).toHaveLength(4)
    expect(answerOf(said[1])['scope']).toEqual({ box_id: null, title: 'Overview' })
    expect(said[4]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[5]).toEqual({ refused: 'Input validation error: Invalid arguments for tool read_dependency_matrix: inside_box_id: Too small: expected string to have >=1 characters' })
  })

  it('reads the grid of requirements: an owner before what is nested in it, with what satisfies and verifies it (SysML 5/10)', async () => {
    const empty = emptyWorkspace()
    const overview = empty.views.find((v) => v.id === ROOT_VIEW_ID)!
    const objects = [
      { id: 'R', kind: 'box', name: 'Safety', sysml: { metaclass: 'RequirementDefinition', shortName: 'R1', doc: 'The car shall stop.' } },
      { id: 'G', kind: 'box', name: 'Group', parent: 'R' },
      { id: 'R2', kind: 'box', name: 'Brakes', parent: 'G', sysml: { metaclass: 'RequirementUsage' } },
      { id: 'R3', kind: 'box', name: 'Lights', parent: 'R', sysml: { metaclass: 'RequirementUsage', doc: 'Lit.' } },
      { id: 'P', kind: 'box', name: 'Brake', sysml: { metaclass: 'PartUsage' } },
      { id: 'T', kind: 'box', name: 'Test', sysml: { metaclass: 'VerificationCaseUsage' } },
    ] as Workspace['model']['objects']
    const connections = [
      { id: 'c1', from: 'P', to: 'R2', sysml: { metaclass: 'Satisfy' } },
      { id: 'c2', from: 'T', to: 'R', sysml: { metaclass: 'Verify' } },
      { id: 'c3', from: 'P', to: 'R', sysml: { metaclass: 'Dependency' } },
      { id: 'c4', from: 'T', to: 'R2', sysml: { metaclass: 'Satisfy' } },
    ] as Workspace['model']['connections']
    const ws: Workspace = { ...empty, model: { objects, connections }, views: [{ ...overview, positions: { R: { x: 0, y: 0 }, P: { x: 300, y: 0 }, T: { x: 600, y: 0 } } }] }
    const said = await inBoth(ws, [], [{ name: 'read_requirements', args: {} }, { name: 'read_requirements', args: { extra: 1 } }])
    expect((answerOf(said[0])['requirements'] as { box_id: string }[]).map((row) => row.box_id)).toEqual(['R', 'R2', 'R3'])
  })

  it('takes what a box is in UML or SysML v2 given whole, tidied as the model keeps it, and refuses it in zod\'s words', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'create_view', args: { name: 'Elsewhere' } },
      { name: 'edit_box', args: { box_id: s, uml: { metaclass: 'Class', attributes: [{ name: ' id ', type: 'Integer', visibility: 'private', isStatic: false }], operations: [{ name: 'pay', parameters: [{ name: 'amount', type: 'Integer', direction: 'in' }], returnType: 'Boolean' }], stereotypes: [' «entity» '], taggedValues: { Entity: { table: ' orders ' } }, extra: 1 } } },
      { name: 'edit_box', args: { box_id: b, sysml: { metaclass: 'PartDefinition', shortName: ' P1 ', attributes: [{ name: 'mass', type: 'Real' }], doc: 'A part.' } } },
      { name: 'read_workspace', args: {} },
      { name: 'edit_box', args: { box_id: s, uml: null } },
      { name: 'edit_box', args: { box_id: b, sysml: null, uml: { metaclass: 'Actor' } } },
      { name: 'add_box', args: { name: 'Start', uml: { metaclass: 'Pseudostate', kind: 'initial' }, at: { x: 0, y: 300 } } },
      { name: 'add_box', args: { name: 'Go', sysml: { metaclass: 'StartNode' } } },
      { name: 'add_box', args: { name: 'Fork', uml: { metaclass: 'ForkNode' }, sysml: null } },
      { name: 'add_box', args: { name: 'X', uml: { metaclass: 'Pseudostate' } } },
      { name: 'add_box', args: { name: 'X', uml: { metaclass: 'State', kind: 'initial' } } },
      { name: 'edit_box', args: { box_id: s, uml: { metaclass: 'InteractionUse', interaction: 'nope' } } },
      { name: 'edit_box', args: { box_id: s, uml: { metaclass: 'InteractionUse', interaction: 'bad id!' } } },
      { name: 'edit_box', args: { box_id: s, uml: { metaclass: 'Nope', attributes: [{ name: '' }], taggedValues: { '': {} } } } },
      { name: 'edit_box', args: { box_id: s, sysml: { metaclass: 'PartUsage', direction: 'sideways', flows: [{ from: 'a' }] } } },
      { name: 'edit_box', args: { box_id: s, uml: 'Class', sysml: [] } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[9]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_box: uml: A Pseudostate needs its kind, and only a Pseudostate has one.' })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_box: uml: A Pseudostate needs its kind, and only a Pseudostate has one.' })
    expect(said[11]).toEqual({ refused: 'Unknown interaction: nope. Make one with create_interaction.' })
    expect(said[12]).toMatchObject({ refused: expect.stringContaining('uml.interaction: Invalid string: must match pattern /^[A-Za-z0-9_-]+$/') })
    expect(said[13]).toMatchObject({ refused: expect.stringContaining('uml.metaclass: Invalid option: expected one of "Class"|') })
  })

  it('draws and changes relationships that are UML or SysML v2, given whole', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'add_relationship', args: { from: b, to: s, uml: { metaclass: 'Association', source: { multiplicity: '1', role: ' buyer ', navigable: true, aggregation: 'composite' }, target: { multiplicity: '0..*' } } } },
      { name: 'add_relationship', args: { from: s, to: b, label: 'Satisfies', sysml: { metaclass: 'Satisfy' }, uml: null } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', uml: { metaclass: 'Generalization' } } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', uml: { metaclass: 'Generalization' } } },
      { name: 'edit_relationship', args: { relationship_id: 'c2', sysml: { metaclass: 'FlowUsage', item: 'Fuel', sourceChain: 'a.b' }, uml: null } },
      { name: 'edit_relationship', args: { relationship_id: 'c2', sysml: null, label: 'Plain' } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', uml: { metaclass: 'Transition', trigger: 'pay', guard: ' ok ', effect: 'ship' }, sysml: { metaclass: 'Transition', trigger: 'go' } } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
      { name: 'add_relationship', args: { from: b, to: s, uml: { metaclass: 'Nope', source: { aggregation: 'none' } } } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', sysml: { metaclass: 'ConnectionUsage', flows: [{ kind: 'wave' }] } } },
    ])
    expect(said[0]).toMatchObject({ answer: { id: 'c1', uml: { metaclass: 'Association' } } })
    expect(said[3]).toEqual({ answer: { changed: false } })
    expect(said[9]).toMatchObject({ refused: expect.stringContaining('uml.source.aggregation: Invalid option: expected one of "shared"|"composite"') })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool edit_relationship: sysml.flows.0.kind: Invalid option: expected one of "flow"|"message"' })
  })

  it('changes the kind of a box to any metaclass of UML or SysML, refusing one that is none in zod\'s words', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Nope' } } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'box', sysml: { metaclass: 'PartUsage', name: 'x' } } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Pseudostate', kind: 'nope' } } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: 'Class' } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Interaction' } } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ refused: expect.stringContaining('uml.metaclass: Invalid option: expected one of "Class"|') })
    expect(said[1]).toMatchObject({ answer: { id: s, sysml: { metaclass: 'PartUsage' } } })
    expect(said[2]).toMatchObject({ refused: expect.stringContaining('uml.kind: Invalid option: expected one of "initial"|') })
    expect(said[3]).toEqual({ refused: 'Input validation error: Invalid arguments for tool change_box_kind: uml: Invalid input: expected object, received string' })
  })
})
