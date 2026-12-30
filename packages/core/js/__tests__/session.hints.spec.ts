// The session in the core against the reference (#119, sessionWorld.ts), slice 4b: `check_diagram`,
// the rules of the notations (J87). Those that OCL decides are in session.constraints.spec.ts.
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, emptyWorkspace, startHistory, checkWorkspace, hintKey, ruleSetsOf } from '@drillgram/model'
import type { Hint, Workspace, WorkspaceEvent } from '@drillgram/model'
import { canonical, firstDifference } from '../canonical'
import { clientCounting } from './coreMeasure'
import { sysmlLineWorld, sysmlWorld, umlLineWorld, umlWorld, worldOf } from './worlds'
import { seeded } from './byName'
import { core, measured, AT, bothOf, coreSaid, pick, someOf, runFamilies, inBoth, handMade, coreUnported } from './sessionWorld'
import type { FamilyOf, Prepare, Said } from './sessionWorld'
import { around, topBoxes, appliedAll, earlier, OCL_RULES, checkedOf } from './sessionFamilies'
import type { HintSaid } from './sessionFamilies'

// Slice 4b: the rules of the notations (J87), `check_diagram`.

/** Every rule of C4, UML and SysML the reference has, but the one that OCL decides. */
const RULES = [
  'c4.relationship-label', 'c4.relationship-technology', 'c4.technology', 'c4.description', 'c4.deployment-only', 'c4.outside', 'c4.directly-connected',
  'uml.generalization-cycle', 'uml.multiplicity', 'uml.abstract-operation', 'uml.interface-attribute', 'uml.duplicate-feature', 'uml.composite-multiplicity',
  'uml.use-case-subject', 'uml.actor-association', 'uml.actor-association-end', 'uml.use-case-association', 'uml.include-extend',
  'uml.port-owner', 'uml.provided-interface', 'uml.connector-end', 'uml.assembly-interfaces', 'uml.delegation-border',
  'uml.instance-classifier', 'uml.slot-feature', 'uml.slot-value', 'uml.link-end', 'uml.link-association', 'uml.device',
  'uml.interaction-node', 'uml.control-node-flows', 'uml.decision-guards',
  'uml.stereotype-metaclass', 'uml.tagged-value', 'uml.profile-applied', 'uml.profile-metaclass',
  'sysml.library-name', 'sysml.name-not-found', 'sysml.typing-kind', 'sysml.multiplicity', 'sysml.redefinition', 'sysml.specialization-cycle',
  'sysml.connection-end', 'sysml.connection-chain', 'sysml.flow-item', 'sysml.requirement-end', 'sysml.include-end', 'sysml.actor-owner', 'sysml.case-typing',
  'sysml.transition-end', 'sysml.succession-end', 'sysml.perform-action', 'sysml.filter-undecided',
] as const

/** The families of slice 4b, mixed with those of the slices before: the workspace changes, and is checked again. */
const CHECKS = {
  checks: (random, ws, open, length, reference) => {
    const roll = random()
    if (roll < 0.35) return { name: 'check_diagram', args: {} }
    if (roll < 0.55) return { name: 'check_diagram', args: { view_id: pick(random, [...ws.views.map((v) => v.id), ...ws.views.map((v) => v.id), ...ws.model.objects.slice(0, 5).map((o) => `inside-${o.id}`), 'nowhere']) } }
    if (roll < 0.58) return { name: 'check_diagram', args: pick(random, [{ view_id: '' }, { view_id: 5 }, { view_id: 'x'.repeat(501) }, { extra: 1 }, null]) }
    if (roll < 0.68) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    if (roll < 0.74) return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
    if (roll < 0.86) {
      const { box } = around(random, ws, open)
      return { name: 'edit_box', args: { box_id: box(), ...(random() < 0.5 ? { uml: umlWorld(random, false) } : { sysml: sysmlWorld(random) }) } }
    }
    return earlier(random, ws, open, length, reference)
  },
} satisfies Record<string, FamilyOf>

/** What the boxes of a start are in UML and in SysML v2, relationships between them, rule sets off and hints ignored. */
const CHECK_STARTS: Partial<Record<keyof typeof CHECKS, Prepare>> = {
  checks: (random, ws) => {
    const events: WorkspaceEvent[] = []
    const inUml = random() < 0.5
    for (const object of ws.model.objects) {
      if (object.shape === 'stickyNote' || random() < 0.3) continue
      events.push({ type: 'objectEdited', object: object.id, name: object.name, details: inUml ? { uml: umlWorld(random, false) } : { sysml: sysmlWorld(random) } } as unknown as WorkspaceEvent)
    }
    for (let i = 0; i < 6; i++) {
      const [from, to] = someOf(random, topBoxes(ws), 2)
      if (to !== undefined) events.push({ type: 'connected', view: ROOT_VIEW_ID, from, to, ...(inUml ? { uml: umlLineWorld(random) } : { sysml: sysmlLineWorld(random) }) } as unknown as WorkspaceEvent)
    }
    const after = appliedAll(ws, events)
    if (random() < 0.2) events.push({ type: 'hintsSwitched', ruleSet: pick(random, ['c4', 'uml', 'sysml', 'ocl']), on: false })
    for (const hint of checkWorkspace(after)) if (random() < 0.05) events.push({ type: 'hintIgnored', hint: hintKey(hint) })
    return events
  },
}
/** The fewest calls compared, a little below what was measured on 2026-12-23 (3298 of 3300), and the fewest checks answered, well below (1789), as they come by luck: never lowered. */
const CHECK_FLOOR = 3270
const CHECKS_ANSWERED = 1160

/** What an agent does as the panel of the hints does (J87), mixed with the checks and what comes before them. */
const SWITCHED = {
  switched: (random, ws, open, length, reference) => {
    const roll = random()
    const found = checkWorkspace(ws)
    const named = ({ rule, element, view }: Pick<Hint, 'rule' | 'element' | 'view'>) => ({ rule, ...(element.kind === 'object' ? { box_id: element.id } : { relationship_id: element.id }), ...(view !== undefined && { view_id: view }) })
    if (roll < 0.35 && found.length > 0) return { name: 'ignore_hint', args: named(pick(random, found)) }
    if (roll < 0.45) {
      // One that may not be there: of another element, of a view, without its view, ignored before, or of a set that is off.
      const [object, view] = [ws.model.objects.length > 0 ? pick(random, ws.model.objects) : { id: 'nope' }, pick(random, ws.views)]
      const rule = pick(random, RULES)
      const hint = found.length > 0 ? named(pick(random, found)) : { rule, box_id: object.id }
      return { name: 'ignore_hint', args: pick(random, [{ ...hint, view_id: view.id }, { ...hint, view_id: `inside-${object.id}` }, { ...hint, view_id: undefined }, { ...hint, rule }, { rule, box_id: object.id, view_id: 'nowhere' }, { rule, relationship_id: 'nope' }]) }
    }
    if (roll < 0.5) return { name: 'ignore_hint', args: pick(random, [{ rule: 'c4.technology' }, { rule: 'c4.technology', box_id: 'a', relationship_id: 'b' }, { rule: '', box_id: 'a' }, { box_id: '' }, { rule: 5, box_id: 'a' }, null]) }
    if (roll < 0.7) return { name: 'switch_hints', args: { rule_set: pick(random, [...ruleSetsOf(ws).flatMap(({ id }) => [id, id, id, id]), 'c4', 'ocl', 'nope']), on: random() < 0.6 } }
    if (roll < 0.73) return { name: 'switch_hints', args: pick(random, [{ rule_set: 'c4' }, { on: true }, { rule_set: 'uml', on: 'no' }, { rule_set: '', on: 1 }, null]) }
    if (roll < 0.8) return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
    return CHECKS.checks(random, ws, open, length, reference)
  },
} satisfies Record<string, FamilyOf>
/** The fewest calls compared (all of 3300 on 2026-12-30), and the fewest hints ignored and rule sets switched in them, about half of what was measured (641 and 319). */
const SWITCHED_FLOOR = 3270
const IGNORED_ANSWERED = 330
const SWITCHES_ANSWERED = 160

/** The fewest checks of seeded workspaces compared, and the fewest workspaces that show each rule. */
const WORLDS = 35_900
const RULE_FLOOR = 25

describe('the session in the core against sessionEditor, slice 4b: the rules of the notations (#119)', () => {
  it('checks seeded workspaces of C4, UML and SysML v2, whole and view by view, as the reference does, every rule among them', async () => {
    const random = seeded(1197)
    const seen = new Map<string, number>()
    let checked = 0
    const unported = new Map<string, number>()
    for (let world = 0; world < 12_000; world++) {
      const ws = worldOf(random, random() < 0.15)
      const client = clientCounting(measured)
      const { reference, handle } = bothOf(startHistory(ws), client.measure)
      try {
        const views = [undefined, pick(random, ws.views).id, `inside-${pick(random, ws.model.objects).id}`]
        const rules = new Set<string>()
        for (const view of views) {
          const args = view === undefined ? {} : { view_id: view }
          const ours = coreSaid(core.sessions.tool(handle, 'check_diagram', args, { at: AT }))
          if ('unported' in ours) {
            unported.set(ours.unported, (unported.get(ours.unported) ?? 0) + 1)
            break
          }
          const theirs = await reference.call('check_diagram', args)
          if (canonical(ours) !== canonical(theirs)) expect.fail(`world ${world} ${JSON.stringify(args)}: ${firstDifference(ours, theirs)}\n${JSON.stringify(ws)}`)
          checked++
          if ('answer' in ours) for (const hint of checkedOf(ours).hints) rules.add(hint.rule)
        }
        for (const rule of rules) seen.set(rule, (seen.get(rule) ?? 0) + 1)
      } finally {
        core.sessions.free(handle)
      }
    }
    console.log(`session worlds: ${checked} checked; not ported: ${JSON.stringify(Object.fromEntries(unported))}; workspaces by rule: ${JSON.stringify(Object.fromEntries([...seen].sort((a, b) => a[1] - b[1])))}`)
    expect(checked).toBeGreaterThan(WORLDS)
    expect(RULES.filter((rule) => (seen.get(rule) ?? 0) < RULE_FLOOR), 'rules seen too seldom').toEqual([])
    expect([...seen.keys()].filter((rule) => !([...RULES, ...OCL_RULES] as readonly string[]).includes(rule)), 'rules RULES does not name').toEqual([])
    expect(Object.fromEntries(unported)).toEqual({})
  }, 600_000)

  it('runs seeded sequences that change workspaces and check them, mixed with the earlier slices, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(CHECKS, 1198, 330, CHECK_STARTS)
    console.log(`session checks: ${JSON.stringify(Object.fromEntries(compared))} calls compared, ${answered.get('check_diagram')} checks answered; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    expect(compared.get('checks')).toBeGreaterThan(CHECK_FLOOR)
    expect(answered.get('check_diagram')).toBeGreaterThan(CHECKS_ANSWERED)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

describe('ignore_hint and switch_hints in the core against sessionEditor (J87, #119)', () => {
  it('runs seeded sequences that ignore hints and switch rule sets, mixed with checks and edits, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(SWITCHED, 1230, 330, { switched: CHECK_STARTS.checks! })
    console.log(`session hints switched: ${compared.get('switched')} calls compared, ${answered.get('ignore_hint')} ignored, ${answered.get('switch_hints')} switched; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    expect(compared.get('switched')).toBeGreaterThan(SWITCHED_FLOOR)
    expect(answered.get('ignore_hint')).toBeGreaterThan(IGNORED_ANSWERED)
    expect(answered.get('switch_hints')).toBeGreaterThan(SWITCHES_ANSWERED)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)

  it('ignores a hint for its element, one about a place for its view alone, also one nobody opened yet, and says what is left', async () => {
    const boxes = [{ id: 'S', kind: 'softwareSystem', name: 'S', description: 'x' }, { id: 'N', kind: 'infrastructureNode', name: 'N', description: 'x' }, { id: 'P', kind: 'person', name: 'P', description: 'x' }, { id: 'W', kind: 'container', name: 'W', parent: 'S', description: 'x' }]
    const ws = ruled(boxes, [{ from: 'S', to: 'P' }], [onView('added', ['N'], { name: 'Added' })], {}, 'c4')
    const none = { refused: 'There is no such hint now: check_diagram lists them, each with the view_id to give where it has one.' }
    const said = await inBoth(ws, [], [
      { name: 'check_diagram', args: {} },
      { name: 'ignore_hint', args: { rule: 'c4.relationship-label', relationship_id: 'r1' } },
      { name: 'ignore_hint', args: { rule: 'c4.deployment-only', box_id: 'N' } },
      { name: 'ignore_hint', args: { rule: 'c4.deployment-only', box_id: 'N', view_id: ROOT_VIEW_ID } },
      { name: 'ignore_hint', args: { rule: 'c4.deployment-only', box_id: 'N', view_id: ROOT_VIEW_ID } },
      { name: 'ignore_hint', args: { rule: 'c4.relationship-label', box_id: 'r1' } },
      { name: 'check_diagram', args: { view_id: 'inside-S' } },
      { name: 'ignore_hint', args: { rule: 'c4.technology', box_id: 'W' } },
      { name: 'ignore_hint', args: { rule: 'c4.technology', box_id: 'W', view_id: 'nowhere' } },
    ])
    const left = (one: Said | undefined) => about(checkedOf(one).hints)
    expect(left(said[0])).toContain('c4.relationship-label r1')
    expect(left(said[1])).toEqual(left(said[0]).filter((h) => h !== 'c4.relationship-label r1'))
    expect(said[2]).toEqual(none)
    expect(left(said[3])).toEqual(left(said[1]).filter((h) => h !== `c4.deployment-only N on ${ROOT_VIEW_ID}`))
    expect(said.slice(4, 6)).toEqual([none, none])
    expect(said[8]).toEqual(none)
  })

  it('switches a rule set the workspace uses, says what is left, and refuses one it does not use', async () => {
    const said = await inBoth(ruled([u('A', 'Actor'), { id: 'S', kind: 'softwareSystem', name: 'S' }], [], [], {}, 'c4'), [], [
      { name: 'switch_hints', args: { rule_set: 'c4', on: false } },
      { name: 'switch_hints', args: { rule_set: 'c4', on: false } },
      { name: 'ignore_hint', args: { rule: 'c4.description', box_id: 'S' } },
      { name: 'switch_hints', args: { rule_set: 'c4', on: true } },
      { name: 'switch_hints', args: { rule_set: 'sysml', on: true } },
    ])
    const uml = { id: 'uml', name: 'UML', on: true }
    expect(checkedOf(said[0]).rule_sets).toEqual([{ id: 'c4', name: 'C4', on: false }, uml])
    expect(about(checkedOf(said[0]).hints)).toEqual(['uml.actor-association A'])
    expect(said[1]).toEqual(said[0])
    expect(said[2]).toHaveProperty('refused')
    expect(about(checkedOf(said[3]).hints)).toEqual(['c4.description S', 'uml.actor-association A'])
    expect(said[4]).toEqual({ refused: 'This workspace uses no rule set sysml: check_diagram lists those it uses.' })
  })
})

/** A workspace of these boxes on the Overview (its notation, where said), with these relationships. */
const ruled = (objects: unknown[], lines: unknown[] = [], views: Workspace['views'] = [], rest: Partial<Workspace> = {}, notation?: string): Workspace => {
  const made = handMade(objects as Workspace['model']['objects'], views, rest)
  const connections = lines.map((line, i) => ({ id: `r${i + 1}`, ...(line as object) })) as Workspace['model']['connections']
  return { ...made, model: { ...made.model, connections }, views: made.views.map((v) => (v.id === ROOT_VIEW_ID ? { ...v, connections: connections.map((c) => c.id), ...(notation !== undefined && { notation }) } : v)) as Workspace['views'] }
}
const u = (id: string, metaclass: string, rest: object = {}, more: object = {}) => ({ id, kind: 'box', name: id, uml: { metaclass, ...rest }, ...more })
const y = (id: string, metaclass: string, rest: object = {}, more: object = {}) => ({ id, kind: 'box', name: id, sysml: { metaclass, ...rest }, ...more })
const ul = (from: string, to: string, metaclass: string, rest: object = {}, more: object = {}) => ({ from, to, uml: { metaclass, ...rest }, ...more })
const yl = (from: string, to: string, metaclass: string, rest: object = {}) => ({ from, to, sysml: { metaclass, ...rest } })
const onView = (id: string, boxes: readonly string[], rest: object = {}) => ({ id, positions: Object.fromEntries(boxes.map((b, i) => [b, { x: i * 300, y: 0 }])), connections: [], ...rest }) as unknown as Workspace['views'][number]

/** The check of a workspace, in both; what it says, `rule element` each. */
async function hintsOf(ws: Workspace, args: object = {}): Promise<HintSaid[]> {
  const [said] = await inBoth(ws, [], [{ name: 'check_diagram', args }])
  return checkedOf(said).hints
}
const about = (hints: readonly HintSaid[]) => hints.map((h) => `${h.rule} ${h.box_id ?? h.relationship_id}${h.view_id === undefined ? '' : ` on ${h.view_id}`}`)

describe('check_diagram by hand, each rule with what it passes over, and its refusals (#119)', () => {
  it('names the rule sets in use, checks one view, refuses a view that is none, and what is no view id', async () => {
    const ws = ruled(
      [{ id: 'S', kind: 'softwareSystem', name: 'S' }, { id: 'W', kind: 'container', name: 'W', parent: 'S' }, u('Order', 'Class', { attributes: [{ name: 'a', multiplicity: 'x' }] }), y('car', 'PartUsage', { type: 'nope' }), { id: 'plain', kind: 'box', name: 'plain' }],
      [], [onView('added', ['Order', 'S'], { name: 'Added', notation: 'umlClass' })], {}, 'c4',
    )
    const said = await inBoth(ws, [], [
      { name: 'check_diagram', args: {} },
      { name: 'check_diagram', args: { view_id: 'added' } },
      { name: 'check_diagram', args: { view_id: ROOT_VIEW_ID } },
      { name: 'check_diagram', args: { view_id: 'inside-S' } },
      { name: 'check_diagram', args: { view_id: 'inside-nobody' } },
      { name: 'check_diagram', args: { view_id: 'nowhere' } },
      { name: 'check_diagram', args: { view_id: '' } },
      { name: 'check_diagram', args: { view_id: 5 } },
      { name: 'check_diagram', args: { view: 'added' } },
      { name: 'open_view', args: { view_id: 'inside-S' } },
      { name: 'check_diagram', args: {} },
    ])
    expect(checkedOf(said[0]).rule_sets).toEqual([{ id: 'c4', name: 'C4', on: true }, { id: 'uml', name: 'UML', on: true }, { id: 'sysml', name: 'SysML', on: true }])
    expect(checkedOf(said[1]).hints.map((h) => h.box_id)).toEqual(['S', 'Order'])
    expect(said.slice(4, 6)).toEqual([{ refused: 'That view is not in this workspace.' }, { refused: 'That view is not in this workspace.' }])
    expect(said.slice(6, 9).map((one) => 'refused' in one)).toEqual([true, true, false])
    // Nothing of a notation, nothing to check.
    expect((await inBoth(emptyWorkspace(), [], [{ name: 'check_diagram', args: {} }]))[0]).toEqual({ answer: { rule_sets: [], hints: [] } })
  })

  it('leaves out what a rule set switched off says and the hints ignored, each where it is', async () => {
    const boxes = [{ id: 'S', kind: 'softwareSystem', name: 'S' }, { id: 'N', kind: 'infrastructureNode', name: 'N' }, u('A', 'Actor'), u('B', 'Actor')]
    const inside = onView('v-S', ['N'], { scope: 'S' })
    const all = await hintsOf(ruled(boxes, [], [inside], {}, 'c4'))
    expect(about(all)).toEqual(['c4.description S', 'c4.description N', `c4.deployment-only N on ${ROOT_VIEW_ID}`, 'c4.deployment-only N on v-S', 'uml.actor-association A', 'uml.actor-association B'])
    const ignored = ['c4.deployment-only:object:N@v-S', 'uml.actor-association:object:B', 'c4.description:connection:S', 'c4.deployment-only:object:N']
    expect(about(await hintsOf(ruled(boxes, [], [inside], { hints: { ignored } }, 'c4')))).toEqual(['c4.description S', 'c4.description N', `c4.deployment-only N on ${ROOT_VIEW_ID}`, 'uml.actor-association A'])
    const said = await inBoth(ruled(boxes, [], [inside], { hints: { off: ['c4', 'nope'] } }, 'c4'), [], [{ name: 'check_diagram', args: {} }])
    expect(checkedOf(said[0]).rule_sets).toEqual([{ id: 'c4', name: 'C4', on: false }, { id: 'uml', name: 'UML', on: true }])
    expect(about(checkedOf(said[0]).hints)).toEqual(['uml.actor-association A', 'uml.actor-association B'])
  })

  it('checks C4: labels and protocols, technologies, descriptions, parts of what they are parts of, deployment and who is connected', async () => {
    const boxes = [
      { id: 'S', kind: 'softwareSystem', name: 'Shop', description: 'Sells' }, { id: 'W', kind: 'container', name: 'Web', parent: 'S', description: 'Pages', technology: ' ' }, { id: 'A', kind: 'container', name: 'API', parent: 'S', description: 'x', technology: 'Go' },
      { id: 'C', kind: 'component', name: 'Cart', parent: 'W', description: 'x', technology: 'Vue' }, { id: 'L', kind: 'component', name: 'Lost', parent: 'S', description: 'x', technology: 'Vue' }, { id: 'O', kind: 'container', name: 'Out', description: 'x', technology: 'Go' },
      { id: 'P', kind: 'person', name: 'Buyer', description: 'x' }, { id: 'Q', kind: 'person', name: 'Clerk', description: 'x' }, { id: 'D', kind: 'deploymentNode', name: 'Host', description: 'x' }, { id: 'X', kind: 'box', name: 'Any' },
    ]
    const ws = ruled(boxes, [{ from: 'W', to: 'A', label: 'Calls' }, { from: 'P', to: 'C', label: ' ' }, { from: 'P', to: 'X' }, { from: 'A', to: 'W', label: 'Answers', technology: 'HTTPS' }],
      [onView('in-S', ['W', 'A', 'P', 'Q', 'L'], { scope: 'S' }), onView('in-D', ['D'], { scope: 'D' }), onView('deploy', ['D', 'W'], { name: 'Live' }), onView('walk', ['D', 'P'], { name: 'Checkout', flow: { steps: [] } })], {}, 'c4')
    const hints = await hintsOf(ws)
    expect(about(hints)).toEqual([
      'c4.relationship-label r2', 'c4.relationship-technology r1', 'c4.technology W',
      `c4.deployment-only D on ${ROOT_VIEW_ID}`, 'c4.deployment-only D on walk', 'c4.outside L', 'c4.outside O', 'c4.directly-connected Q on in-S',
    ])
    expect(hints.at(-1)!.message).toBe("Person 'Clerk' is connected to nothing on 'Shop': a Container diagram shows only the people and software systems directly connected to it")
    // Drawn as any shapes, C4 says nothing (J128).
    expect(await hintsOf(ruled(boxes))).toEqual([])
  })

  it('checks a class diagram: cycles, multiplicities, abstract operations, interfaces, features told apart, composites', async () => {
    const hints = await hintsOf(ruled([
      u('A', 'Class', { attributes: [{ name: 'x', multiplicity: '[ 1..2 ]' }, { name: 'x', multiplicity: '5..2' }, { name: 'y', multiplicity: '0' }, { name: 'z', multiplicity: 'many' }], operations: [{ name: 'pay', isAbstract: true }, { name: 'pay' }, { name: 'pay', parameters: [{ name: 'a', type: 'Integer', multiplicity: '1..2..3' }] }, { name: 'pay', parameters: [{ name: 'b', direction: 'in', type: 'Integer' }] }] }),
      u('B', 'Class', { isAbstract: true, operations: [{ name: 'go', isAbstract: true }] }), u('C', 'Class'), u('Self', 'DataType'), u('Below', 'Class'),
      u('I', 'Interface', { attributes: [{ name: 'k' }, { name: 'max', isStatic: true }, { name: 'min', isReadOnly: true }] }),
    ], [
      ul('A', 'B', 'Generalization'), ul('B', 'C', 'Generalization'), ul('C', 'A', 'Generalization'), ul('Self', 'Self', 'Generalization'), ul('Below', 'A', 'Generalization'),
      ul('A', 'I', 'Association', { source: { multiplicity: '1..*', aggregation: 'composite' }, target: { multiplicity: '1', aggregation: 'composite' } }), ul('A', 'C', 'Association', { source: { multiplicity: '2' }, target: { multiplicity: '2..1', aggregation: 'shared' } }),
      ul('A', 'C', 'Association', { target: { aggregation: 'composite', multiplicity: '0..1' } }), ul('A', 'C', 'Association', { target: { aggregation: 'composite', multiplicity: '2' } }), ul('A', 'C', 'Association', { target: { aggregation: 'composite' } }),
    ]))
    expect(about(hints)).toEqual([
      'uml.generalization-cycle A', 'uml.generalization-cycle B', 'uml.generalization-cycle C', 'uml.generalization-cycle Self',
      'uml.multiplicity A', 'uml.multiplicity A', 'uml.multiplicity A', 'uml.multiplicity A', 'uml.multiplicity r7',
      'uml.abstract-operation A', 'uml.interface-attribute I', 'uml.duplicate-feature A', 'uml.duplicate-feature A', 'uml.duplicate-feature A',
      'uml.composite-multiplicity r6', 'uml.composite-multiplicity r9',
    ])
    expect(hints[0]!.message).toBe("Class 'A' is its own ancestor, through 'B' and 'C': UML allows no cycle of generalizations")
    expect(hints[3]!.message).toBe("Data Type 'Self' is its own ancestor: UML allows no cycle of generalizations")
  })

  it('checks a use case diagram: the subject, who takes part, what may be associated, included and extended', async () => {
    const hints = await hintsOf(ruled([
      { id: 'Shop', kind: 'softwareSystem', name: 'Shop' }, u('Buy', 'UseCase', {}, { parent: 'Shop' }), u('Pay', 'UseCase', {}, { parent: 'Shop' }), u('Free', 'UseCase'), u('Other', 'UseCase'),
      u('Buyer', 'Actor'), u('Clerk', 'Actor'), u('Boss', 'Actor'), u('Idle', 'Actor'), u('Round', 'Actor'), u('Trip', 'Actor'), u('C', 'Component'), u('I', 'Interface'),
    ], [
      ul('Buyer', 'Buy', 'Association'), ul('Clerk', 'Buyer', 'Generalization'), ul('Boss', 'Clerk', 'Generalization'), ul('Round', 'Trip', 'Generalization'), ul('Trip', 'Round', 'Generalization'),
      ul('Buyer', 'Clerk', 'Association'), ul('I', 'Buyer', 'Association'), ul('Buyer', 'C', 'Association'), ul('Buy', 'Pay', 'Association'), ul('Free', 'Other', 'Association'), ul('Buy', 'Free', 'Association'),
      ul('Buy', 'Pay', 'Include'), ul('Buy', 'C', 'Include'), ul('I', 'C', 'Extend'),
    ], [onView('uses', ['Buy', 'Buyer'], { name: 'Uses', notation: 'umlUseCase' }), onView('in-Shop', ['Buy', 'Pay'], { scope: 'Shop', notation: 'umlUseCase' }), onView('classes', ['Buy'], { name: 'Classes', notation: 'umlClass' })]))
    expect(about(hints).filter((h) => !h.includes('cycle'))).toEqual([
      'uml.use-case-subject Buy on uses', 'uml.use-case-subject Free', 'uml.use-case-subject Other',
      'uml.actor-association Idle', 'uml.actor-association Round', 'uml.actor-association Trip',
      'uml.actor-association-end r6', 'uml.actor-association-end r7', 'uml.use-case-association r9', 'uml.include-extend r13', 'uml.include-extend r14',
    ])
    expect(hints.at(-1)!.message).toBe("Extend 'I' to 'C' joins Interface 'I' and Component 'C', which are no use cases: UML's extend joins two use cases")
  })

  it('checks ports, interfaces and connectors: owners, ends, assemblies and delegations', async () => {
    const hints = await hintsOf(ruled([
      u('Shop', 'Component', { provided: ['ISell', 'Loose'], required: ['Class', 'IPay'] }), u('Bank', 'Component', { provided: ['IPay'] }), u('ISell', 'Interface'), u('Class', 'Class'),
      u('p', 'Port', {}, { parent: 'Shop' }), u('lost', 'Port'), u('odd', 'Port', {}, { parent: 'ISell' }), u('part', 'Property', {}, { parent: 'Shop' }), u('q', 'Port', {}, { parent: 'part' }), { id: 'box', kind: 'box', name: 'box' }, u('onBox', 'Port', {}, { parent: 'box' }),
      u('far', 'Property', {}, { parent: 'Bank' }), u('A', 'Actor'),
    ], [
      ul('Shop', 'Bank', 'Connector', { kind: 'assembly' }), ul('Bank', 'Shop', 'Connector', { kind: 'assembly' }), ul('Shop', 'Shop', 'Connector', { kind: 'assembly' }), ul('A', 'ISell', 'Connector'), ul('p', 'A', 'Connector'),
      ul('p', 'part', 'Connector', { kind: 'delegation' }), ul('q', 'p', 'Connector', { kind: 'delegation' }), ul('p', 'far', 'Connector', { kind: 'delegation' }), ul('lost', 'lost', 'Connector', { kind: 'delegation' }),
    ]))
    expect(about(hints).filter((h) => !h.includes('actor'))).toEqual([
      'uml.port-owner lost', 'uml.port-owner odd', 'uml.provided-interface Shop', 'uml.connector-end r4', 'uml.connector-end r5', 'uml.assembly-interfaces r3',
      'uml.delegation-border r8', 'uml.delegation-border r9',
    ])
    expect(hints.find((h) => h.relationship_id === 'r3')!.message).toBe("Connector 'Shop' to 'Shop' is an assembly of 'Shop', which requires 'Class' and 'IPay', and 'Shop', which provides 'ISell' and 'Loose': UML's assembly joins an interface required to the same interface provided")
  })

  it('checks objects, their slots by the types of their attributes, links and devices', async () => {
    const slots = (...said: [string, string?][]) => ({ slots: said.map(([feature, value]) => ({ feature, ...(value !== undefined && { value }) })) })
    const hints = await hintsOf(ruled([
      u('Thing', 'Class', { attributes: [{ name: 'n', type: 'Integer' }, { name: 'r', type: 'Real' }, { name: 'b', type: 'Boolean' }, { name: 's', type: 'String' }, { name: 'm', type: 'UnlimitedNatural' }, { name: 'o', type: 'Order' }] }),
      u('Order', 'Class', { attributes: [{ name: 'id', type: 'Integer' }] }), u('Bag', 'Package'), u('Far', 'Class'),
      u('a', 'InstanceSpecification', { classifier: 'Order', ...slots(['id', '4.5'], ['n', '+3'], ['r', '.5e-3'], ['b', 'yes'], ['s', 'any'], ['m', '*'], ['o', 'any'], ['nope', '1'], ['n', 'null'], ['r']) }),
      u('b', 'InstanceSpecification', { classifier: 'Thing', ...slots(['n', '+3'], ['r', '5.'], ['b', 'true'], ['m', '-1']) }), u('c', 'InstanceSpecification', { classifier: 'Bag' }), u('d', 'InstanceSpecification', { classifier: 'nope' }), u('e', 'InstanceSpecification'),
      u('h', 'Node', { stereotypes: ['device'] }), u('i', 'Class', { stereotypes: ['x', 'device'] }),
    ], [
      ul('Order', 'Thing', 'Generalization'), ul('Thing', 'Far', 'Association', {}, { label: 'owns' }), ul('Thing', 'Thing', 'Association', {}, { label: 'knows' }), ul('a', 'b', 'Link'), ul('a', 'b', 'Link', { association: 'nope' }),
      ul('a', 'b', 'Link', { association: 'owns' }), ul('b', 'a', 'Link', { association: 'knows' }), ul('a', 'c', 'Link', { association: 'owns' }), ul('a', 'Order', 'Link'), ul('Far', 'Order', 'Link'),
    ]))
    expect(about(hints)).toEqual([
      'uml.instance-classifier c', 'uml.instance-classifier d', 'uml.slot-feature a', 'uml.slot-feature a', 'uml.slot-feature a', 'uml.slot-value a', 'uml.slot-value a', 'uml.slot-value b',
      'uml.link-end r9', 'uml.link-end r10', 'uml.link-association r4', 'uml.link-association r5', 'uml.link-association r6', 'uml.device i',
    ])
    expect(hints[5]!.message).toBe("Object 'a' has 'id = 4.5', which is no Integer, the type of 'id': UML wants a value of the attribute's type")
  })

  it('checks an interaction overview and the flows of an activity', async () => {
    const flow = (from: string, to: string, guard?: string) => ul(from, to, 'ControlFlow', guard === undefined ? {} : { guard })
    const hints = await hintsOf(ruled(
      [u('there', 'InteractionUse', { interaction: 'interaction-1' }), u('gone', 'Interaction', { interaction: 'interaction-9' }), u('new', 'InteractionUse'), u('start', 'InitialNode'), u('end', 'ActivityFinalNode'), u('stop', 'FlowFinalNode'), u('fork', 'ForkNode'), u('join', 'JoinNode'), u('merge', 'MergeNode'), u('if', 'DecisionNode'), u('one', 'DecisionNode')],
      [flow('new', 'start'), flow('end', 'new'), flow('stop', 'new'), flow('stop', 'fork'), flow('end', 'fork'), flow('join', 'new'), ul('join', 'there', 'ObjectFlow'), flow('merge', 'new'), flow('merge', 'there'), flow('merge', 'gone'), flow('if', 'new', 'ok'), flow('if', 'there'), flow('if', 'gone'), flow('one', 'new'), flow('one', 'there', 'ok'), ul('one', 'gone', 'Dependency')],
      [], { interactions: { 'interaction-1': { lifelines: [], fragments: [] } } } as unknown as Partial<Workspace>))
    expect(about(hints)).toEqual([
      'uml.interaction-node gone', 'uml.interaction-node new', 'uml.control-node-flows start', 'uml.control-node-flows end', 'uml.control-node-flows stop', 'uml.control-node-flows fork', 'uml.control-node-flows join', 'uml.control-node-flows merge', 'uml.decision-guards if',
    ])
    expect(hints[7]!.message).toBe("Merge Node 'merge' has 3 flows going out: UML's merge gives one flow out; a decision chooses between several")
  })

  it('checks profiles: metaclasses extended, tagged values, where a profile is applied, metaclasses UML has', async () => {
    const hints = await hintsOf(ruled([
      u('Store', 'Profile'), u('Entity', 'Stereotype', { attributes: [{ name: 'rows', type: 'Integer' }, { name: 'table', type: 'String' }] }, { parent: 'Store' }), u('Bare', 'Stereotype'), u('Class', 'Metaclass'), u('Interface', 'Metaclass'), u('Klass', 'Metaclass'),
      u('Order', 'Class', { stereotypes: ['Entity', 'free'], taggedValues: { Entity: { rows: ' 4 ', table: 'orders', nope: '1' }, free: { x: 'y' } } }), u('Line', 'Actor', { stereotypes: ['Entity', 'Bare'], taggedValues: { Entity: { rows: 'x', 7: 'z', 2: 'y' } } }),
    ], [ul('Entity', 'Class', 'Extension'), ul('Entity', 'Interface', 'Extension'), ul('Order', 'Store', 'ProfileApplication')]))
    expect(about(hints).filter((h) => !h.includes('actor'))).toEqual([
      'uml.stereotype-metaclass Line', 'uml.stereotype-metaclass Line', 'uml.tagged-value Order', 'uml.tagged-value Line', 'uml.tagged-value Line', 'uml.tagged-value Line', 'uml.profile-applied Line', 'uml.profile-metaclass Klass',
    ])
    expect(hints.filter((h) => h.rule === 'uml.tagged-value').map((h) => h.message)).toEqual([
      "Class 'Order' says nope = 1 for «Entity», which has no tag nope", "Actor 'Line' says 2 = y for «Entity», which has no tag 2", "Actor 'Line' says 7 = z for «Entity», which has no tag 7", "Actor 'Line' says rows = x for «Entity», which is no Integer",
    ])
  })

  it('checks the names SysML types by: found, of the standard library, imported from it, of nothing, of the wrong kind', async () => {
    const hints = await hintsOf(ruled([
      y('Vehicles', 'Package', { unmapped: ['private import ISQBase::MassValue;', 'import SI::*;', 'import Time::**;'] }), y('Engine', 'PartDefinition', { shortName: 'E1', attributes: [{ name: 'mass', type: 'Real' }, { name: 'power', type: 'nope' }], ports: [{ name: 'in', type: 'Engine' }] }, { parent: 'Vehicles' }),
      y('a', 'PartUsage', { type: 'Vehicles::Engine' }), y('b', 'PartUsage', { type: "'Vehicles'::E1" }), y('c', 'PartUsage', { type: 'Wrong::Engine' }), y('d', 'PartUsage', { type: 'ISQ::MassValue' }), y('e', 'PartUsage', { type: 'MassValue' }),
      y('f', 'PartUsage', { type: 'MassValue' }, { parent: 'Vehicles' }), y('g', 'PartUsage', { type: 'second' }, { parent: 'Vehicles' }), y('h', 'PartUsage', { type: 'x::second' }, { parent: 'Vehicles' }), y('i', 'PartUsage', { type: 'a' }), y('j', 'PortUsage', { type: 'Engine' }), y('k', 'ItemUsage', { type: 'Engine' }), y('l', 'AttributeUsage'),
      y('m', 'PartUsage', { type: 'min', origin: { source: 's1', path: [0] } }), y('n', 'PartUsage', { type: 'min' }),
    ], [yl('l', 'Engine', 'FeatureTyping'), yl('a', 'Engine', 'FeatureTyping'), yl('l', 'Engine', 'Dependency')], [], { sysmlSources: [{ id: 's1', text: '', unmapped: ['import ISQSpaceTime::min;'] }] } as unknown as Partial<Workspace>))
    expect(hints.map((h) => `${h.box_id ?? h.relationship_id}: ${h.message}`)).toEqual([
      "Engine: Attribute 'mass' of Part def 'Engine' is typed by 'Real', from the standard library (ScalarValues), not checked",
      "Engine: Attribute 'power' of Part def 'Engine' is typed by 'nope', from the standard library (SI or Time), not checked",
      "c: Part 'c' is typed by 'Wrong::Engine', which is not found: nothing in the workspace has that name",
      "d: Part 'd' is typed by 'ISQ::MassValue', from the standard library (ISQ), not checked",
      "e: Part 'e' is typed by 'MassValue', which is not found: nothing in the workspace has that name",
      "f: Part 'f' is typed by 'MassValue', from the standard library (ISQBase), not checked",
      "g: Part 'g' is typed by 'second', from the standard library (SI or Time), not checked",
      "h: Part 'h' is typed by 'x::second', which is not found: nothing in the workspace has that name",
      "m: Part 'm' is typed by 'min', from the standard library (ISQSpaceTime), not checked",
      "n: Part 'n' is typed by 'min', which is not found: nothing in the workspace has that name",
      "Engine: Port 'in' of Part def 'Engine' is typed by Part def 'Engine': SysML types a port by a port definition",
      "i: Part 'i' is typed by Part 'a', a usage: SysML types a usage by a definition",
      "j: Port 'j' is typed by Part def 'Engine': SysML types a port by a port definition",
      "r1: Attribute 'l' is typed by Part def 'Engine': SysML types an attribute by an attribute definition",
    ])
  })

  it('checks SysML multiplicities, redefinitions and cycles of specializations', async () => {
    const hints = await hintsOf(ruled([
      y('Car', 'PartDefinition', { attributes: [{ name: 'w', multiplicity: '5..2' }, { name: 'n', multiplicity: 'n' }], ports: [{ name: 'p', multiplicity: '1 .. 2 .. 3' }] }), y('wheel', 'PartUsage', { multiplicity: '1 .. *' }, { parent: 'Car' }),
      y('Sports', 'PartDefinition', {}, { parent: undefined }), y('big', 'PartUsage', {}, { parent: 'Sports' }), y('Van', 'PartDefinition'), y('load', 'PartUsage', {}, { parent: 'Van' }), y('free', 'PartUsage'), y('typed', 'PartUsage', { type: 'Car' }), y('own', 'PartUsage', {}, { parent: 'typed' }), y('Def', 'PartDefinition'),
    ], [
      yl('Sports', 'Car', 'Specialization'), yl('big', 'wheel', 'Redefinition'), yl('load', 'wheel', 'Redefinition'), yl('free', 'wheel', 'Redefinition'), yl('own', 'wheel', 'Redefinition'), yl('load', 'free', 'Redefinition'), yl('Def', 'wheel', 'Redefinition'),
      yl('Car', 'Def', 'Specialization'), yl('Def', 'Sports', 'Subsetting'),
    ]))
    expect(about(hints)).toEqual(['sysml.multiplicity Car', 'sysml.multiplicity Car', 'sysml.redefinition r3', 'sysml.redefinition r4', 'sysml.redefinition r6', 'sysml.specialization-cycle Car', 'sysml.specialization-cycle Sports', 'sysml.specialization-cycle Def'])
    expect(hints[2]!.message).toBe("Part 'load' of Part def 'Van' redefines Part 'wheel' of Part def 'Car', which Part def 'Van' does not inherit: SysML redefines a feature of what the owner specializes")
  })

  it('checks the ends of connections, the chains they were written with and what flows carry', async () => {
    const hints = await hintsOf(ruled([
      y('Car', 'PartDefinition'), y('engine', 'PartUsage', { type: 'Engine' }, { parent: 'Car' }), y('Engine', 'PartDefinition', { ports: [{ name: 'row' }] }), y('inlet', 'PortUsage', { type: 'FuelPort' }, { parent: 'Engine' }), y('tank', 'PartUsage', {}, { parent: 'Car' }), y('out', 'PortUsage', { type: 'FuelPort', isConjugated: true }, { parent: 'tank' }),
      y('FuelPort', 'PortDefinition'), y('fuel', 'ItemUsage', { type: 'Fuel' }, { parent: 'FuelPort' }), y('Fuel', 'ItemDefinition'), y('Petrol', 'ItemDefinition'), y('Water', 'ItemDefinition'), y('FuelFlow', 'FlowDefinition'), y('moved', 'PartUsage', {}, { parent: 'Car' }), y('loose', 'PartUsage'), y('fuelPort', 'PortUsage', { type: 'FuelPort' }, { parent: 'tank' }),
    ], [
      yl('Petrol', 'Fuel', 'Specialization'),
      yl('tank', 'engine', 'ConnectionUsage'), yl('tank', 'inlet', 'ConnectionUsage'), yl('tank', 'Engine', 'InterfaceUsage'), yl('tank', 'loose', 'BindingConnectorAsUsage'),
      yl('tank', 'engine', 'ConnectionUsage', { sourceChain: 'car.tank.out', targetChain: 'car.engine.inlet' }), yl('tank', 'engine', 'ConnectionUsage', { sourceChain: 'tank.moved', targetChain: 'engine.loose.x' }), yl('tank', 'engine', 'ConnectionUsage', { sourceChain: 'tank.nobody', targetChain: 'engine.row' }), yl('engine', 'tank', 'ConnectionUsage', { sourceChain: 'other.moved', targetChain: 'tank.fuel' }),
      yl('fuelPort', 'tank', 'FlowUsage', { item: 'Fuel', type: 'FuelFlow' }), yl('fuelPort', 'tank', 'FlowUsage', { item: 'f : Petrol[1]', type: 'Fuel' }), yl('fuelPort', 'tank', 'FlowUsage', { item: 'Water', type: 'nope' }), yl('fuelPort', 'tank', 'SuccessionFlowUsage', { item: 'nope', sourceChain: 'tank.other' }), yl('fuelPort', 'tank', 'FlowUsage', { item: 'Water', sourceChain: 'tank.fuelPort.x' }),
      yl('fuelPort', 'tank', 'ConnectionUsage', { flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'flow', item: 'Water' }, { kind: 'message', item: 'Water', type: 'nope' }] }),
    ]))
    expect(about(hints)).toEqual([
      'sysml.connection-end r3', 'sysml.connection-end r3', 'sysml.connection-end r4', 'sysml.connection-end r4', 'sysml.connection-end r5', 'sysml.connection-chain r7', 'sysml.connection-chain r7',
      'sysml.flow-item r11', 'sysml.flow-item r12', 'sysml.flow-item r12', 'sysml.flow-item r13', 'sysml.flow-item r15', 'sysml.flow-item r15',
    ])
    expect(hints.slice(5, 7).map((h) => h.message)).toEqual([
      "Connection 'tank' to 'engine' starts at tank.moved, but Part 'moved' no longer stands in what Part 'tank' is: it moved to Part def 'Car'. SysML v2 text cuts the end to tank",
      "Connection 'tank' to 'engine' ends at engine.loose.x, but Part 'loose' no longer stands in what Part 'engine' is: it moved to the top. SysML v2 text starts the end anew at Part 'loose'",
    ])
  })

  it('lets a satisfy, a verify and a derivation end at each kind of requirement, a concern and a viewpoint too', async () => {
    const kinds = ['RequirementDefinition', 'RequirementUsage', 'ConcernDefinition', 'ConcernUsage', 'ViewpointDefinition', 'ViewpointUsage'] as const
    const lines = kinds.flatMap((kind) => [yl('car', kind, 'Satisfy'), yl('car', kind, 'Verify'), yl(kind, kind === 'ConcernUsage' ? 'RequirementUsage' : 'ConcernUsage', 'Derivation')])
    const hints = await hintsOf(ruled([y('car', 'PartUsage'), ...kinds.map((kind) => y(kind, kind))], lines))
    expect(about(hints).filter((one) => one.startsWith('sysml.requirement-end'))).toEqual([])
  })

  it('checks where requirements, cases, transitions, successions and performs end, and what they are typed by', async () => {
    const hints = await hintsOf(ruled([
      y('car', 'PartUsage'), y('R', 'RequirementUsage'), y('View', 'ViewpointDefinition'), y('K', 'ConstraintUsage'), y('Drive', 'UseCaseDefinition', { subject: { name: 'v', type: 'R' } }), y('Park', 'UseCaseUsage', { type: 'Study' }), y('Study', 'AnalysisCaseDefinition', { subject: { name: 's', type: 'Seat' } }), y('Seat', 'ItemDefinition'),
      y('driver', 'ActorUsage', { type: 'Seat' }, { parent: 'Drive' }), y('ghost', 'ActorUsage', { type: 'car' }), y('spec', 'ActorUsage', {}, { parent: 'R' }), y('test', 'VerificationCaseUsage', { type: 'Study' }),
      y('On', 'StateUsage'), y('begin', 'StartNode'), y('steer', 'ActionUsage'), y('Turn', 'ActionDefinition'), y('fork', 'ForkNode'),
      y('p1', 'PerformActionUsage'), y('p2', 'PerformActionUsage', { performs: 'car.steer' }), y('p3', 'PerformActionUsage', { performs: 'car' }), y('p4', 'PerformActionUsage', { performs: 'nope', type: 'steer' }), y('p5', 'PerformActionUsage', { type: 'Turn' }), y('p6', 'PerformActionUsage', { performs: 'Drive', type: 'Seat' }), y('p7', 'PerformActionUsage', { performs: 'ISQ::x' }),
    ], [
      yl('car', 'R', 'Satisfy'), yl('car', 'View', 'Satisfy'), yl('R', 'car', 'Satisfy'), yl('test', 'K', 'Verify'), yl('R', 'View', 'Derivation'), yl('car', 'car', 'Derivation'), yl('Drive', 'Park', 'Include'), yl('Study', 'Park', 'Include'),
      yl('begin', 'On', 'Transition'), yl('On', 'steer', 'Transition'), yl('steer', 'fork', 'Succession'), yl('car', 'On', 'Succession'),
    ]))
    expect(about(hints)).toEqual([
      'sysml.requirement-end r3', 'sysml.requirement-end r4', 'sysml.requirement-end r6', 'sysml.requirement-end r6', 'sysml.include-end r8', 'sysml.actor-owner ghost',
      'sysml.case-typing Drive', 'sysml.case-typing Park', 'sysml.case-typing ghost', 'sysml.case-typing test', 'sysml.transition-end r10', 'sysml.succession-end r12',
      'sysml.perform-action p1', 'sysml.perform-action p3', 'sysml.perform-action p4', 'sysml.perform-action p4', 'sysml.perform-action p6',
    ])
  })

  it('says a filter that was not evaluated on its view, and leaves out what parts have from their definitions (J152)', async () => {
    const undecided = [{ box: 'a', filter: '@Safety', why: 'no name Safety' }, { box: 'gone', filter: 'x', why: 'y' }, { box: 'a__q', filter: 'x', why: 'y' }]
    const ws = ruled([
      y('Def', 'PartDefinition'), y('q', 'PortUsage', { type: 'nope' }, { parent: 'Def' }), y('a', 'PartUsage', { type: 'Def' }), y('a__q', 'PortUsage', { type: 'nope', inherited: 'q' }, { parent: 'a' }), y('b', 'PartUsage'),
    ], [yl('a__q', 'b', 'ConnectionUsage'), yl('a__q', 'b', 'FlowUsage', { item: 'nope', inherited: 'r9' })], [onView('v', ['a', 'a__q', 'b'], { name: 'Safe', sysml: { metaclass: 'ViewUsage', undecided } }), onView('w', ['a'], { sysml: { undecided } })])
    const hints = await hintsOf(ws)
    expect(about(hints)).toEqual(['sysml.name-not-found q', 'sysml.filter-undecided a on v', 'sysml.filter-undecided a on w'])
    expect(hints[1]!.message).toBe("The filter '@Safety' of the view 'Safe' is not evaluated for Part 'a' (no name Safety): it stays on the view")
    expect(hints[2]!.message).toContain("of the view 'view'")
    expect(about(await hintsOf(ws, { view_id: 'v' }))).toEqual(['sysml.filter-undecided a on v'])
  })

  it('checks OCL constraints where its rule set is on, and a stereotype\'s constraints with UML\'s', async () => {
    const constrained = [u('A', 'Class'), u('inv', 'Constraint', { specification: 'inv: self.name = \'B\'' }, { parent: 'A' }), u('Class', 'Metaclass'), u('all', 'Constraint', { specification: 'inv short: self.name.size() > 9' }, { parent: 'Class' })]
    const on = await hintsOf(ruled(constrained))
    expect(about(on)).toEqual(['ocl.invariant A'])
    expect(on[0]).toMatchObject({ severity: 'warning', message: "Class 'A' breaks the invariant short of Metaclass 'Class': self.name.size() > 9" })
    const [off] = await inBoth(ruled(constrained, [], [], { hints: { off: ['ocl'] } }), [], [{ name: 'check_diagram', args: {} }])
    expect(off).toEqual({ answer: { rule_sets: [{ id: 'uml', name: 'UML', on: true }, { id: 'ocl', name: 'OCL', on: false }], hints: [] } })
  })

  it('checks a stereotype\'s constraint on the boxes that have it, with the stereotype\'s own definitions and none of the metaclass\'s', async () => {
    const without = { hints: { off: ['ocl'] } }
    const entity = (specification?: string) => [u('Class', 'Metaclass'), u('Entity', 'Stereotype', { attributes: [{ name: 'rows', type: 'Integer' }] }), u('rule', 'Constraint', specification === undefined ? {} : { specification }, { parent: 'Entity' })]
    const extension = [ul('Entity', 'Class', 'Extension')]
    const marked = u('A', 'Class', { stereotypes: ['Entity'], taggedValues: { Entity: { rows: '0' } } })
    const said = async (specification: string | undefined, more: unknown[] = [marked], rest: Partial<Workspace> = without) => (await hintsOf(ruled([...entity(specification), ...more], extension, [], rest))).filter((hint) => hint.rule === 'uml.stereotype-constraint').map((hint) => `${hint.severity} ${hint.box_id}: ${hint.message}`)
    expect(await said('inv filled: self.rows > 0')).toEqual(["warning A: Class 'A' breaks the invariant filled of «Entity»: self.rows > 0"])
    expect(await said('inv: self.nope > 0')).toEqual([expect.stringMatching(/^info A: Class 'A' cannot be checked against an invariant of «Entity», self\.nope > 0: /)])
    // OCL's own rule set, where it is on, leaves them to UML's.
    expect(await said('inv: self.rows > 0', [marked], {})).toHaveLength(1)
    // Whatever context the text names, and each of them.
    expect(await said('context Entity inv one: self.rows > 0\ncontext Class inv two: self.rows > 1')).toEqual([expect.stringContaining('the invariant one of'), expect.stringContaining('the invariant two of')])
    // A definition of the stereotype is read; one of the metaclass is not laid over its instances.
    expect(await said('def: twice : Integer = self.rows * 2\ninv: self.twice > 0')).toEqual([expect.stringContaining('breaks an invariant of «Entity»: self.twice > 0')])
    const big = u('big', 'Constraint', { specification: 'context Class def: big : Boolean = true' })
    expect(await said('inv: self.base_Class.big', [marked, big])).toEqual([expect.stringMatching(/^info A: /)])
    // No box has the stereotype, the constraint says nothing or does not parse, or UML's rules are off: nothing to say.
    expect(await said('inv: self.rows > 0', [u('A', 'Class')])).toEqual([])
    expect(await said(undefined)).toEqual([])
    expect(await said('inv: (')).toEqual([])
    expect(await said('inv: self.rows > 0', [marked], { hints: { off: ['ocl', 'uml'] } })).toEqual([])
  })

  it('names a call reached through refs in refs by each of them, the innermost first', async () => {
    const message = { id: 'm', kind: 'sync', from: 'ann', to: 'acc', text: 'withdraw(200)' }
    const ref = (at: number) => ({ id: `r${at}`, operator: 'ref', operands: [], text: `Next ${at}`, interaction: `i${at + 1}` })
    const interactions = Object.fromEntries([[ref(0)], [ref(1)], [message]].map((fragments, at) => [`i${at}`, { lifelines: [{ object: 'ann' }, { object: 'acc' }], fragments }])) as unknown as Workspace['interactions']
    const hints = await hintsOf(ruled([
      u('Account', 'Class', { attributes: [{ name: 'balance', type: 'Integer' }], operations: [{ name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }] }] }),
      u('acc', 'InstanceSpecification', { classifier: 'Account', slots: [{ feature: 'balance', value: '100' }] }), u('ann', 'InstanceSpecification'),
      u('Enough', 'Constraint', { specification: 'context Account::withdraw(amount : Integer) pre: amount <= balance' }, { parent: 'Account' }),
    ], [], [], { interactions: interactions! }))
    expect(hints.map((hint) => hint.message).filter((said) => said.includes('Next 0'))).toEqual([expect.stringMatching(/ at the call withdraw\(200\) in ref Next 1 in ref Next 0: amount <= balance$/)])
  })

  it('stops at the core\'s limits with a reason, as the tools of constraints do', () => {
    const deep = `inv: ${'('.repeat(140)}true${')'.repeat(140)}`
    expect(coreUnported(ruled([u('A', 'Class'), u('inv', 'Constraint', { specification: deep }, { parent: 'A' })]), 'check_diagram', {})).toMatch(/^OCL /)
  })

  it('looks for a type among the imports of owners that run round, each owner once', async () => {
    const lib = { unmapped: ['import ISQ::*;'] }
    // The text whose imports count is that of the last owner before the round closes, whichever box is asked.
    const from = (id: string) => ({ origin: { source: id } })
    const sources = { sysmlSources: [{ id: 't1', unmapped: ['import SI::*;'] }, { id: 't2', unmapped: ['import ScalarValues::*;'] }] } as unknown as Partial<Workspace>
    const typed = async (objects: unknown[], lines: unknown[], rest: Partial<Workspace> = {}) => (await hintsOf(ruled(objects, lines, [], rest))).map((hint) => hint.message).filter((said) => said.includes("'nope'"))
    const [found, missing] = [(library: string) => expect.stringContaining(`from the standard library (${library})`), expect.stringContaining('is not found')]
    expect(await typed([y('A', 'PartDefinition'), y('b', 'PartUsage', { type: 'nope' }, { parent: 'A' })], [yl('b', 'A', 'FeatureMembership')])).toEqual([missing])
    expect(await typed([y('A', 'PartDefinition', lib), y('b', 'PartUsage', { type: 'nope' }, { parent: 'A' })], [yl('b', 'A', 'FeatureMembership')])).toEqual([found('ISQ')])
    // A box that owns itself, and three in a round with the box asked outside of it.
    expect(await typed([y('A', 'PartUsage', { type: 'nope', ...lib })], [yl('A', 'A', 'FeatureMembership')])).toEqual([found('ISQ')])
    const three = [yl('A', 'B', 'FeatureMembership'), yl('B', 'C', 'FeatureMembership'), yl('C', 'A', 'FeatureMembership')]
    expect(await typed([y('A', 'PartUsage', from('t1')), y('B', 'PartUsage', from('t2')), y('C', 'PartUsage'), y('d', 'PartUsage', { type: 'nope' }, { parent: 'A' })], three, sources)).toEqual([found('ScalarValues')])
  })
})
