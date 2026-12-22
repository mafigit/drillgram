// The session in the core against the reference (#119, sessionWorld.ts), slice 3b: flows, sequence
// and timing diagrams with their fragments, a state's regions, SysML views.
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, emptyWorkspace } from '@drillgram/model'
import type { WorkspaceEvent } from '@drillgram/model'
import { core, historyOf, runFamilies, inBoth, shop, ids, handMade, answerOf } from './sessionWorld'
import type { Said } from './sessionWorld'
import { STORY_TOOLS, STORIES, STORY_STARTS } from './sessionFamilies'
import type { Story } from './sessionFamilies'

/**
 * The fewest calls compared per family of slice 3b, a little below what was measured on
 * 2026-12-22 (1000 of 1000 in each, no sequence ends early): never lowered.
 */
const STORY_FLOORS: Record<Story, number> = { flows: 980, interactions: 980, timing: 980, fragments: 980, regions: 980, sysmlViews: 980, storyArguments: 980 }

describe('the session in the core against sessionEditor, slice 3b (#119)', () => {
  it('runs seeded sequences of flows, sequence and timing diagrams, fragments, regions and SysML views, mixed with the slices before, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(STORIES, 1194, 700, STORY_STARTS)
    console.log(`session stories: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session stories answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    const families = Object.keys(STORIES) as Story[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(STORY_FLOORS)) expect(compared.get(family as Story), family).toBeGreaterThan(floor)
    // Each tool of the slice did its work at least once, not only refused; so did create_view, which now makes SysML views and views of interactions.
    expect([...STORY_TOOLS, 'create_view'].filter((tool) => !answered.has(tool)), 'tools never answered').toEqual([])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

describe('each tool of slice 3b by hand, with its refusals (#119)', () => {
  const [shopId, buyerId] = ids()
  const s = shopId!
  const b = buyerId!
  const line: WorkspaceEvent = { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s, label: 'Buys from' } as WorkspaceEvent
  const shopped = historyOf(emptyWorkspace(), [...shop, line]).states.at(-1)!
  const c = shopped.model.connections[0]!.id
  /** The Shop a class with operations, the Buyer one more box that is no lifeline. */
  const classy: WorkspaceEvent[] = [
    ...shop, line,
    { type: 'objectEdited', object: s, name: 'Shop', details: { uml: { metaclass: 'Class', operations: [{ name: 'pay' }, { name: 'ship' }] } } } as WorkspaceEvent,
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Bank', at: { x: 800, y: 0 } } as WorkspaceEvent,
  ]
  const bank = historyOf(emptyWorkspace(), classy).states.at(-1)!.model.objects.find((o) => o.name === 'Bank')!.id
  const idOf = (said: Said[], at: number) => answerOf(said[at])['id'] as string
  const OPEN_FLOW = 'Open a flow first (create_flow, or open_view with its ID): steps belong to flows.'
  const OPEN_SEQUENCE = 'Open a sequence diagram first (create_interaction, or open_view with its ID), or a communication diagram of one: messages and fragments belong to interactions.'

  it('makes flows, adds, edits, moves and deletes their steps and sets their style, refusing a step that cannot be one (J13, J97)', async () => {
    const said = await inBoth(emptyWorkspace(), [...shop, line], [
      { name: 'add_flow_step', args: { relationship_id: c, text: 'Orders' } },
      { name: 'set_flow_style', args: { style: 'sequence' } },
      { name: 'create_flow', args: { name: ' Checkout ' } },
      { name: 'add_flow_step', args: { relationship_id: c, text: ' Places an order ', technology: ' HTTPS ' } },
      { name: 'add_flow_step', args: { relationship_id: c, text: 'Confirms', reverse: true, position: 1 } },
      { name: 'add_flow_step', args: { relationship_id: 'c-nope', text: 'x' } },
      (said) => ({ name: 'edit_flow_step', args: { step_id: idOf(said, 3), technology: '' } }),
      (said) => ({ name: 'edit_flow_step', args: { step_id: idOf(said, 3), text: ' Orders ', reverse: true } }),
      (said) => ({ name: 'edit_flow_step', args: { step_id: idOf(said, 3) } }),
      { name: 'edit_flow_step', args: { step_id: 's-nope', text: 'x' } },
      (said) => ({ name: 'move_flow_step', args: { step_id: idOf(said, 3), position: 1 } }),
      (said) => ({ name: 'move_flow_step', args: { step_id: idOf(said, 3), position: 99 } }),
      { name: 'move_flow_step', args: { step_id: 's-nope', position: 1 } },
      { name: 'set_flow_style', args: { style: 'sequence' } },
      { name: 'set_flow_style', args: { style: 'sequence' } },
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'delete_flow_step', args: { step_id: idOf(said, 4) } }),
      (said) => ({ name: 'delete_flow_step', args: { step_id: idOf(said, 4) } }),
      { name: 'create_flow', args: { name: 'Inside', inside_box_id: s } },
      { name: 'add_flow_step', args: { relationship_id: c, text: 'Buys' } },
      { name: 'create_flow', args: { name: 'X', inside_box_id: 'nobody' } },
      { name: 'create_flow', args: { name: '' } },
      { name: 'add_flow_step', args: { relationship_id: c, text: '', position: 0 } },
      { name: 'set_flow_style', args: { style: 'nope' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: OPEN_FLOW })
    expect(said[1]).toEqual({ refused: OPEN_FLOW })
    expect(said[2]).toMatchObject({ answer: { name: 'Checkout', kind: 'flow', style: 'collaboration' } })
    expect(said[3]).toMatchObject({ answer: { number: 1, relationship_id: c, from: b, to: s, text: 'Places an order', technology: 'HTTPS' } })
    expect(said[4]).toMatchObject({ answer: { number: 1, from: s, to: b, reverse: true } })
    expect(said[5]).toEqual({ refused: 'Unknown relationship: c-nope.' })
    expect(said[9]).toEqual({ refused: 'Unknown step on this flow: s-nope.' })
    expect(said[14]).toEqual({ answer: expect.objectContaining({ view: expect.objectContaining({ style: 'sequence' }) }) })
    expect(said[16]).toEqual({ answer: { changed: true } })
    expect(said[17]).toEqual({ refused: `Unknown step on this flow: ${idOf(said, 4)}.` })
    expect(said[19]).toEqual({ refused: 'That relationship cannot be a step here: on a flow inside a box, neither end may be that box or a box around it.' })
    expect(said[20]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[21]).toEqual({ refused: 'Input validation error: Invalid arguments for tool create_flow: name: Too small: expected string to have >=1 characters' })
    expect(said[22]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_flow_step: text: Too small: expected string to have >=1 characters, position: Too small: expected number to be >=1' })
  })

  it('makes sequence diagrams and adds, edits, moves and deletes their messages, calling the operations of the receiver\'s class (J107)', async () => {
    const said = await inBoth(emptyWorkspace(), classy, [
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'order()' } },
      { name: 'create_interaction', args: { name: ' Checkout ', lifeline_box_ids: [b, s] } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: ' order() ' } },
      { name: 'add_message', args: { from: s, to: b, kind: 'reply', text: 'ok', position: 1 } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'pay', operation: ' pay ', relationship_id: c } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'x', operation: 'nope' } },
      { name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'x', operation: 'pay' } },
      { name: 'add_message', args: { from: b, to: 'nobody', kind: 'async', text: 'x' } },
      { name: 'add_message', args: { from: b, to: s, kind: 'async', text: 'x', relationship_id: 'c-nope' } },
      { name: 'add_message', args: { from: b, to: s, kind: 'async', text: 'x', fragment_id: 'f-nope' } },
      { name: 'add_message', args: { from: b, to: s, kind: 'async', text: 'x', operand: 1 } },
      { name: 'add_message', args: { from: b, to: bank, kind: 'create', text: 'new' } },
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2), text: 'Orders', kind: 'async', operation: 'ship' } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 4), operation: '', relationship_id: '' } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2), from: 'nobody' } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2), operation: 'nope' } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2), relationship_id: 'c-nope' } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2), to: b, from: s } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2) } }),
      { name: 'edit_message', args: { message_id: 'm-nope', text: 'x' } },
      (said) => ({ name: 'move_message', args: { message_id: idOf(said, 2), position: 1 } }),
      (said) => ({ name: 'move_message', args: { message_id: idOf(said, 2), position: 99 } }),
      { name: 'move_message', args: { message_id: 'm-nope', position: 1 } },
      (said) => ({ name: 'delete_message', args: { message_id: idOf(said, 3) } }),
      (said) => ({ name: 'delete_message', args: { message_id: idOf(said, 3) } }),
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'create_view', args: { name: ' Who talks ', interaction_id: answerOf(said[1])['interaction_id'] } }),
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'shipped' } }),
      { name: 'create_view', args: { name: 'Talk', interaction_id: 'nope' } },
      { name: 'create_view', args: { name: 'Talk', notation: 'umlTiming' } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_interaction', args: { name: 'In the shop', inside_box_id: s, notation: 'sysmlSequence' } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_interaction', args: { name: 'Plain', notation: 'umlSequence' } },
      { name: 'create_interaction', args: { name: 'X', lifeline_box_ids: ['nobody'] } },
      { name: 'create_interaction', args: { name: 'X', inside_box_id: 'nobody' } },
      { name: 'create_interaction', args: { name: 'X', notation: 'umlTiming', lifeline_box_ids: [s, s] } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: OPEN_SEQUENCE })
    expect(said[1]).toMatchObject({ answer: { name: 'Checkout', kind: 'interaction', interaction_id: expect.any(String) } })
    expect(said[2]).toMatchObject({ answer: { number: 1, kind: 'sync', from: b, to: s, text: 'order()' } })
    expect(said[3]).toMatchObject({ answer: { number: 1, kind: 'reply', from: s, to: b } })
    expect(said[4]).toMatchObject({ answer: { operation: 'pay', relationship_id: c } })
    expect(said[5]).toEqual({ refused: `Box ${s} has no operation nope: its operations are pay, ship.` })
    expect(said[6]).toEqual({ refused: `Box ${b} has no operation pay: give it a UML class with operations first (edit_box uml).` })
    expect(said[7]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[8]).toEqual({ refused: 'Unknown relationship: c-nope.' })
    expect(said[9]).toEqual({ refused: 'Unknown fragment on this sequence diagram: f-nope.' })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_message: Supply operand with fragment_id.' })
    expect(said[17]).toMatchObject({ answer: { from: s, to: b } })
    expect(said[19]).toEqual({ refused: 'Unknown message on this sequence diagram: m-nope.' })
    expect(said[24]).toEqual({ refused: `Unknown message on this sequence diagram: ${idOf(said, 3)}.` })
    expect(said[26]).toMatchObject({ answer: { name: 'Who talks', kind: 'interaction', notation: 'umlCommunication' } })
    expect(said[29]).toMatchObject({ refused: expect.stringContaining('Unknown interaction: nope. The interactions are ') })
    expect(said[30]).toEqual({ refused: 'Input validation error: Invalid arguments for tool create_view: Supply notation with interaction_id.' })
    expect(said[35]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('puts combined fragments around messages, refs naming interactions, edits and deletes them (J107, J116)', async () => {
    const messages = (said: Said[]) => ((answerOf(said[4])['interaction'] as { messages: { id: string }[] }).messages).map((m) => m.id)
    const fragmentAt = (said: Said[], at: number) => idOf(said, at)
    const said = await inBoth(emptyWorkspace(), classy, [
      { name: 'create_interaction', args: { name: 'Checkout', lifeline_box_ids: [b, s] } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'order()' } },
      { name: 'add_message', args: { from: s, to: b, kind: 'reply', text: 'ok' } },
      { name: 'add_message', args: { from: b, to: s, kind: 'async', text: 'pay' } },
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'add_fragment', args: { operator: 'alt', operands: [{ guard: ' paid ', message_ids: [messages(said)[0]] }, { guard: 'else', message_ids: [messages(said)[1]] }] } }),
      (said) => ({ name: 'add_fragment', args: { operator: 'loop', operands: [{ message_ids: [messages(said)[2]] }], covers: [b] } }),
      { name: 'add_fragment', args: { operator: 'opt', operands: [{ message_ids: ['m-nope'] }] } },
      (said) => ({ name: 'add_fragment', args: { operator: 'opt', operands: [{ message_ids: [messages(said)[0]] }, { message_ids: [messages(said)[0]] }] } }),
      { name: 'add_fragment', args: { operator: 'opt', operands: [{ message_ids: [] }], covers: ['nobody'] } },
      { name: 'add_fragment', args: { operator: 'opt', operands: [{ message_ids: [] }] } },
      { name: 'add_fragment', args: { operator: 'ref', text: ' Pay ' } },
      { name: 'add_fragment', args: { operator: 'ref', text: 'Pay', interaction_id: 'nope' } },
      (said) => ({ name: 'add_fragment', args: { operator: 'ref', text: 'Checkout', interaction_id: answerOf(said[0])['interaction_id'], covers: [s] } }),
      { name: 'add_fragment', args: { operator: 'ref' } },
      { name: 'add_fragment', args: { operator: 'alt' } },
      (said) => ({ name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'refund', fragment_id: fragmentAt(said, 5), operand: 2 } }),
      (said) => ({ name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'x', fragment_id: fragmentAt(said, 5), operand: 3 } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 5), guards: ['', ' otherwise '] } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 5), guards: ['x'] } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 5), operator: 'ref' } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 5), interaction_id: 'nope' } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 5), interaction_id: answerOf(said[0])['interaction_id'] } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 11), interaction_id: answerOf(said[0])['interaction_id'], text: 'Again' } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 13), interaction_id: '' } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 6), operator: 'par', covers: [b, s] } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 6) } }),
      { name: 'edit_fragment', args: { fragment_id: 'f-nope', text: 'x' } },
      (said) => ({ name: 'move_message', args: { message_id: messages(said)[2], position: 1 } }),
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'delete_fragment', args: { fragment_id: fragmentAt(said, 5) } }),
      (said) => ({ name: 'delete_fragment', args: { fragment_id: fragmentAt(said, 5) } }),
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[5]).toMatchObject({ answer: { operator: 'alt', operands: [{ guard: 'paid' }, { guard: 'else' }] } })
    expect(said[7]).toEqual({ refused: 'Unknown message on this sequence diagram: m-nope.' })
    expect(said[8]).toEqual({ refused: 'Name each message in one operand only.' })
    expect(said[9]).toEqual({ refused: 'Box nobody is no lifeline here.' })
    expect(said[12]).toMatchObject({ refused: expect.stringContaining('Unknown interaction: nope.') })
    expect(said[14]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_fragment: A ref names the interaction it refers to in text.' })
    expect(said[15]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_fragment: A ref has text and no operands; every other operator has operands.' })
    expect(said[17]).toEqual({ refused: `Fragment ${fragmentAt(said, 5)} has 2 operands.` })
    expect(said[19]).toEqual({ refused: 'Give a guard for each of its 2 operands, in order.' })
    expect(said[20]).toEqual({ refused: 'A ref stays a ref, and nothing else becomes one: delete_fragment and add_fragment instead.' })
    expect(said[22]).toEqual({ refused: 'Only a ref names an interaction.' })
    expect(said[27]).toEqual({ refused: 'Unknown fragment on this sequence diagram: f-nope.' })
    expect(said[31]).toEqual({ refused: `Unknown fragment on this sequence diagram: ${fragmentAt(said, 5)}.` })
  })

  it('draws a timing diagram of an interaction: state changes, constraints, bands and messages at a time (J115)', async () => {
    const interaction = (said: Said[]) => answerOf(said[0])['interaction_id'] as string
    const said = await inBoth(emptyWorkspace(), classy, [
      { name: 'create_interaction', args: { name: 'Checkout', lifeline_box_ids: [b, s] } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'order()' } },
      (said) => ({ name: 'create_view', args: { name: ' Over time ', interaction_id: interaction(said), notation: 'umlTiming' } }),
      { name: 'add_state_change', args: { lifeline_id: b, at: 0, state: ' Idle ' } },
      { name: 'add_state_change', args: { lifeline_id: b, at: 5, state: 'Busy' } },
      { name: 'add_state_change', args: { lifeline_id: b, at: 5, state: 'Busy' } },
      { name: 'add_state_change', args: { lifeline_id: b, at: 5, state: 'Waiting' } },
      { name: 'add_state_change', args: { lifeline_id: 'nobody', at: 1, state: 'x' } },
      { name: 'add_state_change', args: { lifeline_id: bank, at: 1, state: 'x' } },
      { name: 'add_state_change', args: { lifeline_id: b, at: -1, state: 'x' } },
      (said) => ({ name: 'edit_state_change', args: { state_change_id: idOf(said, 4), at: 0 } }),
      (said) => ({ name: 'edit_state_change', args: { state_change_id: idOf(said, 4), at: 7.5 } }),
      (said) => ({ name: 'edit_state_change', args: { state_change_id: idOf(said, 4), state: 'Waiting' } }),
      (said) => ({ name: 'edit_state_change', args: { state_change_id: idOf(said, 4), state: ' Done ', at: 7.5 } }),
      { name: 'edit_state_change', args: { state_change_id: 'sc-nope', at: 1 } },
      (said) => ({ name: 'delete_state_change', args: { state_change_id: idOf(said, 3) } }),
      (said) => ({ name: 'delete_state_change', args: { state_change_id: idOf(said, 3) } }),
      { name: 'add_time_constraint', args: { lifeline_id: b, from: 0, to: 5, text: ' {t..t+3} ' } },
      { name: 'add_time_constraint', args: { lifeline_id: b, from: 5, to: 1, text: 'x' } },
      { name: 'add_time_constraint', args: { lifeline_id: s, from: 2, text: '{2}' } },
      { name: 'add_time_constraint', args: { lifeline_id: bank, from: 2, text: '{2}' } },
      (said) => ({ name: 'delete_time_constraint', args: { constraint_id: idOf(said, 17) } }),
      (said) => ({ name: 'delete_time_constraint', args: { constraint_id: idOf(said, 17) } }),
      { name: 'set_timeline', args: { lifeline_id: s, style: 'value' } },
      { name: 'set_timeline', args: { lifeline_id: s, style: 'value' } },
      { name: 'set_timeline', args: { lifeline_id: bank, style: 'state' } },
      { name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'shipped', at: 3 } },
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 26), at: 4.5 } }),
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'add_state_change', args: { lifeline_id: b, at: 1, state: 'x' } },
      { name: 'delete_time_constraint', args: { constraint_id: 'tc-nope' } },
      { name: 'set_timeline', args: { lifeline_id: b, style: 'value' } },
      (said) => ({ name: 'create_view', args: { name: 'From the Overview', interaction_id: interaction(said), notation: 'umlTiming' } }),
      { name: 'read_diagram', args: {} },
      { name: 'delete_time_constraint', args: { constraint_id: 'tc-nope' } },
      { name: 'read_history', args: {} },
    ])
    expect(said[2]).toMatchObject({ answer: { name: 'Over time', kind: 'interaction', notation: 'umlTiming' } })
    expect(said[3]).toEqual({ answer: { id: expect.any(String), lifeline_id: b, at: 0, state: 'Idle' } })
    expect(said[5]).toEqual(said[4])
    expect(said[7]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[8]).toEqual({ refused: `Box ${bank} is no lifeline here: add_message with it, or place_box, makes it one.` })
    expect(said[9]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_state_change: at: Too small: expected number to be >=0' })
    expect(said[10]).toEqual({ refused: `Box ${b} already changes its state at 0: edit or delete that state change.` })
    expect(said[14]).toEqual({ refused: 'Unknown state change here: sc-nope. read_diagram lists the state_changes.' })
    expect(said[18]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_time_constraint: to is not before from.' })
    expect(said[22]).toEqual({ refused: `Unknown constraint here: ${idOf(said, 17)}. read_diagram lists the time_constraints.` })
    expect(said[23]).toEqual({ answer: { lifeline_id: s, style: 'value' } })
    expect(said[30]).toEqual({ refused: OPEN_SEQUENCE })
  })

  it('adds regions to a composite state, around its own states on the view inside it (J105)', async () => {
    const composite: WorkspaceEvent[] = [
      ...shop,
      { type: 'objectAdded', view: `inside-${s}`, kind: 'box', name: 'Waiting', at: { x: 0, y: 0 } } as WorkspaceEvent,
      { type: 'objectAdded', view: `inside-${s}`, kind: 'box', name: 'Paid', at: { x: 400, y: 0 } } as WorkspaceEvent,
      { type: 'objectAdded', view: `inside-${s}`, kind: 'box', name: 'Shipped', at: { x: 800, y: 0 } } as WorkspaceEvent,
    ]
    const inner = historyOf(emptyWorkspace(), composite).states.at(-1)!.model.objects.filter((o) => o.parent === s).map((o) => o.id)
    const said = await inBoth(emptyWorkspace(), composite, [
      { name: 'add_region', args: { box_id: s, box_ids: [inner[0]] } },
      { name: 'add_region', args: { box_id: s, name: ' Right ', box_ids: [inner[1], inner[2]] } },
      { name: 'add_region', args: { box_id: s, box_ids: [b] } },
      { name: 'add_region', args: { box_id: b, box_ids: [s] } },
      { name: 'add_region', args: { box_id: 'nobody', box_ids: [inner[0]] } },
      { name: 'add_region', args: { box_id: s, box_ids: [] } },
      { name: 'add_region', args: { box_id: s, name: '', box_ids: [inner[0], inner[0]] } },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'read_diagram', args: {} },
      { name: 'add_region', args: { box_id: s, name: 'Again', box_ids: [inner[0]] } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { id: expect.any(String), name: 'Region 1', members: [inner[0]] } })
    expect(said[1]).toMatchObject({ answer: { name: 'Right', members: [inner[1], inner[2]] } })
    const holds = 'A region holds states inside the box, on the view inside it: add them there first (open_view with inside_box_id).'
    expect(said[2]).toEqual({ refused: holds })
    expect(said[3]).toEqual({ refused: holds })
    expect(said[4]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[5]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_region: box_ids: Too small: expected array to have >=1 items' })
  })

  it('makes SysML v2 views exposing boxes and moves them into boxes; a view of an interaction; refuses in the reference\'s words (SysML 8/10)', async () => {
    const noted: WorkspaceEvent[] = [...shop, line, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Note', details: { shape: 'stickyNote', description: 'Note' }, at: { x: 0, y: 400 } } as WorkspaceEvent]
    const note = historyOf(emptyWorkspace(), noted).states.at(-1)!.model.objects.find((o) => o.shape === 'stickyNote')!.id
    const said = await inBoth(emptyWorkspace(), noted, [
      { name: 'create_view', args: { name: ' Structure ', sysml: { expose: [s, b] } } },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Defs', copy: true, sysml: { metaclass: 'ViewDefinition', type: ' Base ', render: 'Views::asTreeDiagram', doc: ' About ', aliases: ['A for B'], viewpoints: ['satisfy requirement s : S;'], filters: [] } } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Empty', sysml: {} } },
      { name: 'create_view', args: { name: 'S', sysml: { expose: ['nobody'] } } },
      { name: 'create_view', args: { name: 'S', sysml: { metaclass: 'Nope' } } },
      { name: 'create_view', args: { name: 'S', sysml: { doc: null, expose: [s, s] } } },
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: s } }),
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: s } }),
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: '' } }),
      { name: 'create_view', args: { view_id: ROOT_VIEW_ID, inside_box_id: s } },
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: 'nobody' } }),
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: note } }),
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), name: 'Both' } }),
      { name: 'create_view', args: { view_id: 'nowhere', inside_box_id: '' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { name: 'Structure', kind: 'view', sysml: { metaclass: 'ViewUsage' } } })
    expect(said[6]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[7]).toMatchObject({ refused: expect.stringContaining('sysml.metaclass: Invalid option: expected one of "ViewUsage"|"ViewDefinition"') })
    expect(said[8]).toEqual({ refused: 'Input validation error: Invalid arguments for tool create_view: sysml.expose: Use each ID once.' })
    expect(said[9]).toMatchObject({ answer: { changed: true, scope: s } })
    expect(said[10]).toMatchObject({ answer: { changed: false, scope: s } })
    expect(said[12]).toEqual({ refused: 'landscape is no SysML view: create_view with a name and sysml makes one.' })
    expect(said[13]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[14]).toMatchObject({ refused: expect.stringContaining('cannot move there: only an added SysML view moves, into a box that is no port or sticky note.') })
    expect(said[15]).toEqual({ refused: 'Input validation error: Invalid arguments for tool create_view: Supply view_id with sysml or inside_box_id alone: it changes that SysML view.' })
  })

  it('takes the first operand when none is named, refuses an empty operation, and takes only lifelines and own states where they belong', async () => {
    const said = await inBoth(emptyWorkspace(), classy, [
      { name: 'create_interaction', args: { name: 'Checkout', lifeline_box_ids: [b, s] } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'order()' } },
      { name: 'add_message', args: { from: s, to: b, kind: 'reply', text: 'ok' } },
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'add_fragment', args: { operator: 'alt', operands: [{ message_ids: [idOf(said, 1)] }, { message_ids: [idOf(said, 2)] }] } }),
      (said) => ({ name: 'add_message', args: { from: b, to: s, kind: 'async', text: 'more', fragment_id: idOf(said, 4) } }),
      { name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'plain', operation: '' } },
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 1), to: bank } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 1), from: bank } }),
      { name: 'read_history', args: {} },
    ])
    expect(said[5]).toMatchObject({ answer: { text: 'more', fragment_id: idOf(said, 4), operand: 1 } })
    expect(said[6]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_message: operation: Too small: expected string to have >=1 characters' })
    const lifeline = `Box ${bank} is no lifeline here: add_message with it, or place_box, makes it one.`
    expect(said[7]).toEqual({ refused: lifeline })
    expect(said[8]).toEqual({ refused: lifeline })

    // On the view inside the Shop: the Buyer placed there, no state of the Shop's, and Deep, a state
    // inside the state Waiting placed there too: inside the Shop, but no state of its own.
    const waitingAdded: WorkspaceEvent[] = [...shop, { type: 'objectAdded', view: `inside-${s}`, kind: 'box', name: 'Waiting', at: { x: 0, y: 0 } } as WorkspaceEvent]
    const waiting = historyOf(emptyWorkspace(), waitingAdded).states.at(-1)!.model.objects.find((o) => o.name === 'Waiting')!.id
    const deepAdded: WorkspaceEvent[] = [...waitingAdded, { type: 'objectAdded', view: `inside-${waiting}`, kind: 'box', name: 'Deep', at: { x: 0, y: 0 } } as WorkspaceEvent]
    const deep = historyOf(emptyWorkspace(), deepAdded).states.at(-1)!.model.objects.find((o) => o.name === 'Deep')!.id
    const placed: WorkspaceEvent[] = [
      ...deepAdded,
      { type: 'objectPlaced', view: `inside-${s}`, object: b, at: { x: 400, y: 0 } } as WorkspaceEvent,
      { type: 'objectPlaced', view: `inside-${s}`, object: deep, at: { x: 800, y: 0 } } as WorkspaceEvent,
    ]
    const there = historyOf(emptyWorkspace(), placed).states.at(-1)!
    expect(Object.keys(there.views.find((v) => v.id === `inside-${s}`)!.positions)).toEqual([waiting, b, deep])
    const regions = await inBoth(emptyWorkspace(), placed, [
      { name: 'add_region', args: { box_id: s, box_ids: [waiting, b] } },
      { name: 'add_region', args: { box_id: s, box_ids: [waiting, deep] } },
      { name: 'add_region', args: { box_id: s, box_ids: [deep] } },
      { name: 'add_region', args: { box_id: s, box_ids: [waiting] } },
      { name: 'read_history', args: {} },
    ])
    const holds = 'A region holds states inside the box, on the view inside it: add them there first (open_view with inside_box_id).'
    expect(regions.slice(0, 3)).toEqual([{ refused: holds }, { refused: holds }, { refused: holds }])
    expect(regions[3]).toMatchObject({ answer: { name: 'Region 1', members: [waiting] } })
  })

  it('says the boxes of a SysML view in the order of Object.keys, and takes a long doc up to its limit', async () => {
    const ws = handMade([{ id: 'b', kind: 'box', name: 'B' }, { id: '10', kind: 'box', name: 'Ten' }, { id: '2', kind: 'box', name: 'Two' }])
    const said = await inBoth(ws, [], [
      { name: 'create_view', args: { name: 'Numbered', sysml: { expose: ['b', '10', '2'] } } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: 'b' } }),
      { name: 'create_view', args: { name: 'Long', sysml: { doc: 'x'.repeat(20_000) } } },
      { name: 'create_view', args: { name: 'Longer', sysml: { doc: 'x'.repeat(20_001) } } },
      { name: 'read_history', args: {} },
    ])
    // The view moved into b shows what is in b no more: b itself is off it.
    expect(said[2]).toMatchObject({ answer: { changed: true, scope: 'b', boxes: ['2', '10'] } })
    expect(said[3]).toMatchObject({ answer: { name: 'Long', sysml: { doc: 'x'.repeat(20_000) } } })
    expect(said[4]).toMatchObject({ refused: expect.stringContaining('sysml.doc: Too big') })
  })
})
