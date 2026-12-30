// Every tool that takes a text, with signs no font of the core has, whose widths the core asks the client for (#119,
// #105): asked before anything is changed, so that no tool changes the session and then answers with an error.
// Each call starts without any widths (`fromNoWidths`, sessionWorld.ts) and is compared with the web app's own.
import { emptyWorkspace } from '@drillgram/model'
import type { WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { agentTools } from '../../../../apps/web/src/lib/agentTools'
import { STRANGE, answerOf, askedWidths, core, handMade, ids, inBoth, measured, shop } from './sessionWorld'
import { clientCounting } from './coreMeasure'
import type { Call, Said } from './sessionWorld'

/** `one ≤ Ωμέγα`. */
const words = (one: string) => `${one} ${STRANGE}`
type Next = Call | ((said: Said[]) => Call)
const id = (said: Said[], at: number, key = 'id') => String(answerOf(said[at])[key])

/** The tools that take a text a view, its key or a list shows, each called with such signs, on a workspace that shows some. */
const SCRIPTS: Record<string, () => Promise<{ said: Said[]; calls: readonly Next[] }>> = {
  boxes: async () => {
    const [s, b] = ids() as [string, string]
    return run([...shop], [
      { name: 'add_box', args: { name: words('Pay'), kind: 'container', technology: words('Go'), description: words('Pays') } },
      { name: 'add_box', args: { name: 'Plain', description: words('Takes the orders and pays them through the bank, then ships them.'), at: { x: 100, y: 500 } } },
      { name: 'add_box', args: { name: 'orders', shape: 'table', columns: [{ name: words('id'), type: words('uuid'), key: 'primary' }] } },
      { name: 'add_box', args: { name: 'Note', shape: 'stickyNote', description: words('Ask legal') } },
      { name: 'edit_box', args: { box_id: s, description: words('Sells') } },
      { name: 'edit_box', args: { box_id: b, name: words('Buyer') } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'container', technology: words('Rust') } },
      { name: 'tag_box', args: { box_id: s, group: words('Team'), tag: words('Shop') } },
      { name: 'add_relationship', args: { from: b, to: s, label: words('Buys'), technology: words('HTTPS') } },
      (said) => ({ name: 'edit_relationship', args: { relationship_id: id(said, 8), label: words('Pays') } }),
      { name: 'group_boxes', args: { box_ids: [s], name: words('Zone'), description: words('Region') } },
      (said) => ({ name: 'edit_group', args: { group_id: id(said, 10), name: words('Area') } }),
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'set_key_meaning', args: { entry_id: (answerOf(said[12])['key'] as { id: string }[])[0]!.id, meaning: words('Ours') } }),
      { name: 'arrange_diagram', args: {} },
      { name: 'export_diagram', args: { format: 'svg' } },
      { name: 'drag_boxes', args: { moves: [{ box_id: s, x: 3000, y: 3000 }] } },
      { name: 'pull_box', args: { box_id: s, x: 3000, y: 3000, width: 400, height: 320 } },
      { name: 'where_box_lands', args: { box_id: s, x: 200, y: 200 } },
      { name: 'add_comment', args: { text: words('Why'), box_id: s } },
      (said) => ({ name: 'reply_to_comment', args: { thread_id: id(said, 19), text: words('Because') } }),
      { name: 'read_workspace', args: {} },
      (said) => ({ name: 'rename_tag', args: { tag_id: tagsOf(said, 21).tag, name: words('Store') } }),
      (said) => ({ name: 'rename_tag_group', args: { group_id: tagsOf(said, 21).group, name: words('Teams') } }),
      { name: 'add_decision', args: { title: words('Use Postgres'), context: words('A store'), box_ids: [s] } },
      { name: 'edit_decision', args: { number: 1, title: words('Use SQLite') } },
      { name: 'search_icons', args: { query: words('postgresql') } },
      { name: 'import_icons', args: { set: { prefix: 'mine', name: words('Mine'), licence: words('MIT') }, icons: [{ name: 'a', svg: '<svg viewBox="0 0 9 9"><path d="M0 0h1"/></svg>' }] } },
    ])
  },
  // Until 2026-12-29 a box with one of these in its name or description was not saved: `{unported}`.
  scripts: async () => run([...shop], ['Paid ✓ 😀', '订单服务，数据库。', 'データベース「注文」', '데이터베이스 결제를', 'ระบบชำระเงินออนไลน์', 'ការបញ្ជាទិញ ລະບົບ ဝန်ဆောင်မှု', 'Daten\u00adbank\u2003x'].flatMap((signs, i) => [
    { name: 'add_box', args: { name: signs, description: `${signs} `.repeat(12).trim(), at: { x: 300 * i, y: 900 } } },
    { name: 'edit_box', args: { box_id: ids()[0], name: signs, description: `Sells ${signs}` } },
  ])),
  views: async () => {
    const [s, b] = ids() as [string, string]
    return run([...shop, { type: 'connected', view: 'landscape', from: b, to: s } as WorkspaceEvent], [
      { name: 'create_view', args: { name: words('Runtime'), copy: true } },
      (said) => ({ name: 'rename_view', args: { view_id: id(said, 0), name: words('Production') } }),
      { name: 'create_flow', args: { name: words('Checkout') } },
      { name: 'read_workspace', args: {} },
      { name: 'add_flow_step', args: { relationship_id: 'c1', text: words('Pays'), technology: words('HTTPS') } },
      (said) => ({ name: 'edit_flow_step', args: { step_id: id(said, 4), text: words('Refunds') } }),
      { name: 'arrange_diagram', args: {} },
      { name: 'create_interaction', args: { name: words('Order'), lifeline_box_ids: [b, s] } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: words('buy') } },
      (said) => ({ name: 'edit_message', args: { message_id: id(said, 8), text: words('pay') } }),
      (said) => ({ name: 'add_fragment', args: { operator: 'opt', operands: [{ guard: words('paid'), message_ids: [id(said, 8)] }] } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: id(said, 10), guards: [words('due')] } }),
      (said) => ({ name: 'create_view', args: { name: words('Times'), interaction_id: id(said, 7, 'interaction_id'), notation: 'umlTiming' } }),
      { name: 'add_state_change', args: { lifeline_id: s, at: 2, state: words('Busy') } },
      (said) => ({ name: 'edit_state_change', args: { state_change_id: id(said, 13), state: words('Idle') } }),
      { name: 'add_time_constraint', args: { lifeline_id: s, from: 1, to: 3, text: words('{0..5}') } },
    ])
  },
  uml: async () => {
    const ws = handMade([
      { id: 'c', kind: 'code', name: 'Order', technology: 'UML class', uml: { metaclass: 'Class' } },
      { id: 'm', kind: 'component', name: 'Machine', uml: { metaclass: 'State' } },
      { id: 'n', kind: 'component', name: 'Inner', uml: { metaclass: 'State' } },
    ])
    return run([], [
      { name: 'add_port', args: { box_id: 'c', name: words('api') } },
      { name: 'define_stereotype', args: { profile: words('Persistence'), name: words('Entity'), extends: ['Class'], tags: [{ name: 'table', type: 'String' }] } },
      { name: 'apply_stereotype', args: { box_id: 'c', stereotype: words('Entity'), tagged_values: { table: words('orders') } } },
      { name: 'add_constraint', args: { box_id: 'c', specification: "inv: 'Ωμέγα' <> ''", name: words('Named') } },
      (said) => ({ name: 'edit_constraint', args: { constraint_id: id(said, 3), name: words('Renamed') } }),
      { name: 'move_box_into', args: { box_id: 'n', into_box_id: 'm' } },
      { name: 'open_view', args: { inside_box_id: 'm' } },
      { name: 'add_region', args: { box_id: 'm', box_ids: ['n'], name: words('Left') } },
    ], ws)
  },
  imports: async () => run([...shop], [
    { name: 'import_diagram', args: { format: 'mermaid', text: `flowchart TD\n  A["${words('Till')}"] -->|"${words('pays')}"| B["${words('Bank')}"]\n` } },
    { name: 'import_sysml', args: { text: `package P {\n  part def Wheel { doc /* ${words('Turns')} */ }\n  part def Car { part w : Wheel; }\n}\n` } },
    { name: 'compare_with_compose', args: { box_id: ids()[0], text: `services:\n  "${words('web')}":\n    image: nginx\n` } },
  ]),
}

async function run(events: readonly WorkspaceEvent[], calls: readonly Next[], base = emptyWorkspace()) {
  return { said: await inBoth(base, events, calls), calls }
}
function tagsOf(said: Said[], at: number) {
  const [group] = answerOf(said[at])['tag_groups'] as { id: string; tags: { id: string }[] }[]
  return { group: group!.id, tag: group!.tags[0]!.id }
}

/**
 * The tools that take ids, places, looks and numbers alone, and those whose texts are files or a course of the client's.
 * They are held to the same by `runFamilies`; a new tool is put here or into `SCRIPTS`.
 */
const WITHOUT_TEXT = [
  'read_model_graph find_usages read_dependency_matrix read_requirements delete_boxes set_box_color resize_box attach_note detach_note untag_box',
  'delete_tag delete_tag_group leave_off_view show_on_view_again remove_boxes_from_view place_box duplicate_boxes move_boxes set_box_icons',
  'remove_icon_set set_relationship_color set_relationship_line delete_relationships ungroup_boxes delete_group move_flow_step delete_flow_step',
  'set_enclosing_boundary set_flow_style move_message delete_message delete_fragment delete_state_change delete_time_constraint set_timeline',
  'set_view_notation delete_view load_example gather_workspaces update_from_sources read_comments resolve_comment delete_comment list_decisions',
  'read_decision link_decision unlink_decision supersede_decision delete_decision check_diagram ignore_hint switch_hints read_history move_history delete_constraint',
  'check_constraints list_tutorials start_tutorial tutorial_status check_tutorial_step solve_tutorial_step load_tutorial_checkpoint',
].join(' ').split(' ')

describe('the widths of texts no font of the core draws (#119)', () => {
  const called = new Set<string>()
  for (const [what, script] of Object.entries(SCRIPTS)) {
    it(`are asked for before anything is changed: ${what}`, async () => {
      const { said, calls } = await script()
      calls.forEach((next, i) => {
        const call = typeof next === 'function' ? next(said) : next
        if ('name' in call) {
          called.add(call.name)
          expect(said[i], `${call.name} ${i}`).toHaveProperty('answer')
        }
      })
    })
  }

  it('are asked for by the tools that size a card or lay a view out, and every tool that takes a text was called', () => {
    for (const tool of ['add_box', 'edit_box', 'arrange_diagram', 'export_diagram', 'drag_boxes', 'where_box_lands', 'import_diagram']) expect(askedWidths.get(tool) ?? 0, tool).toBeGreaterThan(0)
    expect(Object.keys(agentTools).filter((tool) => !called.has(tool)).sort()).toEqual([...WITHOUT_TEXT].sort())
  })

  it('keep a box and the history as they were until the client answers, and the change is made once', () => {
    const client = clientCounting(measured).measure
    for (const [name, args] of [['add_box', { name: 'Pay', description: words('Pays') }], ['edit_box', { box_id: ids()[0], description: words('Sells') }]] as const) {
      const handle = core.sessions.open({ history: { base: emptyWorkspace(), log: shop.map((event) => ({ at: '2026-12-21T12:00:00.000Z', event })), cursor: 2, comments: [] } })
      if (typeof handle !== 'number') throw new Error('no session')
      core.text.forget()
      const lengths: number[] = []
      const answer = core.sessions.tool(handle, name, args, { at: '2026-12-21T12:00:00.000Z' }, (runs) => {
        lengths.push(core.sessions.state(handle).length)
        return client(runs)
      })
      expect(answer).toHaveProperty('answer')
      expect(lengths.length).toBeGreaterThan(0)
      expect(new Set(lengths)).toEqual(new Set([2]))
      expect(core.sessions.state(handle).length).toBe(3)
      core.sessions.free(handle)
    }
  })
})
