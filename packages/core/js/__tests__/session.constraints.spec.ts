// The session in the core against the reference (#119, sessionWorld.ts), slice 3d: OCL constraints
// written, changed and checked, by their own tools and by `check_diagram`.
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, startHistory } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { canonical, firstDifference } from '../canonical'
import { clientCounting } from './coreMeasure'
import { broken, maker, recordedOcl, vocabulary, written } from './oclTexts'
import { drawnFor, picker } from './byName'
import { chainOf } from './corpus'
import { core, measured, AT, bothOf, coreSaid, historyOf, pick, runFamilies, inBoth, shop, ids, handMade, coreUnported, answerOf, CONSTRAINT_TOOLS, countUp } from './sessionWorld'
import type { FamilyOf, Prepare } from './sessionWorld'
import { around, ABOUT_STARTS, storyOf, OCL_RULES, checkedOf } from './sessionFamilies'

/** What a check of the session said, counted: by outcome, and every key a result, a call or a check had. */
interface Checked {
  outcomes: Record<string, number>
  keys: Record<string, number>
  parses: Record<string, number>
}
const checkedNow = (): Checked => ({ outcomes: {}, keys: {}, parses: {} })
const countIn = (of: Record<string, number>, key: string) => (of[key] = (of[key] ?? 0) + 1)
function sawConstraints(into: Checked) {
  return (name: string, answer: Record<string, unknown>) => {
    if (name === 'check_constraints') {
      for (const check of answer['constraints'] as Record<string, unknown>[]) {
        for (const key of Object.keys(check)) countIn(into.keys, key)
        for (const key of Object.keys((check['context'] ?? {}) as object)) countIn(into.keys, `context.${key}`)
        for (const result of check['results'] as Record<string, unknown>[]) {
          countIn(into.outcomes, String(result['outcome']))
          for (const key of Object.keys(result)) countIn(into.keys, `result.${key}`)
          for (const key of Object.keys((result['call'] ?? {}) as object)) countIn(into.keys, `call.${key}`)
        }
      }
    } else if ('parses' in answer) countIn(into.parses, String(answer['parses']))
  }
}

const recordedConstraints = recordedOcl()
/** The workspaces the model's own tests check, each a start: classes, objects with slots, profiles, sequence diagrams. */
const CHECKED = recordedConstraints.flatMap((one) => one.workspaces.map((base) => chainOf(one.file, base)))
const recordedText = picker([...new Set(recordedConstraints.filter((one) => one.workspaces.length > 0).flatMap((one) => one.documents))].filter((text) => text.length < 1500))

/** An OCL text for a constraint: one of the model's tests, one made from the grammar with the workspace's names, or one of these broken. */
function specificationOf(random: () => number, ws: Workspace): string {
  const roll = random()
  if (roll < 0.35) return recordedText(random)
  const make = maker(random, vocabulary(ws), random() < 0.3)
  if (roll < 0.75) return written(random, make.document(1 + Math.floor(random() * 3)))
  if (roll < 0.87) return broken(random, make.document(2))
  return pick(random, ['inv: self.age >= 0', '  inv padded: true  ', 'inv: (', '', '   ', 'x'.repeat(5001), '-- only a comment', "inv 𝒳: true", 'inv a: true\ninv b: false', 'def: twice : Integer = 2', 'context Nobody inv: true', "inv: 'Straße'.toUpper() = 'STRASSE'"])
}

const constraintsFamily: FamilyOf = (random, ws, open) => {
  const { view, box } = around(random, ws, open)
  const notes = ws.model.objects.filter((o) => o.uml?.metaclass === 'Constraint').map((o) => o.id)
  const note = () => (notes.length > 0 && random() < 0.92 ? pick(random, notes) : box())
  const lines = ws.model.connections.map((c) => c.id)
  const roll = random()
  if (roll < 0.22) {
    const args: Record<string, unknown> = { specification: specificationOf(random, ws) }
    if (random() < 0.25) args['name'] = pick(random, ['Adult', '  Padded  ', '', 'x'.repeat(201), 'Ümlaut 𝒳'])
    const where = random()
    if (where < 0.65) args['box_id'] = box()
    else if (where < 0.95) args['relationship_id'] = view.connections.length > 0 && random() < 0.8 ? pick(random, view.connections) : pick(random, [...lines, 'c-nope'])
    else if (where < 0.98) Object.assign(args, { box_id: box(), relationship_id: 'c-nope' })
    return { name: 'add_constraint', args }
  }
  if (roll < 0.4) {
    const args: Record<string, unknown> = { constraint_id: note() }
    if (random() < 0.85) args['specification'] = specificationOf(random, ws)
    if (random() < 0.3) args['name'] = pick(random, ['Adult', '  Padded  ', '', 'Again'])
    return { name: 'edit_constraint', args }
  }
  if (roll < 0.7) return { name: 'check_constraints', args: random() < 0.65 ? {} : { constraint_id: note() } }
  // What the constraints are about, changed by the slices before.
  if (roll < 0.78) {
    const objects = ws.model.objects.filter((o) => (o.uml?.slots?.length ?? 0) > 0 || (o.uml?.attributes?.length ?? 0) > 0 || (o.uml?.operations?.length ?? 0) > 0)
    if (objects.length === 0) return { name: 'check_constraints', args: {} }
    const one = pick(random, objects)
    const uml = structuredClone(one.uml!) as NonNullable<typeof one.uml>
    if (uml.slots?.length) pick(random, uml.slots).value = pick(random, ['0', '-1', '30', '"Ann"', 'true', '1.5', 'x', '70'])
    else if (uml.attributes?.length) Object.assign(pick(random, uml.attributes), random() < 0.6 ? { type: pick(random, ['Integer', 'String', 'Real', 'Boolean']) } : { name: 'renamed' })
    else uml.operations = uml.operations!.slice(1)
    return { name: 'edit_box', args: { box_id: one.id, uml } }
  }
  if (roll < 0.86) {
    const { interactions, sequences, messages, fragment } = storyOf(random, ws, open)
    if (interactions.length === 0) return { name: 'read_diagram', args: {} }
    if (messages.length === 0 && sequences.length > 0) return { name: 'open_view', args: { view_id: pick(random, sequences) } }
    if (messages.length > 0 && random() < 0.6) return { name: 'edit_message', args: { message_id: pick(random, messages), text: pick(random, ['withdraw(30)', 'withdraw: 70', 'pay()', 'ship(1, 2)', 'balance']) } }
    if (messages.length > 0 && random() < 0.7) return { name: 'delete_message', args: { message_id: pick(random, messages) } }
    return { name: 'delete_fragment', args: { fragment_id: fragment() } }
  }
  if (roll < 0.88) return { name: 'delete_constraint', args: { constraint_id: note() } }
  if (roll < 0.9) return { name: 'delete_boxes', args: { box_ids: [box()] } }
  if (roll < 0.95) return { name: 'open_view', args: random() < 0.6 ? { view_id: pick(random, ws.views).id } : { inside_box_id: box() } }
  return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
}

/** The families of slice 3d: on the workspaces the model's tests check, on the corpus's histories, and their arguments. */
const CONSTRAINTS = {
  checkedModels: constraintsFamily,
  checkedCorpus: constraintsFamily,
  constraintArguments: (random, ws) => {
    const odd = [undefined, null, '', ' ', 'x'.repeat(201), 'x'.repeat(501), 'x'.repeat(5001), 5, -1, true, [], ['a'], {}, { x: 1 }]
    const name = pick(random, [...CONSTRAINT_TOOLS, ...CONSTRAINT_TOOLS, 'Add_constraint', 'check_constraint'])
    const keys = ['box_id', 'relationship_id', 'constraint_id', 'specification', 'name', 'extra']
    const ids = [...ws.model.objects.map((o) => o.id), ...ws.model.connections.map((c) => c.id)]
    const args: Record<string, unknown> = {}
    for (const key of keys) {
      if (random() < 0.4) args[key] = random() < 0.6 ? pick(random, key.endsWith('_id') && ids.length > 0 ? ids : ['inv: true', 'inv: self.size > 0', ' inv x: 1 = 1 ', 'inv: (']) : pick(random, odd)
    }
    return { name, args: random() < 0.05 ? pick(random, odd) : args }
  },
} satisfies Record<string, FamilyOf>
type Constraints = keyof typeof CONSTRAINTS

const CONSTRAINT_STARTS: Partial<Record<Constraints, Prepare>> = {
  checkedCorpus: (random, ws) => [...ABOUT_STARTS.stereotypes!(random, ws), ...ABOUT_STARTS.constraints!(random, ws)],
  constraintArguments: (random, ws) => ABOUT_STARTS.constraints!(random, ws),
}

/**
 * The fewest calls compared per family of slice 3d, a little below what was measured on 2026-12-22
 * (4988 of 5000 and more: two sequences end early), and the fewest results by outcome in the answers
 * compared (holds 2261, breaks 545, undecided 2418) and texts written that parse or do not, with room
 * for what every new workspace the model's tests check moves in the draws: never lowered.
 */
const CONSTRAINT_FLOORS: Record<Constraints, number> = { checkedModels: 4960, checkedCorpus: 4960, constraintArguments: 4960 }
const OUTCOME_FLOORS = { holds: 1880, breaks: 700, undecided: 1450 }
const PARSE_FLOORS = { true: 1000, false: 300 }

describe('the session in the core against sessionEditor, slice 3d (#119)', () => {
  it('runs seeded sequences that write, change and check OCL constraints, mixed with the slices before, as the reference does', async () => {
    const checked = checkedNow()
    const { compared, answered, unported, report } = await runFamilies(CONSTRAINTS, 1196, 1500, CONSTRAINT_STARTS, { bases: { checkedModels: CHECKED }, saw: sawConstraints(checked) })
    console.log(`session constraints: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session constraints answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}; ${JSON.stringify(checked)}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(CONSTRAINT_FLOORS)) expect(compared.get(family as Constraints), family).toBeGreaterThan(floor)
    for (const [outcome, floor] of Object.entries(OUTCOME_FLOORS)) expect(checked.outcomes[outcome], outcome).toBeGreaterThan(floor)
    for (const [parses, floor] of Object.entries(PARSE_FLOORS)) expect(checked.parses[parses], `parses: ${parses}`).toBeGreaterThan(floor)
    // Each tool of the slice did its work at least once, not only refused.
    expect(CONSTRAINT_TOOLS.filter((tool) => !answered.has(tool)), 'tools never answered').toEqual([])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

describe('each tool of slice 3d by hand, with its refusals (#119)', () => {
  const [shopId, buyerId] = ids()
  const s = shopId!
  const b = buyerId!
  const line = { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s } as WorkspaceEvent
  const start = () => historyOf(emptyWorkspace(), [...shop, line]).states.at(-1)!
  const NOT_A_CONSTRAINT = (id: string) => ({ refused: `Box ${id} is no constraint. read_diagram lists the boxes with uml metaclass Constraint.` })
  const invalid = (tool: string, said: string) => ({ refused: `Input validation error: Invalid arguments for tool ${tool}: ${said}` })

  it('adds a constraint to a box and to a relationship, saying whether its OCL parses, and refuses what it cannot be on (UML 10/15, #42)', async () => {
    const base = start()
    const c = base.model.connections[0]!.id
    const noted = applyEvent(base, { type: 'constraintAdded', view: ROOT_VIEW_ID, object: s, specification: 'inv: true' } as WorkspaceEvent)
    const note = noted.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!.id
    const said = await inBoth(noted, [], [
      { name: 'add_constraint', args: { box_id: s, specification: '  inv adult: self.age >= 18  ' } },
      { name: 'add_constraint', args: { relationship_id: c, specification: 'inv: self.memberEnd->size() = 2', name: '  Two ends  ' } },
      { name: 'add_constraint', args: { box_id: b, specification: 'inv: (1 +\n  2' } },
      { name: 'add_constraint', args: { box_id: 'nobody', specification: 'inv: true' } },
      { name: 'add_constraint', args: { box_id: note, specification: 'inv: true' } },
      { name: 'add_constraint', args: { relationship_id: 'c-nope', specification: 'inv: true' } },
      { name: 'add_constraint', args: { box_id: s, relationship_id: c, specification: 'inv: true' } },
      { name: 'add_constraint', args: { specification: 'inv: true' } },
      { name: 'add_constraint', args: { box_id: s, specification: '   ' } },
      { name: 'add_constraint', args: { box_id: s, specification: 'x'.repeat(5001) } },
      { name: 'add_constraint', args: { box_id: s } },
      { name: 'add_constraint', args: { box_id: s, specification: 'inv: true', name: '' } },
      { name: 'add_constraint', args: { box_id: s, specification: `inv: '${'𝒳'.repeat(4992)}'` } },
      { name: 'read_history', args: {} },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_constraint', args: { relationship_id: c, specification: 'inv: true' } },
      { name: 'add_constraint', args: { box_id: s, specification: 'inv: true' } },
    ])
    expect(answerOf(said[0])).toEqual({ changed: true, id: expect.any(String), name: 'adult', box_id: s, specification: 'inv adult: self.age >= 18', parses: true })
    expect(answerOf(said[1])).toEqual({ changed: true, id: expect.any(String), name: 'Two ends', relationship_id: c, specification: 'inv: self.memberEnd->size() = 2', parses: true })
    expect(answerOf(said[2])).toMatchObject({ changed: true, box_id: b, parses: false, problem: { line: 2, column: expect.any(Number), message: expect.any(String) } })
    expect(said[3]).toEqual({ refused: 'Box nobody is not on this view.' })
    expect(said[4]).toEqual({ refused: 'A constraint goes on a box that is no sticky note.' })
    expect(said[5]).toEqual({ refused: 'Unknown relationship: c-nope.' })
    expect(said[6]).toEqual(invalid('add_constraint', 'Supply a box_id or a relationship_id, not both.'))
    expect(said[7]).toEqual(invalid('add_constraint', 'Supply a box_id or a relationship_id, not both.'))
    for (const at of [8, 9, 10, 11]) expect(said[at]).toHaveProperty('refused')
    expect(answerOf(said[12])).toMatchObject({ changed: true, parses: true })
    expect(said[16]).toEqual({ refused: `Relationship ${c} is not shown on this view.` })
    expect(said[17]).toEqual({ refused: `Box ${s} is not on this view.` })
  })

  it('changes a constraint\'s OCL, its name or both, named by its text until it has a name of its own, and refuses a box that is none', async () => {
    const base = applyEvent(start(), { type: 'constraintAdded', view: ROOT_VIEW_ID, object: s, specification: 'inv: self.age >= 0' } as WorkspaceEvent)
    const note = base.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!.id
    const said = await inBoth(base, [], [
      { name: 'edit_constraint', args: { constraint_id: note, specification: `inv: ${'1 + '.repeat(40)}1 > 0` } },
      { name: 'edit_constraint', args: { constraint_id: note, specification: ' inv adult: self.age >= 18 ' } },
      { name: 'edit_constraint', args: { constraint_id: note, name: ' Grown up ' } },
      { name: 'edit_constraint', args: { constraint_id: note, name: 'Grown up' } },
      { name: 'edit_constraint', args: { constraint_id: note, specification: 'inv: )', name: 'Broken' } },
      { name: 'edit_constraint', args: { constraint_id: note, specification: 'inv whole: true' } },
      { name: 'edit_constraint', args: { constraint_id: s, name: 'x' } },
      { name: 'edit_constraint', args: { constraint_id: 'nobody', name: 'x' } },
      { name: 'edit_constraint', args: { constraint_id: note } },
      { name: 'edit_constraint', args: { constraint_id: note, specification: '' } },
      { name: 'edit_constraint', args: { name: 'x' } },
      { name: 'edit_constraint', args: { constraint_id: note, name: 'x'.repeat(201) } },
      { name: 'read_history', args: {} },
    ])
    expect((answerOf(said[0])['name'] as string).length).toBe(80)
    expect(answerOf(said[1])).toEqual({ changed: true, id: note, name: 'adult', box_id: s, specification: 'inv adult: self.age >= 18', parses: true })
    expect(answerOf(said[2])).toMatchObject({ changed: true, name: 'Grown up', specification: 'inv adult: self.age >= 18' })
    expect(answerOf(said[3]), 'nothing changed: said all the same').toMatchObject({ changed: false, name: 'Grown up', parses: true })
    expect(answerOf(said[4])).toMatchObject({ changed: true, name: 'Broken', parses: false, problem: { line: 1, column: 6 } })
    expect(answerOf(said[5])).toMatchObject({ changed: true, name: 'Broken', specification: 'inv whole: true', parses: true })
    expect(said[6]).toEqual(NOT_A_CONSTRAINT(s))
    expect(said[7]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[8]).toEqual(invalid('edit_constraint', 'Supply a specification or a name.'))
    for (const at of [9, 10, 11]) expect(said[at]).toHaveProperty('refused')
  })

  it('writes a constraint whose box has no OCL or no place of its own yet', async () => {
    const note = { id: 'n', kind: 'box', shape: 'stickyNote', name: 'Rule', uml: { metaclass: 'Constraint' } }
    const base = handMade([{ id: 'a', kind: 'box', name: 'A' }, note] as Workspace['model']['objects'])
    const said = await inBoth(base, [], [
      { name: 'edit_constraint', args: { constraint_id: 'n', name: 'Named' } },
      { name: 'check_constraints', args: {} },
      { name: 'edit_constraint', args: { constraint_id: 'n', specification: 'context A inv: true' } },
      { name: 'check_constraints', args: { constraint_id: 'n' } },
    ])
    expect(answerOf(said[0])).toMatchObject({ id: 'n', name: 'Named', specification: '' })
    expect(answerOf(said[0])).not.toHaveProperty('box_id')
  })

  it('checks every workspace the model\'s own tests check, all of it and each constraint alone, with every field an answer can have', async () => {
    const checked = checkedNow()
    const saw = sawConstraints(checked)
    for (const { base } of CHECKED) {
      const notes = base.model.objects.filter((o) => o.uml?.metaclass === 'Constraint').map((o) => o.id)
      const said = await inBoth(base, [], [{ name: 'check_constraints', args: {} }, ...notes.map((id) => ({ name: 'check_constraints', args: { constraint_id: id } }))])
      const all = answerOf(said[0])
      saw('check_constraints', all)
      // Each alone says what it says among all.
      expect(said.slice(1).flatMap((one) => answerOf(one)['constraints'])).toEqual(all['constraints'])
    }
    const RESULT = ['box_id', 'relationship_id', 'name', 'clause', 'invariant', 'derives', 'clause_kind', 'clause_name', 'operation', 'initial', 'call', 'outcome', 'reason', 'said', 'derived', 'initial_value', 'determines']
    const keys = [
      'id', 'name', 'specification', 'context', 'problem', 'unchecked', 'conflicts', 'results', 'context.box_id', 'context.relationship_id', 'context.name', 'context.level',
      ...RESULT.map((key) => `result.${key}`), ...['interaction_id', 'message_id', 'text', 'via', 'gate'].map((key) => `call.${key}`),
    ]
    expect(keys.filter((key) => !(key in checked.keys)), 'fields no answer had').toEqual([])
    expect(Object.keys(checked.outcomes).sort()).toEqual(['breaks', 'holds', 'undecided'])
  }, 120_000)

  it('refuses to check a box that is no constraint, and checks a workspace that has none', async () => {
    const said = await inBoth(start(), [], [
      { name: 'check_constraints', args: {} },
      { name: 'check_constraints', args: { constraint_id: s } },
      { name: 'check_constraints', args: { constraint_id: 'nobody' } },
      { name: 'check_constraints', args: { constraint_id: '' } },
      { name: 'check_constraints' as const, args: undefined },
    ])
    expect(said[0]).toEqual({ answer: { constraints: [] } })
    expect(said[1]).toEqual(NOT_A_CONSTRAINT(s))
    expect(said[2]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('checks again what a change of the model, undone and done again, makes of it', async () => {
    const object = (id: string, name: string, uml: object) => ({ id, kind: 'box', name, uml }) as Workspace['model']['objects'][number]
    const base = handMade([
      object('c', 'Person', { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }] }),
      object('ann', 'Ann', { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: '30' }] }),
    ])
    const with30 = { name: 'check_constraints', args: {} }
    const said = await inBoth(applyEvent(base, { type: 'constraintAdded', view: ROOT_VIEW_ID, object: 'c', specification: 'inv adult: self.age >= 18' } as WorkspaceEvent), [], [
      with30,
      { name: 'edit_box', args: { box_id: 'ann', uml: { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: '7' }] } } },
      with30,
      { name: 'move_history', args: { action: 'undo' } },
      with30,
      { name: 'move_history', args: { action: 'redo' } },
      with30,
    ])
    const outcome = (at: number) => ((answerOf(said[at])['constraints'] as { results: { outcome: string }[] }[])[0]!.results.map((one) => one.outcome))
    expect([0, 2, 4, 6].map(outcome)).toEqual([['holds'], ['breaks'], ['holds'], ['breaks']])
  })

  it('leaves the session as it was where a text goes deeper than the core reads', () => {
    const base = applyEvent(start(), { type: 'constraintAdded', view: ROOT_VIEW_ID, object: s, specification: 'inv: true' } as WorkspaceEvent)
    const note = base.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!.id
    const deep = `inv: ${'('.repeat(1500)}true${')'.repeat(1500)}`
    expect(coreUnported(base, 'add_constraint', { box_id: s, specification: deep })).toMatch(/^OCL /)
    expect(coreUnported(base, 'edit_constraint', { constraint_id: note, specification: deep })).toMatch(/^OCL /)
    // A refusal comes first, as in the reference, which parses only what it wrote down.
    expect(coreUnported(base, 'add_constraint', { box_id: 'nobody', specification: deep })).toBe('not unported: {"refused":"Box nobody is not on this view."}')
    expect(coreUnported(base, 'edit_constraint', { constraint_id: s, specification: deep })).toMatch(/is no constraint/)
    const kept = structuredClone(base)
    kept.model.objects.find((o) => o.id === note)!.uml!.specification = deep
    expect(coreUnported(kept, 'check_constraints', {})).toMatch(/^OCL /)
  })
})

/** Why the core stops where the reference answers in its engine's words (ocl.spec.ts). */
const NO_ITEM = "OCL that reads an iterator's variable no item is given to, which the reference answers in its engine's words"
/** How a hint of OCL's says what it is about; each must have been said and compared. */
const OCL_WORDS: Record<string, RegExp> = {
  'does not parse': /^Constraint '.*' does not parse at line \d+, column \d+: /s,
  'no context': /has no context: stick it/,
  'not checked': /^Constraint '.*' is not checked: /s,
  'a definition not read': /a definition may not take the name/,
  'an invariant without a name': / breaks an invariant of /,
  'an invariant by its name': / breaks the invariant \S+ of /,
  'an invariant after a call': / after the call /,
  'a precondition at a call': / precondition( \S+)? of .* at the call /s,
  'a postcondition at a call': / postcondition( \S+)? of .* at the call /s,
  'a body': / the body of /,
  'a call through a ref': / in ref /,
  'a derivation': /, but .* derives /s,
  'a derivation undecided': / cannot be checked against the derivation of /,
  'an initial value': / the initial value .*: /s,
  'a relationship': /^(Association|Link|Relationship|Dependency|Generalization) '/,
  'a stereotype': / of «/,
}
/**
 * The fewest checks, a little below what was measured on 2026-12-22, and the fewest hints by rule:
 * about half of what 24 rounds give, since the rare ones come by luck (a derivation's, one or two a
 * round) and every workspace the model's tests check anew moves the draws. Never lowered.
 */
const OCL_RULE_FLOORS: Record<(typeof OCL_RULES)[number], number> = { 'ocl.syntax': 700, 'ocl.context': 120, 'ocl.unchecked': 300, 'ocl.definition': 65, 'ocl.invariant': 315, 'ocl.undecided': 3000, 'ocl.derive': 14, 'ocl.init': 12, 'ocl.precondition': 220, 'ocl.postcondition': 76, 'uml.stereotype-constraint': 54 }
const OCL_CHECKS = 11_900
const OCL_CALLS = 2580

describe('check_diagram with OCL (#119)', () => {
  it('says of the constraints of the workspaces the model tests check, and of others written into them, what the reference says', async () => {
    const rules = new Map<string, number>()
    const words = new Map<string, number>()
    const unported = new Map<string, number>()
    let checked = 0
    for (let round = 0; round < 24; round++) {
      for (const { file, name, base } of CHECKED) {
        const random = drawnFor(`round ${round} ${name}`)
        const ws = structuredClone(base)
        // First as they are, then with other texts.
        if (round > 0) {
          for (const o of ws.model.objects) if (o.uml?.metaclass === 'Constraint' && random() < 0.6) o.uml = { ...o.uml, specification: specificationOf(random, ws) }
          if (random() < 0.15) ws.hints = { off: ['ocl'] }
        }
        const client = clientCounting(measured)
        const { reference, handle } = bothOf(startHistory(ws), client.measure)
        try {
          for (const args of [{}, { view_id: pick(random, ws.views).id }]) {
            // The core first: some texts never end in the reference (ocl.spec.ts).
            const ours = coreSaid(core.sessions.tool(handle, 'check_diagram', args, { at: AT }))
            if ('unported' in ours) {
              countUp(unported, ours.unported)
              continue
            }
            const theirs = await reference.call('check_diagram', args)
            if (canonical(ours) !== canonical(theirs)) expect.fail(`${file}, round ${round} ${JSON.stringify(args)}: ${firstDifference(ours, theirs)}\n${JSON.stringify(ws)}`)
            checked++
            for (const { rule, message } of checkedOf(ours).hints) {
              if (!(OCL_RULES as readonly string[]).includes(rule)) continue
              countUp(rules, rule)
              for (const [what, said] of Object.entries(OCL_WORDS)) if (said.test(message)) countUp(words, what)
            }
          }
        } finally {
          core.sessions.free(handle)
        }
      }
    }
    console.log(`session OCL hints: ${checked} checked; not ported: ${JSON.stringify(Object.fromEntries(unported))}; ${JSON.stringify(Object.fromEntries(rules))}; ${JSON.stringify(Object.fromEntries(words))}`)
    expect([...unported.keys()].filter((why) => why !== NO_ITEM)).toEqual([])
    expect(checked).toBeGreaterThan(OCL_CHECKS)
    for (const [rule, floor] of Object.entries(OCL_RULE_FLOORS)) expect(rules.get(rule) ?? 0, rule).toBeGreaterThanOrEqual(floor)
    expect(Object.keys(OCL_WORDS).filter((what) => !words.has(what)), 'words never said').toEqual([])
  }, 600_000)

  it('runs seeded sequences that write and change constraints and what they are about, and check the diagram', async () => {
    const family: FamilyOf = (...now) => {
      const call = constraintsFamily(...now)
      return 'name' in call && call.name === 'check_constraints' ? { name: 'check_diagram', args: {} } : call
    }
    const { compared, answered, unported, report } = await runFamilies({ hinted: family }, 1201, 260, {}, { bases: { hinted: CHECKED } })
    console.log(`session OCL hints in sequences: ${compared.get('hinted')} calls compared, ${answered.get('check_diagram')} checks answered; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    expect(compared.get('hinted')).toBeGreaterThan(OCL_CALLS)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})
