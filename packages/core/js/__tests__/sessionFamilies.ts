// The families of tool calls that several of the session's specs draw from (#119, sessionWorld.ts):
// a later one mixes its own calls with those before. Each is given a random stream and the
// workspace with its open view, and answers with a call; `…_STARTS` makes a workspace of the corpus
// one with something to call it on.
import { BOX_SHAPES, DECISION_STATUSES, ELEMENT_KINDS, FILL_COLOURS, GROUP_STYLES, INTERACTION_OPERATORS, LINE_COLOURS, MESSAGE_KINDS, PSEUDOSTATE_KINDS, ROOT_VIEW_ID, SYSML_METACLASSES, UML_METACLASSES, VIEW_NOTATIONS, applyEvent, combinedFragments, interactionMessages, interactionOfView } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { keyList } from '../../../../apps/web/src/export/key'
import { Reference, pick, someOf, placeOf } from './sessionWorld'
import type { Said, Call, FamilyOf, Prepare, Answered } from './sessionWorld'

/** A part of a diagram to export (J201): around boxes by id, by name or by some of a name, or an area. */
const partOf = (random: () => number, ws: Workspace) => {
  if (random() < 0.4) return { area: { x: Math.floor(random() * 1600) - 400, y: Math.floor(random() * 1200) - 300 + pick(random, [0, 0.25]), width: 1 + Math.floor(random() * 900), height: 1 + Math.floor(random() * 700) } }
  const said = () => {
    const box = pick(random, ws.model.objects.concat({ id: 'nobody', name: 'Nobody' } as (typeof ws.model.objects)[0]))
    return pick(random, [box.id, box.name, box.name.toUpperCase(), box.name.slice(0, 3)])
  }
  return { boxes: Array.from({ length: 1 + Math.floor(random() * 3) }, said) }
}

/** The families of calls (the issue's slices name more later): each makes the next call from what the session shows now. */
export const FAMILIES = {
  /** Views opened by id and by the box they are inside, ids that are none, then read. */
  navigate: (random: () => number, ws: Workspace, open: string): Call => {
    const view = ws.views.find((one) => one.id === open) ?? ws.views[0]!
    const boxes = Object.keys(view.positions)
    const roll = random()
    if (roll < 0.3) return { name: 'read_diagram', args: {} }
    if (roll < 0.55) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    if (roll < 0.85 && boxes.length > 0) return { name: 'open_view', args: { inside_box_id: pick(random, boxes) } }
    if (roll < 0.9) return { name: 'open_view', args: { inside_box_id: pick(random, ws.model.objects.map((o) => o.id).concat('nobody')) } }
    return { name: 'open_view', args: { view_id: pick(random, ['nowhere', 'landscape', ` ${view.id}`]) } }
  },
  /** Travel in the history and read it. */
  history: (random: () => number, _ws: Workspace, _open: string, length: number): Call => {
    const roll = random()
    if (roll < 0.25) return { name: 'move_history', args: { action: 'undo' } }
    if (roll < 0.4) return { name: 'move_history', args: { action: 'redo' } }
    if (roll < 0.65) return { name: 'move_history', args: { action: 'go_to', position: Math.floor(random() * (length + 4)) - 1 } }
    if (roll < 0.9) return { name: 'read_history', args: random() < 0.3 ? {} : { after: Math.floor(random() * (length + 2)), limit: 1 + Math.floor(random() * 30) } }
    return { name: 'read_diagram', args: {} }
  },
  /** The whole workspace read, a view opened, read again. */
  workspace: (random: () => number, ws: Workspace): Call => {
    const roll = random()
    if (roll < 0.5) return { name: 'read_workspace', args: {} }
    if (roll < 0.75) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'read_diagram', args: {} }
  },
  /** The reader's lens (J12), sticky notes hidden (J69) and the lock (J66), then read and drawn. */
  lens: (random: () => number, ws: Workspace): Call => {
    const roll = random()
    const tags = (ws.tags ?? []).flatMap((group) => group.tags.map((tag) => tag.id))
    if (roll < 0.35) {
      const some = () => tags.filter(() => random() < 0.3).concat(random() < 0.1 ? ['no-such-tag'] : [])
      const perspective = random() < 0.5 ? undefined : pick(random, [...(ws.tags ?? []).map((group) => group.id), 'no-such-group'])
      return { set: { lens: { focus: some(), hidden: some(), ...(perspective !== undefined && { perspective }) }, notesHidden: random() < 0.4, locked: random() < 0.4 } }
    }
    if (roll < 0.6) return { name: 'read_diagram', args: {} }
    if (roll < 0.8) return { name: 'export_diagram', args: { format: 'svg' } }
    return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
  },
  /** The diagram drawn as SVG, the icons' titles and pictures as the client has them. */
  export: (random: () => number, ws: Workspace): Call => {
    const roll = random()
    if (roll < 0.15) {
      const names = [...new Set(ws.model.objects.flatMap((o) => o.icons ?? []))]
      const some = names.filter(() => random() < 0.6)
      return { set: { given: { iconTitles: Object.fromEntries(some.map((name) => [name, `${name} & title`])), icons: Object.fromEntries(some.filter(() => random() < 0.7).map((name) => [name, `data:image/svg+xml;base64,${name}`])) } } }
    }
    if (roll < 0.35) return { name: 'export_diagram', args: { format: 'svg' } }
    if (roll < 0.6) return { name: 'export_diagram', args: { format: 'svg', ...partOf(random, ws) } }
    if (roll < 0.7) return { name: 'export_diagram', args: { format: pick(random, ['mermaid', 'd2', 'plantuml', 'png', 'xmi', 'sysml', 'markdown', 'svgz']) } }
    return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
  },
  /** Arguments the schemas refuse, and tools that are none. */
  arguments: (random: () => number): Call => {
    const odd = [undefined, null, '', ' ', 'x'.repeat(501), 5, -1, 1.5, 1e300, -1e300, true, [], ['a'], {}, { length: 0 }]
    const name = pick(random, ['read_diagram', 'read_workspace', 'open_view', 'read_history', 'move_history', 'export_diagram', 'nope', 'Read_diagram', '__proto__', 'toString', 'constructor'])
    const keys = ['view_id', 'inside_box_id', 'after', 'limit', 'action', 'position', 'format', 'extra', 'size', 'boxes', 'area']
    const args: Record<string, unknown> = {}
    for (const key of keys) if (random() < 0.3) args[key] = random() < 0.4 ? pick(random, ['landscape', 'undo', 'redo', 'go_to', 'svg', 0, 3]) : pick(random, odd)
    return { name, args: random() < 0.1 ? pick(random, odd) : args }
  },
} as const

/** Text an agent may send: plain, padded, empty, blank, too long, beyond ASCII, over lines. */
const TEXTS = ['Shop', '  Web app  ', 'Payments', 'Ümlaut café', 'Order 𝒳', 'a b', '', '   ', 'x'.repeat(201), 'Line one\nline two', 'Stock', 'ﬁle ½']
/** What a card says: nothing, plain, long enough to wrap, padded, Markdown now and then, too long. */
export const DESCRIPTIONS = ['', 'Sells books', 'Takes the orders and pays them through the bank, then ships the books to the buyer by post.', '  padded text  ', 'Two\n\nparagraphs', 'A well-known, long-lived service — the oldest one', '**bold**', 'x'.repeat(20_001)]
const KINDS = [...ELEMENT_KINDS, 'nope'] as const
const SHAPES = [...BOX_SHAPES, '', 'blob'] as const

/** The open view, its cards, the model's boxes and a box an agent names: mostly on the view, now and then elsewhere or none. */
export function around(random: () => number, ws: Workspace, open: string) {
  const view = ws.views.find((one) => one.id === open) ?? ws.views.find((one) => one.id === ROOT_VIEW_ID) ?? ws.views[0]!
  const cards = Object.keys(view.positions)
  const all = ws.model.objects.map((o) => o.id)
  const box = () => (cards.length > 0 && random() < 0.85 ? pick(random, cards) : pick(random, [...all, 'nobody']))
  const boxes = () => (cards.length > 0 && random() < 0.9 ? someOf(random, cards) : someOf(random, [...all, 'nobody']))
  return { view, cards, all, box, boxes }
}

/** A box as add_box gets it: a name and a kind, text, an outline and a place, each now and then. */
function boxArgs(random: () => number): Record<string, unknown> {
  const args: Record<string, unknown> = { name: random() < 0.85 ? pick(random, ['Shop', 'Web app', 'Payments', 'Bank', 'Stock', '  Queue  ']) : pick(random, TEXTS) }
  if (random() < 0.8) args['kind'] = random() < 0.95 ? pick(random, ELEMENT_KINDS) : 'nope'
  if (random() < 0.4) args['description'] = pick(random, DESCRIPTIONS)
  if (random() < 0.25) args['technology'] = pick(random, ['Go', '  Rust  ', '', 'x'.repeat(201)])
  if (random() < 0.15) args['external'] = random() < 0.9 ? random() < 0.5 : 'yes'
  if (random() < 0.25) args['shape'] = pick(random, SHAPES)
  if (random() < 0.05) args['instances'] = pick(random, ['1..10', '', '3'])
  if (random() < 0.7) args['at'] = placeOf(random)
  return args
}

/** The families of slice 2: boxes and lines, mixed with slice 1's reads and moves. */
export const EDITS = {
  /** Boxes added, edited, placed, sized, moved, moved into others, deleted, copied, of another kind, coloured, ported. */
  boxes: (random, ws, open) => {
    const { view, cards, all, box, boxes } = around(random, ws, open)
    const roll = random()
    if (roll < 0.2) return { name: 'add_box', args: boxArgs(random) }
    if (roll < 0.3) {
      const args: Record<string, unknown> = { box_id: box() }
      if (random() < 0.4) args['name'] = pick(random, TEXTS)
      if (random() < 0.6) args['description'] = pick(random, DESCRIPTIONS)
      if (random() < 0.2) args['technology'] = pick(random, ['Go', '', '  Java  '])
      if (random() < 0.15) args['shape'] = pick(random, SHAPES)
      if (random() < 0.1) args['external'] = random() < 0.5
      if (random() < 0.05) args['instances'] = pick(random, ['2', ''])
      return { name: 'edit_box', args }
    }
    if (roll < 0.36) return { name: 'place_box', args: { box_id: pick(random, [...all, 'nobody']), ...(random() < 0.5 && { at: placeOf(random) }) } }
    if (roll < 0.42) return { name: 'resize_box', args: { box_id: box(), width: pick(random, [220, 240, 300, 600, 40, 39, 5001, 260.5]), height: pick(random, [120, 160, 200, 480, 40, 39]) } }
    if (roll < 0.5) return { name: 'move_boxes', args: { moves: (cards.length > 0 ? someOf(random, cards) : ['nobody']).map((id) => ({ box_id: id, ...placeOf(random) })) } }
    if (roll < 0.55) return { name: 'move_box_into', args: { box_id: box(), ...(random() < 0.7 && { into_box_id: pick(random, [...all, 'nobody']) }) } }
    if (roll < 0.6) return { name: 'delete_boxes', args: { box_ids: boxes() } }
    if (roll < 0.66) return { name: 'duplicate_boxes', args: { box_ids: boxes() } }
    if (roll < 0.72) {
      return { name: 'change_box_kind', args: { box_id: box(), kind: pick(random, KINDS), ...(random() < 0.3 && { shape: pick(random, BOX_SHAPES) }), ...(random() < 0.2 && { technology: pick(random, ['Go', '', '  Rust  ']) }) } }
    }
    if (roll < 0.77) return { name: 'set_box_color', args: { box_id: box(), color: pick(random, [...FILL_COLOURS, null, 'black']) } }
    if (roll < 0.81) {
      const owner = view.scope !== undefined && random() < 0.25 ? view.scope : box()
      return { name: 'add_port', args: { box_id: owner, name: pick(random, ['api', ' in ', 'out', '']), ...(random() < 0.5 && { at: placeOf(random) }), ...(random() < 0.3 && { uml: { type: 'Api', multiplicity: ' 1..* ', provided: ['IOrder'], required: [] } }) } }
    }
    if (roll < 0.85) return { name: 'find_usages', args: { box_id: pick(random, [...all, 'nobody']) } }
    if (roll < 0.9) return { name: 'open_view', args: random() < 0.6 && cards.length > 0 ? { inside_box_id: pick(random, cards) } : { view_id: pick(random, ws.views).id } }
    if (roll < 0.95) return { name: 'read_diagram', args: {} }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Relationships drawn, labelled, coloured, dashed, deleted. */
  lines: (random, ws, open) => {
    const { view, cards, box } = around(random, ws, open)
    const lines = [...view.connections, ...ws.model.connections.map((c) => c.id)]
    const line = () => (lines.length > 0 && random() < 0.9 ? pick(random, lines) : 'c-nope')
    const roll = random()
    if (roll < 0.3) {
      const from = box()
      const to = random() < 0.1 ? from : box()
      return { name: 'add_relationship', args: { from, to, ...(random() < 0.6 && { label: pick(random, ['Uses', '  Reads from  ', '', 'x'.repeat(201), 'Pays 𝒳']) }), ...(random() < 0.3 && { technology: pick(random, ['HTTPS', '', ' gRPC ']) }) } }
    }
    if (roll < 0.45) {
      const args: Record<string, unknown> = { relationship_id: line() }
      if (random() < 0.7) args['label'] = pick(random, ['Calls', '', ' Sends ', 'x'.repeat(201)])
      if (random() < 0.4) args['technology'] = pick(random, ['JSON', '', 'Kafka'])
      if (random() < 0.08) args['uml'] = null
      if (random() < 0.05) args['sysml'] = null
      return { name: 'edit_relationship', args }
    }
    if (roll < 0.55) return { name: 'set_relationship_color', args: { relationship_id: line(), color: pick(random, [...LINE_COLOURS, null, 'grey']) } }
    if (roll < 0.65) return { name: 'set_relationship_line', args: { relationship_id: line(), line: pick(random, ['solid', 'dashed', 'dotted', 'wavy']) } }
    if (roll < 0.73) return { name: 'delete_relationships', args: { relationship_ids: lines.length > 0 ? someOf(random, lines) : ['c-nope'] } }
    if (roll < 0.83) return { name: 'read_diagram', args: {} }
    if (roll < 0.9 || cards.length < 2) return { name: 'add_box', args: boxArgs(random) }
    if (roll < 0.95) return { name: 'read_history', args: { after: 0, limit: 100 } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Tags given and taken, renamed and deleted, with their groups (J12). */
  tags: (random, ws, open) => {
    const { box } = around(random, ws, open)
    const groups = ws.tags ?? []
    const tags = groups.flatMap((group) => group.tags.map((tag) => tag.id))
    const tag = () => (tags.length > 0 && random() < 0.9 ? pick(random, tags) : 'tag-nope')
    const group = () => (groups.length > 0 && random() < 0.9 ? pick(random, groups).id : 'group-nope')
    const roll = random()
    if (roll < 0.35) return { name: 'tag_box', args: { box_id: box(), group: pick(random, ['Team', 'Ownership', ' Team ', 'Layer', '', 'Ümlaut']), tag: pick(random, ['Red', 'Blue', ' Red ', 'A', '', 'x'.repeat(201)]) } }
    if (roll < 0.47) return { name: 'untag_box', args: { box_id: box(), tag_id: tag() } }
    if (roll < 0.57) return { name: 'rename_tag', args: { tag_id: tag(), name: pick(random, ['Green', ' Blue ', 'Red', '']) } }
    if (roll < 0.65) return { name: 'rename_tag_group', args: { group_id: group(), name: pick(random, ['Owners', ' Team ', 'Layer', '']) } }
    if (roll < 0.72) return { name: 'delete_tag', args: { tag_id: tag() } }
    if (roll < 0.77) return { name: 'delete_tag_group', args: { group_id: group() } }
    if (roll < 0.88) return { name: 'read_workspace', args: {} }
    if (roll < 0.94) return { set: { lens: { focus: tags.filter(() => random() < 0.3), hidden: tags.filter(() => random() < 0.2) } } }
    return { name: 'read_diagram', args: {} }
  },
  /** Frames around boxes, edited, nested, taken away; sticky notes stuck on boxes and taken off (J69). */
  groups: (random, ws, open) => {
    const { view, cards, box, boxes } = around(random, ws, open)
    const frames = (view.groups ?? []).map((group) => group.id)
    const frame = () => (frames.length > 0 && random() < 0.9 ? pick(random, frames) : 'g-nope')
    const notes = cards.filter((id) => ws.model.objects.find((o) => o.id === id)?.shape === 'stickyNote')
    const roll = random()
    if (roll < 0.28) {
      const args: Record<string, unknown> = { box_ids: boxes() }
      if (random() < 0.7) args['name'] = pick(random, ['Frame', 'Cloud', ' Frame ', '', 'x'.repeat(201)])
      if (random() < 0.4 || args['name'] === undefined) args['style'] = random() < 0.9 ? pick(random, GROUP_STYLES) : 'nope'
      if (random() < 0.2) args['description'] = pick(random, ['Our part', '', ' padded '])
      if (random() < 0.2) args['color'] = pick(random, LINE_COLOURS)
      if (random() < 0.2) args['opacity'] = pick(random, [0, 10, 55, 100, 101, 2.5])
      if (random() < 0.05) delete args['name'], delete args['style']
      return { name: 'group_boxes', args }
    }
    if (roll < 0.42) {
      const args: Record<string, unknown> = { group_id: frame() }
      if (random() < 0.4) args['name'] = pick(random, ['Renamed', ' Frame ', ''])
      if (random() < 0.2) args['description'] = pick(random, ['About it', ''])
      if (random() < 0.25) args['style'] = pick(random, [...GROUP_STYLES, '', 'nope'])
      if (random() < 0.25) args['color'] = pick(random, [...LINE_COLOURS, ''])
      if (random() < 0.2) args['opacity'] = pick(random, [0, 30, 100])
      if (random() < 0.3) args['parent_group_id'] = random() < 0.8 && frames.length > 0 ? pick(random, [...frames, '']) : 'g-nope'
      return { name: 'edit_group', args }
    }
    if (roll < 0.5) return { name: 'ungroup_boxes', args: { box_ids: boxes() } }
    if (roll < 0.56) return { name: 'delete_group', args: { group_id: frame() } }
    if (roll < 0.66) return { name: 'add_box', args: { name: 'Note', kind: 'box', shape: 'stickyNote', description: pick(random, ['Remember the bank', '# Title\nmore', '', '- a list item']), at: placeOf(random) } }
    if (roll < 0.76) return { name: 'attach_note', args: { note_id: notes.length > 0 && random() < 0.85 ? pick(random, notes) : box(), box_id: box() } }
    if (roll < 0.82) return { name: 'detach_note', args: { note_id: notes.length > 0 && random() < 0.85 ? pick(random, notes) : box() } }
    if (roll < 0.94) return { name: 'read_diagram', args: {} }
    return { name: 'export_diagram', args: { format: 'svg' } }
  },
  /** Views made, renamed, deleted; boxes left off and shown again, taken off a view; notation, boundary, the key's meanings (J92). */
  views: (random, ws, open, _length, reference) => {
    const { view, cards, box, boxes } = around(random, ws, open)
    const named = ws.views.filter((one) => one.name !== undefined).map((one) => one.id)
    const anyView = () => (random() < 0.8 && named.length > 0 ? pick(random, named) : pick(random, [...ws.views.map((one) => one.id), 'nowhere']))
    const roll = random()
    if (roll < 0.14) return { name: 'create_view', args: { name: pick(random, ['Deployment', ' Payments ', 'Ümlaut', '', 'x'.repeat(201)]), ...(random() < 0.5 && { copy: random() < 0.6 }) } }
    if (roll < 0.19) {
      const top = Object.keys(ws.views.find((one) => one.id === ROOT_VIEW_ID)?.positions ?? {})
      return { name: 'create_view', args: { context_of: top.length > 0 && random() < 0.8 ? pick(random, top) : box() } }
    }
    if (roll < 0.26) return { name: 'rename_view', args: { view_id: anyView(), name: pick(random, ['Renamed', ' Spaced ', '', 'Ümlaut']) } }
    if (roll < 0.31) return { name: 'delete_view', args: { view_id: anyView() } }
    if (roll < 0.39) return { name: 'leave_off_view', args: { box_ids: boxes() } }
    if (roll < 0.45) return { name: 'show_on_view_again', args: { box_id: (view.leftOff ?? []).length > 0 && random() < 0.8 ? pick(random, view.leftOff!) : box() } }
    if (roll < 0.52) return { name: 'remove_boxes_from_view', args: { box_ids: boxes() } }
    if (roll < 0.59) return { name: 'set_view_notation', args: { notation: pick(random, [...VIEW_NOTATIONS, 'none', 'c4', 'c4', 'none', 'uml']) } }
    if (roll < 0.64) return { name: 'set_enclosing_boundary', args: { shown: random() < 0.95 ? random() < 0.5 : 'yes' } }
    if (roll < 0.74) {
      const entries = keyList(reference.editor.diagramKey()).map((entry) => entry.id)
      return { name: 'set_key_meaning', args: { entry_id: entries.length > 0 && random() < 0.9 ? pick(random, entries) : 'kind:nope', meaning: pick(random, ['Changes in this release', '', '  Async via Kafka  ', 'x'.repeat(301)]) } }
    }
    if (roll < 0.86) {
      // A box that stands in another: the view inside it has a boundary to draw (J96).
      const nested = ws.model.objects.filter((one) => one.parent !== undefined && ws.model.objects.some((parent) => parent.id === one.parent)).map((one) => one.id)
      if (nested.length > 0 && random() < 0.3) return { name: 'open_view', args: { inside_box_id: pick(random, nested) } }
      return { name: 'open_view', args: random() < 0.7 ? { view_id: anyView() } : { inside_box_id: cards.length > 0 ? pick(random, cards) : 'nobody' } }
    }
    if (roll < 0.93) return { name: 'read_diagram', args: {} }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Arguments the schemas of slice 2 refuse, mixed with ones they take. */
  editArguments: (random) => {
    const odd = [undefined, null, '', ' ', 'x'.repeat(501), 5, -1, 1.5, 39, 5001, 1e300, true, [], [''], ['a', 'a'], {}, { x: 1 }, 'none', 'solid']
    const name = pick(random, [...EDIT_TOOLS, 'add_boxes', 'Edit_box'])
    const keys = ['box_id', 'box_ids', 'name', 'kind', 'description', 'technology', 'instances', 'external', 'shape', 'columns', 'at', 'width', 'height', 'color', 'note_id', 'tag_id', 'group', 'tag', 'group_id', 'moves', 'from', 'to', 'label', 'relationship_id', 'relationship_ids', 'line', 'style', 'opacity', 'parent_group_id', 'view_id', 'copy', 'context_of', 'notation', 'shown', 'entry_id', 'meaning', 'into_box_id', 'extra']
    const args: Record<string, unknown> = {}
    for (const key of keys) if (random() < 0.12) args[key] = random() < 0.4 ? pick(random, ['landscape', 'box', 'red', 'dashed', 'c4', 0, 300, true, [{ box_id: 'a', x: 0, y: 0 }], [{ name: 'id', key: 'primary' }]]) : pick(random, odd)
    return { name, args: random() < 0.05 ? pick(random, odd) : args }
  },
} satisfies Record<string, FamilyOf>

/** The tools of slice 2 (#119): boxes and lines. */
export const EDIT_TOOLS = [
  'add_box', 'edit_box', 'delete_boxes', 'set_box_color', 'resize_box', 'attach_note', 'detach_note', 'add_port', 'tag_box', 'untag_box', 'rename_tag',
  'delete_tag', 'rename_tag_group', 'delete_tag_group', 'leave_off_view', 'show_on_view_again', 'remove_boxes_from_view', 'place_box', 'duplicate_boxes',
  'move_boxes', 'add_relationship', 'edit_relationship', 'set_relationship_color', 'set_relationship_line', 'delete_relationships', 'group_boxes',
  'edit_group', 'ungroup_boxes', 'delete_group', 'create_view', 'set_key_meaning', 'set_enclosing_boundary', 'set_view_notation', 'rename_view',
  'delete_view', 'move_box_into', 'change_box_kind', 'find_usages',
] as const

/** The tools of slice 3a (#119): comments, decisions, stereotypes, a constraint deleted, the model's reads. */
export const ABOUT_TOOLS = [
  'read_comments', 'add_comment', 'reply_to_comment', 'resolve_comment', 'delete_comment',
  'list_decisions', 'read_decision', 'add_decision', 'edit_decision', 'link_decision', 'unlink_decision', 'supersede_decision', 'delete_decision',
  'define_stereotype', 'apply_stereotype', 'delete_constraint',
  'read_model_graph', 'read_dependency_matrix', 'read_requirements',
] as const

/** What a box is in UML, given whole: classifiers with compartments, signs, refinements and names that fail, text to trim. */
const UML_GIVEN: unknown[] = [
  { metaclass: 'Class', attributes: [{ name: ' id ', type: 'Integer', visibility: 'private', isReadOnly: true }], operations: [{ name: 'pay', parameters: [{ name: 'amount', type: 'Integer', direction: 'in' }], returnType: 'Boolean', isQuery: false }] },
  { metaclass: 'Pseudostate', kind: 'initial' }, { metaclass: 'Pseudostate', kind: 'choice' }, { metaclass: 'Pseudostate' }, { metaclass: 'State', kind: 'fork' },
  { metaclass: 'InitialNode' }, { metaclass: 'ForkNode' }, { metaclass: 'ActivityFinalNode' }, { metaclass: 'FinalState' }, { metaclass: 'DecisionNode', isAbstract: false },
  { metaclass: 'InteractionUse', interaction: 'nope' }, { metaclass: 'InteractionUse', interaction: ' bad id! ' }, { metaclass: 'Interaction', interaction: ` ${'i'.repeat(201)} ` },
  { metaclass: 'Interface', stereotypes: [' «entity» ', 'Service'], taggedValues: { Entity: { table: ' orders ' }, ' 1 ': { ' b ': 'c' } } },
  { metaclass: 'Interface', stereotypes: [''], taggedValues: { '': {} } },
  { metaclass: 'Nope' }, { metaclass: 'Class', isAbstract: 'yes' }, { metaclass: 'Enumeration', literals: ['A', ' B ', 'A'] }, { metaclass: 'Class', literals: Array(201).fill('x') },
  { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'id', value: '1' }, { feature: '' }] },
  { metaclass: 'Profile', applied: true }, { metaclass: 'Constraint' }, { metaclass: 'Property', type: ' Engine ', multiplicity: '0..*', provided: ['IOrder'], required: [] },
  { metaclass: 'Port', multiplicity: '', extra: 'dropped' }, { metaclass: 'Component', visibility: 'secret' }, { metaclass: 'Stereotype', attributes: [{ name: 'table', type: 'String' }] },
  null, 'Class', [], {},
]
/** What a box is in SysML v2, given whole. */
const SYSML_GIVEN: unknown[] = [
  { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }], ports: [{ name: 'fuelIn', type: 'FuelPort', direction: 'in', isConjugated: true }] },
  { metaclass: 'RequirementUsage', shortName: ' R1 ', doc: 'The car shall stop.', subject: { name: 'v', type: 'Vehicle' }, require: [{ expression: 'mass <= 2000' }, { name: 'c', expression: '' }] },
  { metaclass: 'RequirementDefinition', stakeholders: [{ name: 'se', type: 'Systems Engineer' }], concerns: [{ name: '' }], frames: ['noise'] },
  { metaclass: 'StartNode' }, { metaclass: 'DoneNode' }, { metaclass: 'ForkNode' }, { metaclass: 'PortUsage', direction: 'out', type: '~FuelPort' },
  { metaclass: 'ActionUsage', parameters: [{ name: 'fuel', direction: 'in', type: 'Fuel' }], isParallel: true },
  { metaclass: 'StateUsage', entry: 'action ignite', do: '', exit: 'x'.repeat(201) },
  { metaclass: 'ConnectionUsage', flows: [{ from: 'a', to: 'b', item: 'Fuel' }, { from: 'a' }] },
  { metaclass: 'ConstraintUsage', expression: ' mass <= 2000 ' }, { metaclass: 'PartUsage', multiplicity: '4', direction: 'sideways' },
  { metaclass: 'Nope' }, { metaclass: 'UseCaseUsage', objective: 'Get there', subject: { name: '' } }, null, 5,
]
/** What a relationship is in UML, given whole. */
const UML_LINES: unknown[] = [
  { metaclass: 'Association', source: { multiplicity: '1', role: ' buyer ', navigable: true, aggregation: 'composite' }, target: { multiplicity: '0..*' } },
  { metaclass: 'Generalization' }, { metaclass: 'Transition', trigger: 'pay', guard: 'ok', effect: 'ship' }, { metaclass: 'ControlFlow', guard: 'else', interrupting: true },
  { metaclass: 'PackageImport', visibility: 'private' }, { metaclass: 'Connector', kind: 'assembly' }, { metaclass: 'Link', association: 'Owns' },
  { metaclass: 'Nope' }, { metaclass: 'Association', source: { aggregation: 'none' } }, { metaclass: 'Extend', extensionPoint: '' }, null,
]
/** What a relationship is in SysML v2, given whole. */
const SYSML_LINES: unknown[] = [
  { metaclass: 'Satisfy' }, { metaclass: 'Verify' }, { metaclass: 'FlowUsage', item: 'Fuel', sourceChain: 'a.b', targetChain: 'c.d', type: 'FuelFlow' },
  { metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'message', isReversed: true }, { kind: 'wave' }] },
  { metaclass: 'Transition', trigger: 'go', guard: ' ok ', effect: 'do it' }, { metaclass: 'Require', multiplicity: '0..*' },
  { metaclass: 'AllocationDefinition', sourceEnd: 'logical', targetEnd: 'physical' }, { metaclass: 'Nope' }, { metaclass: 'Dependency', type: '' }, null,
]

/** The ids of the comment threads the session holds now. */
const threadsOf = (reference: Reference) => reference.store.comments.value.map((thread) => thread.id)

/** The families of slice 3a, mixed with the reads and moves of slices 1 and 2. */
export const ABOUT = {
  /** Comments on boxes and at points, replied to, resolved, reopened, deleted and read (J17). */
  comments: (random, ws, open, _length, reference) => {
    const { box } = around(random, ws, open)
    const threads = threadsOf(reference)
    const thread = () => (threads.length > 0 && random() < 0.85 ? pick(random, threads) : 'thread-nope')
    const said = () => pick(random, ['Why is this here?', '  padded  ', '', '   ', 'x'.repeat(4001), 'x'.repeat(4000), 'Ümlaut 𝒳', 'Line one\nline two'])
    const roll = random()
    if (roll < 0.3) {
      const args: Record<string, unknown> = { text: said() }
      const where = random()
      if (where < 0.55) args['box_id'] = box()
      else if (where < 0.9) args['at'] = placeOf(random)
      else if (where < 0.95) Object.assign(args, { box_id: box(), at: placeOf(random) })
      return { name: 'add_comment', args }
    }
    if (roll < 0.45) return { name: 'reply_to_comment', args: { thread_id: thread(), text: said() } }
    if (roll < 0.58) return { name: 'resolve_comment', args: { thread_id: thread(), resolved: random() < 0.92 ? random() < 0.6 : 'yes' } }
    if (roll < 0.65) return { name: 'delete_comment', args: { thread_id: thread() } }
    if (roll < 0.82) return { name: 'read_comments', args: random() < 0.9 ? {} : { extra: 1 } }
    if (roll < 0.9) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Architecture decisions recorded, edited, linked to boxes and relationships, superseded, deleted, listed and read (J101). */
  decisions: (random, ws, open) => {
    const { cards, all, box } = around(random, ws, open)
    const numbers = (ws.decisions ?? []).map((d) => d.number)
    const number = (): unknown => (numbers.length > 0 && random() < 0.85 ? pick(random, numbers) : pick(random, [99, 0, 1.5, -1, 100_001, '1']))
    const lines = ws.model.connections.map((c) => c.id)
    const about = (args: Record<string, unknown>) => {
      if (random() < 0.5) args['box_ids'] = cards.length > 0 && random() < 0.9 ? someOf(random, cards) : someOf(random, [...all, 'nobody'])
      if (random() < 0.3) args['relationship_ids'] = lines.length > 0 && random() < 0.85 ? someOf(random, lines) : ['c-nope']
      return args
    }
    const sections = (args: Record<string, unknown>) => {
      for (const key of ['context', 'decision', 'consequences']) {
        if (random() < 0.4) args[key] = pick(random, ['We will use Postgres.', '', '  padded  ', '**Markdown** text\n\n- one\n- two', 'x'.repeat(20_001)])
      }
      return args
    }
    const roll = random()
    if (roll < 0.22) {
      const args = sections({ title: pick(random, ['Use Postgres', '  Padded title  ', '', 'Ümlaut 𝒳', 'x'.repeat(201), 'Line\nbreak', 'Use Postgres']) })
      if (random() < 0.3) args['status'] = pick(random, [...DECISION_STATUSES, 'nope'])
      return { name: 'add_decision', args: about(args) }
    }
    if (roll < 0.36) {
      const args = sections({ number: number() })
      if (random() < 0.3) args['title'] = pick(random, ['Renamed', ' Spaced ', ''])
      if (random() < 0.2) args['date'] = pick(random, ['2026-01-02', '2026-13-45', '26-1-2', ' 2026-01-02', 'x', 20260102])
      if (random() < 0.3) args['status'] = pick(random, [...DECISION_STATUSES, 'nope'])
      return { name: 'edit_decision', args }
    }
    if (roll < 0.46) return { name: random() < 0.6 ? 'link_decision' : 'unlink_decision', args: random() < 0.1 ? { number: number() } : about({ number: number() }) }
    if (roll < 0.53) {
      const first = number()
      return { name: 'supersede_decision', args: { number: first, by: random() < 0.15 ? first : number() } }
    }
    if (roll < 0.58) return { name: 'delete_decision', args: { number: number() } }
    if (roll < 0.7) return { name: 'list_decisions', args: random() < 0.6 ? {} : { status: pick(random, [...DECISION_STATUSES, 'nope']) } }
    if (roll < 0.8) return { name: 'read_decision', args: { number: number() } }
    if (roll < 0.86) return { name: 'read_workspace', args: {} }
    if (roll < 0.9) return { name: 'read_history', args: { after: 0, limit: 100 } }
    if (roll < 0.94) return { name: 'delete_boxes', args: { box_ids: [box()] } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** OCL constraints deleted, and boxes that are none (UML 10/15). */
  constraints: (random, ws, open) => {
    const { box } = around(random, ws, open)
    const notes = ws.model.objects.filter((o) => o.uml?.metaclass === 'Constraint')
    const roll = random()
    if (roll < 0.35) return { name: 'delete_constraint', args: { constraint_id: notes.length > 0 && random() < 0.8 ? pick(random, notes).id : box() } }
    if (roll < 0.42) return { name: 'delete_constraint', args: { constraint_id: pick(random, ['nobody', '', 5]) } }
    if (roll < 0.57) return { name: 'read_workspace', args: {} }
    if (roll < 0.67) {
      const parents = notes.flatMap((note) => (note.parent === undefined ? [] : [note.parent]))
      return { name: 'open_view', args: parents.length > 0 && random() < 0.6 ? { inside_box_id: pick(random, parents) } : { view_id: pick(random, ws.views).id } }
    }
    if (roll < 0.75) return { name: 'read_history', args: {} }
    if (roll < 0.82) return { name: 'change_box_kind', args: { box_id: box(), kind: 'box', uml: { metaclass: 'Constraint' } } }
    if (roll < 0.88) return { name: 'delete_boxes', args: { box_ids: [box()] } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Stereotypes defined in profiles and applied to UML elements with tagged values, and the hints about them (UML 15/15). */
  stereotypes: (random, ws, open) => {
    const { view, all, box } = around(random, ws, open)
    const uml = ws.model.objects.filter((o) => o.uml !== undefined).map((o) => o.id)
    const elsewhere = uml.filter((id) => !Object.hasOwn(view.positions, id))
    const roll = random()
    if (roll < 0.28) {
      const args: Record<string, unknown> = {
        profile: pick(random, ['Persistence', ' Persistence ', 'Cloud', '', 'x'.repeat(201)]),
        name: pick(random, ['Entity', ' Entity ', 'Service', '«Entity»', '']),
        extends: pick(random, [['Class'], ['Class', 'Interface'], ['Component'], ['Nope'], [], ['Class', 'Class'], [''], Array(21).fill('Class')]),
      }
      if (random() < 0.5) args['tags'] = pick(random, [[{ name: 'table', type: 'String' }], [{ name: 'rows', type: 'Integer', defaultValue: '0' }, { name: 'audited', type: 'Boolean' }], [{ name: '' }], [{ name: 'x', visibility: 'nope' }], [{ name: 'ratio', type: 'Real' }, { name: 'most', type: 'UnlimitedNatural' }]])
      return { name: 'define_stereotype', args }
    }
    if (roll < 0.62) {
      const target = uml.length > 0 && random() < 0.85 ? (elsewhere.length > 0 && random() < 0.8 ? pick(random, elsewhere) : pick(random, uml)) : box()
      const args: Record<string, unknown> = { box_id: target, stereotype: pick(random, ['Entity', '«Entity»', '<<Service>>', ' << Entity >> ', 'Free', '', '«»', '«a»b»', 'Service']) }
      if (random() < 0.6) args['tagged_values'] = pick(random, [{ table: 'orders' }, { rows: '12' }, { rows: 'many' }, { audited: 'yes' }, { table: '' }, { nope: 'x' }, { '': 'x' }, { table: 'x'.repeat(201) }, { ' rows ': ' 7 ' }, { ratio: '1e3' }, { most: '*' }, { 2: 'two', 1: 'one' }])
      return { name: 'apply_stereotype', args }
    }
    if (roll < 0.72) return { name: 'read_workspace', args: {} }
    if (roll < 0.8) return { name: 'edit_box', args: { box_id: pick(random, [...all.filter((id) => !Object.hasOwn(view.positions, id)), 'nobody']), uml: { metaclass: pick(random, ['Class', 'Interface', 'Stereotype', 'Profile']) } } }
    if (roll < 0.92) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** The model as a graph, a dependency matrix and the grid of requirements (J98, SysML 5/10). */
  modelReads: (random, ws, open) => {
    const { all, box } = around(random, ws, open)
    const roll = random()
    if (roll < 0.25) return { name: 'read_model_graph', args: random() < 0.95 ? {} : { extra: true } }
    if (roll < 0.55) return { name: 'read_dependency_matrix', args: random() < 0.3 ? {} : { inside_box_id: pick(random, [...all, 'nobody', '']) } }
    if (roll < 0.75) return { name: 'read_requirements', args: {} }
    if (roll < 0.82) return { name: 'move_box_into', args: { box_id: box(), ...(random() < 0.7 && { into_box_id: pick(random, [...all, 'nobody']) }) } }
    if (roll < 0.88) return { name: 'delete_boxes', args: { box_ids: [box()] } }
    if (roll < 0.94) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** What a box or a relationship is in UML or SysML v2, given whole; a box's kind changed to any metaclass (J89, J140). */
  umlSysmlData: (random, ws, open) => {
    const { view, all, box } = around(random, ws, open)
    const elsewhere = all.filter((id) => !Object.hasOwn(view.positions, id))
    const target = () => (elsewhere.length > 0 && random() < 0.6 ? pick(random, elsewhere) : box())
    const lines = ws.model.connections.map((c) => c.id)
    const roll = random()
    if (roll < 0.14) return { name: 'add_box', args: { name: pick(random, ['Start', 'Pay', 'Order']), ...(random() < 0.6 ? { uml: pick(random, UML_GIVEN) } : { sysml: pick(random, SYSML_GIVEN) }), ...(random() < 0.6 && { at: placeOf(random) }) } }
    if (roll < 0.38) return { name: 'edit_box', args: { box_id: target(), ...(random() < 0.55 ? { uml: pick(random, UML_GIVEN) } : { sysml: pick(random, SYSML_GIVEN) }), ...(random() < 0.1 && { name: 'Renamed' }) } }
    if (roll < 0.5) return { name: 'add_relationship', args: { from: box(), to: box(), ...(random() < 0.5 ? { uml: pick(random, UML_LINES) } : { sysml: pick(random, SYSML_LINES) }), ...(random() < 0.3 && { label: 'Pays' }) } }
    if (roll < 0.62) {
      const both = random() < 0.15
      return { name: 'edit_relationship', args: { relationship_id: lines.length > 0 && random() < 0.9 ? pick(random, lines) : 'c-nope', ...(both || random() < 0.5 ? { uml: pick(random, UML_LINES) } : {}), ...(both || random() < 0.5 ? { sysml: pick(random, SYSML_LINES) } : {}), ...(random() < 0.2 && { label: 'Pays' }) } }
    }
    if (roll < 0.8) {
      const args: Record<string, unknown> = { box_id: target(), kind: pick(random, KINDS) }
      if (random() < 0.6) args['uml'] = { metaclass: pick(random, [...UML_METACLASSES, 'Nope']), ...(random() < 0.25 && { kind: pick(random, [...PSEUDOSTATE_KINDS, 'nope']) }) }
      if (random() < 0.4) args['sysml'] = { metaclass: pick(random, [...SYSML_METACLASSES, 'Nope']), ...(random() < 0.1 && { name: 'extra' }) }
      if (random() < 0.05) args['uml'] = pick(random, [null, 'Class', {}])
      return { name: 'change_box_kind', args }
    }
    if (roll < 0.88) return { name: 'read_workspace', args: {} }
    if (roll < 0.95) return { name: 'open_view', args: random() < 0.5 ? { view_id: pick(random, ws.views).id } : { inside_box_id: box() } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Arguments the schemas of slice 3a refuse, mixed with ones they take: the new tools, and UML and SysML given whole. */
  aboutArguments: (random) => {
    const odd = [undefined, null, '', ' ', 'x'.repeat(501), 'x'.repeat(4001), 5, -1, 0, 1.5, 100_001, 1e300, true, [], [''], ['a', 'a'], {}, { x: 1 }, { '': 'x' }, { a: 5 }, { a: { b: 5 } }, '2026-01-02', 'proposed', 'superseded']
    const name = pick(random, [...ABOUT_TOOLS, 'add_box', 'edit_box', 'add_relationship', 'edit_relationship', 'change_box_kind', 'add_comments', 'List_decisions'])
    const keys = ['text', 'box_id', 'at', 'thread_id', 'resolved', 'status', 'number', 'title', 'context', 'decision', 'consequences', 'date', 'box_ids', 'relationship_ids', 'by', 'profile', 'name', 'extends', 'tags', 'stereotype', 'tagged_values', 'constraint_id', 'inside_box_id', 'kind', 'from', 'to', 'relationship_id', 'uml', 'sysml', 'extra']
    const args: Record<string, unknown> = {}
    for (const key of keys) {
      if (random() < 0.12) args[key] = random() < 0.4 ? pick(random, ['landscape', 'Entity', 'accepted', 'box', 1, 2, true, ['Class'], { x: 0, y: 0 }, { table: 'orders' }, [{ name: 'rows', type: 'Integer' }], { metaclass: 'Class' }, { metaclass: 'Satisfy' }, { metaclass: 'Pseudostate', kind: 'initial' }, { metaclass: 'Association', source: { navigable: 'no' } }]) : pick(random, odd)
    }
    return { name, args: random() < 0.05 ? pick(random, odd) : args }
  },
} satisfies Record<string, FamilyOf>
export type About = keyof typeof ABOUT

/** What a start of a family of slice 3a gets besides its chain: decisions, constraints, UML elements and profiles, requirements. */
export const ABOUT_STARTS: Partial<Record<About, Prepare>> = {
  decisions: (random, ws) => {
    const top = Object.keys(ws.views.find((one) => one.id === ROOT_VIEW_ID)?.positions ?? {})
    return Array.from({ length: Math.floor(random() * 3) }, (_, i): WorkspaceEvent => ({ type: 'decisionAdded', title: `Seeded ${i + 1}`, date: '2026-01-0' + (i + 1), ...(top.length > 0 && { boxes: someOf(random, top) }) }) as WorkspaceEvent)
  },
  constraints: (random, ws) => {
    const overview = ws.views.find((one) => one.id === ROOT_VIEW_ID)
    const boxes = Object.keys(overview?.positions ?? {}).filter((id) => ws.model.objects.find((o) => o.id === id)?.shape !== 'stickyNote')
    const lines = overview?.connections ?? []
    const specification = () => pick(random, ['inv: self.age >= 0', 'context Order inv: total > 0', 'inv adult: age >= 18', 'inv: (', ''])
    const events: WorkspaceEvent[] = []
    for (let i = 0; i < 1 + Math.floor(random() * 3); i++) {
      if (lines.length > 0 && random() < 0.3) events.push({ type: 'constraintAdded', view: ROOT_VIEW_ID, connection: pick(random, lines), specification: specification() } as WorkspaceEvent)
      else if (boxes.length > 0) events.push({ type: 'constraintAdded', view: ROOT_VIEW_ID, object: pick(random, boxes), specification: specification(), ...(random() < 0.3 && { name: 'Named' }) } as WorkspaceEvent)
    }
    return events
  },
  stereotypes: (random, ws) => {
    const events: WorkspaceEvent[] = []
    for (const object of ws.model.objects) {
      if (object.shape !== 'stickyNote' && object.uml === undefined && random() < 0.4) events.push({ type: 'objectEdited', object: object.id, name: object.name, details: { uml: { metaclass: pick(random, ['Class', 'Interface', 'Component', 'Actor']) } } } as WorkspaceEvent)
    }
    if (random() < 0.6) events.push({ type: 'stereotypeDefined', profile: 'Persistence', stereotype: 'Entity', extends: ['Class'], tags: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer' }] } as WorkspaceEvent)
    if (random() < 0.3) events.push({ type: 'stereotypeDefined', profile: 'Cloud', stereotype: 'Service', extends: ['Component'] } as WorkspaceEvent)
    return events
  },
  modelReads: (random, ws) => {
    const events: WorkspaceEvent[] = []
    for (const object of ws.model.objects) {
      if (random() < 0.25) events.push({ type: 'objectEdited', object: object.id, name: object.name, details: { sysml: { metaclass: pick(random, ['RequirementUsage', 'RequirementDefinition', 'PartUsage']), shortName: 'R1', doc: 'The shop shall sell.' } } } as WorkspaceEvent)
    }
    for (const connection of ws.model.connections) {
      if (random() < 0.4) events.push({ type: 'connectionTyped', connection: connection.id, sysml: { metaclass: pick(random, ['Satisfy', 'Verify', 'Dependency']) } } as WorkspaceEvent)
    }
    return events
  },
}

/** The tools of slice 3b (#119): flows, sequence and timing diagrams with their fragments, a state's regions. */
export const STORY_TOOLS = [
  'create_flow', 'add_flow_step', 'edit_flow_step', 'move_flow_step', 'delete_flow_step', 'set_flow_style',
  'create_interaction', 'add_message', 'edit_message', 'move_message', 'delete_message', 'add_fragment', 'edit_fragment', 'delete_fragment',
  'add_state_change', 'edit_state_change', 'delete_state_change', 'add_time_constraint', 'delete_time_constraint', 'set_timeline', 'add_region',
] as const

/** The interaction the open view shows (agentEditor's `interactionOpen`), its messages, fragments, lifelines and the ids of what a timing diagram adds. */
export function storyOf(random: () => number, ws: Workspace, open: string) {
  const near = around(random, ws, open)
  const shown = interactionOfView(ws, near.view.id)
  const messages = shown ? interactionMessages(shown).map((m) => m.id) : []
  const fragments = shown ? combinedFragments(shown) : []
  const lifelines = shown ? shown.lifelines.map((l) => l.object) : []
  const interactions = Object.keys(ws.interactions ?? {})
  const sequences = ws.views.filter((one) => one.interaction !== undefined).map((one) => one.id)
  const message = () => (messages.length > 0 && random() < 0.9 ? pick(random, messages) : 'm-nope')
  const fragment = () => (fragments.length > 0 && random() < 0.9 ? pick(random, fragments).id : 'f-nope')
  const end = () => (lifelines.length > 0 && random() < 0.75 ? pick(random, lifelines) : near.box())
  const lines = ws.model.connections.map((c) => c.id)
  const line = () => (lines.length > 0 && random() < 0.9 ? pick(random, lines) : 'c-nope')
  return { ...near, shown, messages, fragments, lifelines, interactions, sequences, message, fragment, end, line }
}

/** Mostly one of what a schema takes, now and then one it refuses. */
export const mostly = <T, U>(random: () => number, good: readonly T[], bad: readonly U[], odds = 0.12): T | U => (random() < odds ? pick(random, bad) : pick(random, good))
/** A time on a timing diagram's axis: whole and not, 0, now and then below 0 or past its most. */
const timeOf = (random: () => number) => mostly(random, [0, 1, 2.5, 3, 5, 10, 40], [-1, 1e9 + 1, '3'])
/** What a message says, and the operations it may call. */
const messageText = (random: () => number) => mostly(random, ['order()', ' pay ', 'Ümlaut 𝒳', 'ok'], ['', '   ', 'x'.repeat(1001)])
const operationOf = (random: () => number) => mostly(random, ['pay', 'ship', ' pay ', 'nope', ''], ['x'.repeat(201)])

/** A message as add_message gets it: its ends, kind and text, and now and then all else it takes. */
function messageArgs(random: () => number, story: ReturnType<typeof storyOf>): Record<string, unknown> {
  const args: Record<string, unknown> = { from: story.end(), to: story.end(), kind: random() < 0.95 ? pick(random, MESSAGE_KINDS) : 'nope', text: messageText(random) }
  if (random() < 0.2) args['operation'] = operationOf(random)
  if (random() < 0.15) args['relationship_id'] = story.line()
  if (random() < 0.25) args['position'] = mostly(random, [1, 2, story.messages.length + 1, story.messages.length + 3], [0, 10_001, 1.5])
  if (random() < 0.2) {
    args['fragment_id'] = story.fragment()
    if (random() < 0.7) args['operand'] = pick(random, [1, 2, 3, 0])
  } else if (random() < 0.03) args['operand'] = 1
  if (random() < 0.15) args['at'] = timeOf(random)
  return args
}

/** The families of slice 3b, mixed with the reads and moves of slices 1 to 3a. */
export const STORIES = {
  /** Flows made, their steps added along relationships, edited, moved, deleted, their style set (J13, J97). */
  flows: (random, ws, open) => {
    const { view, cards, all, box } = around(random, ws, open)
    const flows = ws.views.filter((one) => one.flow !== undefined).map((one) => one.id)
    const steps = (view.flow?.steps ?? []).map((one) => one.id)
    const step = () => (steps.length > 0 && random() < 0.9 ? pick(random, steps) : 's-nope')
    const lines = ws.model.connections.map((c) => c.id)
    const line = () => (lines.length > 0 && random() < 0.9 ? pick(random, lines) : 'c-nope')
    const roll = random()
    if (view.flow === undefined && flows.length > 0 && roll < 0.6) return { name: 'open_view', args: { view_id: pick(random, flows) } }
    if (roll < 0.1) {
      return { name: 'create_flow', args: { name: mostly(random, ['Checkout', ' Pay an order ', 'Ümlaut 𝒳'], ['', 'x'.repeat(201)]), ...(random() < 0.3 && { inside_box_id: random() < 0.9 && all.length > 0 ? pick(random, all) : 'nobody' }) } }
    }
    if (roll < 0.4) {
      const args: Record<string, unknown> = { relationship_id: line(), text: mostly(random, ['Places an order', '  Pays  ', 'Reads 𝒳'], ['', 'x'.repeat(1001)]) }
      if (random() < 0.3) args['technology'] = pick(random, ['HTTPS', ' gRPC ', '', 'x'.repeat(201)])
      if (random() < 0.3) args['reverse'] = random() < 0.95 ? random() < 0.7 : 'yes'
      if (random() < 0.3) args['position'] = mostly(random, [1, 2, steps.length + 1, steps.length + 4], [0, 10_001, 1.5])
      return { name: 'add_flow_step', args }
    }
    if (roll < 0.52) {
      const args: Record<string, unknown> = { step_id: step() }
      if (random() < 0.5) args['text'] = mostly(random, ['Orders', ' Spaced '], ['', 'x'.repeat(1001)])
      if (random() < 0.4) args['technology'] = pick(random, ['JSON', '', ' Kafka '])
      if (random() < 0.3) args['reverse'] = random() < 0.5
      return { name: 'edit_flow_step', args }
    }
    if (roll < 0.62) return { name: 'move_flow_step', args: { step_id: step(), position: mostly(random, [1, 2, 3, steps.length, steps.length + 2], [0, 10_001, 2.5]) } }
    if (roll < 0.7) return { name: 'delete_flow_step', args: { step_id: step() } }
    if (roll < 0.78) return { name: 'set_flow_style', args: { style: mostly(random, ['collaboration', 'sequence', 'sequence'], ['nope']) } }
    if (roll < 0.86) return { name: 'read_diagram', args: {} }
    if (roll < 0.9 && cards.length >= 2) return { name: 'add_relationship', args: { from: box(), to: box(), label: 'Calls' } }
    if (roll < 0.95) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Sequence diagrams made, messages added, edited, moved and deleted, calling operations; communication diagrams of them (J107, J112). */
  interactions: (random, ws, open) => {
    const story = storyOf(random, ws, open)
    const { cards, all } = story
    const roll = random()
    if (story.shown === undefined && story.sequences.length > 0 && roll < 0.6) return { name: 'open_view', args: { view_id: pick(random, story.sequences) } }
    if (roll < 0.1) {
      const args: Record<string, unknown> = { name: mostly(random, ['Checkout', ' Pay ', 'Ümlaut 𝒳'], ['', 'x'.repeat(201)]) }
      if (random() < 0.25) args['inside_box_id'] = random() < 0.9 && all.length > 0 ? pick(random, all) : 'nobody'
      if (random() < 0.6) args['lifeline_box_ids'] = random() < 0.9 ? someOf(random, cards.length > 0 ? cards : [...all, 'nobody']) : ['nobody']
      if (random() < 0.3) args['notation'] = pick(random, ['umlSequence', 'sysmlSequence', 'nope'])
      return { name: 'create_interaction', args }
    }
    if (roll < 0.4) return { name: 'add_message', args: messageArgs(random, story) }
    if (roll < 0.54) {
      const args: Record<string, unknown> = { message_id: story.message() }
      if (random() < 0.3) args['kind'] = pick(random, [...MESSAGE_KINDS, 'nope'])
      if (random() < 0.25) args['from'] = story.end()
      if (random() < 0.25) args['to'] = story.end()
      if (random() < 0.4) args['text'] = messageText(random)
      if (random() < 0.2) args['operation'] = operationOf(random)
      if (random() < 0.15) args['relationship_id'] = random() < 0.4 ? '' : story.line()
      if (random() < 0.1) args['at'] = timeOf(random)
      return { name: 'edit_message', args }
    }
    if (roll < 0.63) return { name: 'move_message', args: { message_id: story.message(), position: mostly(random, [1, 2, 3, story.messages.length, story.messages.length + 2], [0, 10_001]) } }
    if (roll < 0.69) return { name: 'delete_message', args: { message_id: story.message() } }
    if (roll < 0.75) {
      const shown = story.interactions.length > 0 && random() < 0.85 ? pick(random, story.interactions) : pick(random, ['nope', 'bad id!'])
      return { name: 'create_view', args: { name: mostly(random, ['Talk', ' Who talks '], ['']), interaction_id: shown, ...(random() < 0.3 && { notation: pick(random, ['umlCommunication', 'umlTiming']) }) } }
    }
    if (roll < 0.86) return { name: 'read_diagram', args: {} }
    if (roll < 0.93) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Timing diagrams: views of an interaction along time, state changes, constraints, how a band is drawn, messages at a time (J115). */
  timing: (random, ws, open) => {
    const story = storyOf(random, ws, open)
    const { view } = story
    const timings = ws.views.filter((one) => one.interaction !== undefined && one.notation === 'umlTiming').map((one) => one.id)
    const lifeline = () => (story.lifelines.length > 0 && random() < 0.85 ? pick(random, story.lifelines) : story.box())
    const changes = (story.shown?.stateChanges ?? []).map((one) => one.id)
    const change = () => (changes.length > 0 && random() < 0.9 ? pick(random, changes) : 'sc-nope')
    const constraints = (story.shown?.timeConstraints ?? []).map((one) => one.id)
    const roll = random()
    if (view.notation !== 'umlTiming' && timings.length > 0 && roll < 0.6) return { name: 'open_view', args: { view_id: pick(random, timings) } }
    if (story.shown === undefined && story.sequences.length > 0 && roll < 0.6) return { name: 'open_view', args: { view_id: pick(random, story.sequences) } }
    if (roll < 0.08) {
      const shown = story.interactions.length > 0 && random() < 0.85 ? pick(random, story.interactions) : pick(random, ['nope', 'bad id!'])
      return { name: 'create_view', args: { name: mostly(random, ['Over time', ' Timing '], ['']), interaction_id: shown, notation: mostly(random, ['umlTiming', 'umlTiming', 'umlCommunication'], ['nope']) } }
    }
    if (roll < 0.34) return { name: 'add_state_change', args: { lifeline_id: lifeline(), at: timeOf(random), state: mostly(random, ['Idle', ' Busy ', 'Done'], ['', 'x'.repeat(201)]) } }
    if (roll < 0.46) {
      const args: Record<string, unknown> = { state_change_id: change() }
      if (random() < 0.6) args['at'] = timeOf(random)
      if (random() < 0.5) args['state'] = mostly(random, ['Waiting', ' Idle '], [''])
      return { name: 'edit_state_change', args }
    }
    if (roll < 0.52) return { name: 'delete_state_change', args: { state_change_id: change() } }
    if (roll < 0.64) {
      const from = timeOf(random)
      return { name: 'add_time_constraint', args: { lifeline_id: lifeline(), from, ...(random() < 0.6 && { to: random() < 0.85 && typeof from === 'number' ? from + mostly(random, [0, 1, 3], [-1]) : timeOf(random) }), text: mostly(random, ['{t..t+3}', ' {0..5} '], ['', 'x'.repeat(201)]) } }
    }
    if (roll < 0.7) return { name: 'delete_time_constraint', args: { constraint_id: constraints.length > 0 && random() < 0.9 ? pick(random, constraints) : 'tc-nope' } }
    if (roll < 0.78) return { name: 'set_timeline', args: { lifeline_id: lifeline(), style: mostly(random, ['state', 'value', 'value'], ['nope']) } }
    if (roll < 0.83) return { name: 'add_message', args: { ...messageArgs(random, story), at: timeOf(random) } }
    if (roll < 0.86) return { name: 'edit_message', args: { message_id: story.message(), at: timeOf(random) } }
    if (roll < 0.93) return { name: 'read_diagram', args: {} }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Combined fragments put around messages, refs naming interactions, edited and deleted; messages into their operands and moved between them. */
  fragments: (random, ws, open) => {
    const story = storyOf(random, ws, open)
    const roll = random()
    if (story.shown === undefined && story.sequences.length > 0 && roll < 0.6) return { name: 'open_view', args: { view_id: pick(random, story.sequences) } }
    const guard = () => mostly(random, ['paid', ' else ', ''], ['x'.repeat(201)])
    const refersTo = () => (story.interactions.length > 0 && random() < 0.8 ? pick(random, story.interactions) : pick(random, ['nope', 'bad id!', ' padded ']))
    if (roll < 0.3) {
      const operator = random() < 0.95 ? pick(random, INTERACTION_OPERATORS) : 'nope'
      const args: Record<string, unknown> = { operator }
      if (operator !== 'ref' || random() < 0.1) {
        const left = [...story.messages]
        args['operands'] = Array.from({ length: pick(random, [1, 1, 2, 3, 0]) }, () => ({
          ...(random() < 0.5 && { guard: guard() }),
          message_ids: random() < 0.9 ? left.splice(0, Math.floor(random() * 3)) : [story.message()],
        }))
      }
      if (operator === 'ref' ? random() < 0.9 : random() < 0.05) args['text'] = mostly(random, ['Pay', ' Ship it '], ['', 'x'.repeat(201)])
      if (random() < 0.3) args['covers'] = random() < 0.85 && story.lifelines.length > 0 ? someOf(random, story.lifelines) : ['nobody']
      if (operator === 'ref' && random() < 0.5) args['interaction_id'] = refersTo()
      return { name: 'add_fragment', args }
    }
    if (roll < 0.48) {
      const id = story.fragment()
      const found = story.fragments.find((one) => one.id === id)
      const args: Record<string, unknown> = { fragment_id: id }
      if (random() < 0.3) args['operator'] = pick(random, [...INTERACTION_OPERATORS, 'nope'])
      if (random() < 0.35) args['guards'] = Array.from({ length: (found?.operands.length ?? 1) + (random() < 0.85 ? 0 : 1) }, guard)
      if (random() < 0.25) args['text'] = pick(random, ['Pays', '', ' Ships '])
      if (random() < 0.2) args['covers'] = random() < 0.85 && story.lifelines.length > 0 ? someOf(random, story.lifelines) : ['nobody']
      if (random() < 0.2) args['interaction_id'] = random() < 0.3 ? '' : refersTo()
      return { name: 'edit_fragment', args }
    }
    if (roll < 0.55) return { name: 'delete_fragment', args: { fragment_id: story.fragment() } }
    if (roll < 0.68) return { name: 'add_message', args: { ...messageArgs(random, story), fragment_id: story.fragment(), operand: pick(random, [1, 1, 2, 3]) } }
    if (roll < 0.77) return { name: 'move_message', args: { message_id: story.message(), position: pick(random, [1, 2, 3, story.messages.length, 0]) } }
    if (roll < 0.86) return { name: 'read_diagram', args: {} }
    if (roll < 0.93) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Regions of a composite state of a state machine: frames on the view inside it around its own states (J105). */
  regions: (random, ws, open) => {
    const { view, all, box, boxes } = around(random, ws, open)
    const composites = ws.model.objects.filter((one) => ws.model.objects.some((inner) => inner.parent === one.id)).map((one) => one.id)
    const composite = () => (composites.length > 0 && random() < 0.85 ? pick(random, composites) : box())
    const roll = random()
    if (roll < 0.45) {
      const id = composite()
      const own = ws.model.objects.filter((one) => one.parent === id).map((one) => one.id)
      const objects = own.length > 0 && random() < 0.8 ? someOf(random, own) : random() < 0.8 ? boxes() : pick(random, [[], ['nobody'], [...own, ...own]])
      return { name: 'add_region', args: { box_id: id, box_ids: objects, ...(random() < 0.5 && { name: mostly(random, ['Left', ' Right '], ['', 'x'.repeat(201)]) }) } }
    }
    if (roll < 0.6) return { name: 'open_view', args: { inside_box_id: composite() } }
    if (roll < 0.7) return { name: 'read_diagram', args: {} }
    if (roll < 0.77) return { name: 'ungroup_boxes', args: { box_ids: boxes() } }
    const frames = (view.groups ?? []).map((one) => one.id)
    if (roll < 0.84 && frames.length > 0) return { name: 'delete_group', args: { group_id: pick(random, frames) } }
    if (roll < 0.9) return { name: 'add_box', args: { name: pick(random, ['Waiting', 'Paid']), kind: 'box', at: placeOf(random) } }
    if (roll < 0.95) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** SysML v2 views made with their data and the boxes they expose, and moved into boxes (SysML 8/10): create_view as slice 2 left it out. */
  sysmlViews: (random, ws, open) => {
    const { cards, all, box, boxes } = around(random, ws, open)
    const made = ws.views.filter((one) => one.sysml !== undefined).map((one) => one.id)
    const target = () => (made.length > 0 && random() < 0.85 ? pick(random, made) : pick(random, [...ws.views.map((one) => one.id), 'nowhere']))
    const roll = random()
    if (roll < 0.3) {
      const sysml = pick(random, [
        {}, { metaclass: 'ViewDefinition' }, { expose: cards.length > 0 ? someOf(random, cards) : ['nobody'] }, { expose: boxes() },
        { type: 'StandardViewDefinitions::InterconnectionView' }, { render: ' Views::asTreeDiagram ' }, { filters: [] }, { filters: ['@SysML::PartUsage'] },
        { doc: ' About the parts ', aliases: ['Eng for Car::engine'] }, { doc: null }, { viewpoints: ['satisfy requirement s : Structure;'] },
        { metaclass: 'Nope' }, { expose: [] }, { type: '' }, { metaclass: 'ViewUsage', expose: all.slice(0, 2), render: 'Views::asInterconnectionDiagram' },
      ])
      return { name: 'create_view', args: { name: mostly(random, ['Structure', ' Parts '], ['', 'x'.repeat(201)]), sysml, ...(random() < 0.2 && { copy: random() < 0.5 }) } }
    }
    if (roll < 0.47) return { name: 'create_view', args: { view_id: target(), inside_box_id: random() < 0.25 ? '' : random() < 0.9 && all.length > 0 ? pick(random, all) : 'nobody' } }
    if (roll < 0.52) return { name: 'create_view', args: { view_id: target(), ...(random() < 0.5 ? { sysml: { doc: 'x' } } : { name: 'Both' }) } }
    if (roll < 0.62) return { name: 'place_box', args: { box_id: random() < 0.9 && all.length > 0 ? pick(random, all) : 'nobody' } }
    if (roll < 0.72) return { name: 'read_diagram', args: {} }
    if (roll < 0.79) return { name: 'remove_boxes_from_view', args: { box_ids: boxes() } }
    if (roll < 0.92) return { name: 'open_view', args: { view_id: made.length > 0 && random() < 0.6 ? pick(random, made) : pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Arguments the schemas of slice 3b refuse, mixed with ones they take. */
  storyArguments: (random) => {
    const odd = [undefined, null, '', ' ', 'x'.repeat(201), 'x'.repeat(501), 'x'.repeat(1001), 5, -1, 0, 1.5, 10_001, 1e9 + 1, 1e300, true, [], [''], ['a', 'a'], {}, { x: 1 }, 'nope', 'bad id!']
    const name = pick(random, [...STORY_TOOLS, 'create_view', 'add_messages', 'Create_flow'])
    const keys = ['name', 'inside_box_id', 'relationship_id', 'text', 'technology', 'reverse', 'position', 'step_id', 'style', 'lifeline_box_ids', 'notation', 'from', 'to', 'kind', 'operation', 'fragment_id', 'operand', 'at', 'message_id', 'operator', 'operands', 'covers', 'interaction_id', 'guards', 'lifeline_id', 'state', 'state_change_id', 'constraint_id', 'box_id', 'box_ids', 'sysml', 'view_id', 'copy', 'context_of', 'extra']
    const args: Record<string, unknown> = {}
    for (const key of keys) {
      if (random() < 0.12) args[key] = random() < 0.4 ? pick(random, ['landscape', 'Checkout', 'sync', 'alt', 'ref', 'sequence', 'value', 'umlTiming', 'sysmlSequence', 1, 2, 3, true, ['a'], [{ message_ids: [] }], [{ guard: 'ok', message_ids: ['m1'] }], { expose: ['a'] }, { metaclass: 'ViewDefinition' }]) : pick(random, odd)
    }
    return { name, args: random() < 0.05 ? pick(random, odd) : args }
  },
} satisfies Record<string, FamilyOf>
export type Story = keyof typeof STORIES

/** The boxes standing on the Overview by themselves, no sticky notes. */
export const topBoxes = (ws: Workspace) => Object.keys(ws.views.find((one) => one.id === ROOT_VIEW_ID)?.positions ?? {}).filter((id) => {
  const found = ws.model.objects.find((o) => o.id === id)
  return found !== undefined && found.shape !== 'stickyNote'
})

/** Events applied as the model applies them, refused ones passed over: what a start is after them. */
export function appliedAll(ws: Workspace, events: readonly WorkspaceEvent[]): Workspace {
  let now = ws
  for (const event of events) {
    try {
      now = applyEvent(now, event)
    } catch {
      // The model refuses it, as `record` will.
    }
  }
  return now
}

/** A relationship between two boxes of the Overview, where it has two and now and then. */
function seededLine(random: () => number, ws: Workspace): WorkspaceEvent[] {
  const top = topBoxes(ws)
  if (top.length < 2 || random() < 0.4) return []
  const [from, to] = someOf(random, top, 2)
  return to === undefined ? [] : [{ type: 'connected', view: ROOT_VIEW_ID, from, to, label: 'Seeded' } as WorkspaceEvent]
}

/** A sequence diagram on the Overview with lifelines and messages, a class with operations now and then, and fragments around them. */
function seededInteraction(random: () => number, ws: Workspace, fragments: number): WorkspaceEvent[] {
  const top = topBoxes(ws)
  const events: WorkspaceEvent[] = [...seededLine(random, ws)]
  if (top.length > 0 && random() < 0.5) {
    const holder = pick(random, top)
    events.push({ type: 'objectEdited', object: holder, name: ws.model.objects.find((o) => o.id === holder)!.name, details: { uml: { metaclass: 'Class', operations: [{ name: 'pay' }, { name: 'ship' }] } } } as WorkspaceEvent)
  }
  events.push({ type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Seeded talk', lifelines: top.length > 0 ? someOf(random, top, 3) : [] } as WorkspaceEvent)
  const after = appliedAll(ws, events)
  const view = after.views.at(-1)!
  const shown = interactionOfView(after, view.id)
  if (shown === undefined) return events
  const lifelines = shown.lifelines.map((l) => l.object)
  if (lifelines.length > 0) {
    for (let i = 0; i < Math.floor(random() * 5); i++) {
      events.push({ type: 'messageAdded', view: view.id, kind: pick(random, MESSAGE_KINDS.filter((k) => k !== 'create' && k !== 'destroy')), from: pick(random, lifelines), to: pick(random, lifelines), text: `seeded ${i + 1}` } as WorkspaceEvent)
    }
  }
  const messages = interactionMessages(interactionOfView(appliedAll(ws, events), view.id) ?? shown).map((m) => m.id)
  for (let i = 0; i < fragments && messages.length > 0; i++) {
    events.push({ type: 'fragmentAdded', view: view.id, operator: pick(random, ['alt', 'opt', 'loop']), operands: [{ guard: 'seeded', messages: messages.splice(0, 1 + Math.floor(random() * 2)) }] } as WorkspaceEvent)
  }
  if (random() < 0.3) events.push({ type: 'fragmentAdded', view: view.id, operator: 'ref', operands: [], text: 'Seeded talk' } as WorkspaceEvent)
  return events
}

/** What a start of a family of slice 3b gets besides its chain: a flow with steps, a sequence or a timing diagram, a composite state. */
export const STORY_STARTS: Partial<Record<Story, Prepare>> = {
  flows: (random, ws) => {
    const events = seededLine(random, ws)
    if (random() < 0.2) return events
    events.push({ type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Seeded flow' } as WorkspaceEvent)
    const after = appliedAll(ws, events)
    const flow = after.views.at(-1)!
    if (flow.flow === undefined) return events
    for (const connection of after.model.connections.filter(() => random() < 0.5).slice(0, 4)) {
      events.push({ type: 'flowStepAdded', view: flow.id, connection: connection.id, text: 'Seeded step', ...(random() < 0.3 && { reverse: true }) } as WorkspaceEvent)
    }
    return events
  },
  interactions: (random, ws) => seededInteraction(random, ws, 0),
  fragments: (random, ws) => seededInteraction(random, ws, 1 + Math.floor(random() * 2)),
  timing: (random, ws) => {
    const events = seededInteraction(random, ws, 0)
    const after = appliedAll(ws, events)
    const sequence = after.views.find((one) => one.interaction !== undefined && one.notation === undefined)
    if (sequence === undefined || random() < 0.15) return events
    events.push({ type: 'viewAdded', view: sequence.id, name: 'Seeded timing', copy: false, interaction: sequence.interaction!, notation: 'umlTiming' } as WorkspaceEvent)
    const timing = appliedAll(after, events.slice(-1)).views.at(-1)!
    const lifelines = interactionOfView(after, sequence.id)?.lifelines.map((l) => l.object) ?? []
    for (let i = 0; i < Math.floor(random() * 4) && lifelines.length > 0; i++) {
      events.push({ type: 'stateChangeAdded', view: timing.id, lifeline: pick(random, lifelines), at: i * 5, state: pick(random, ['Idle', 'Busy']) } as WorkspaceEvent)
    }
    if (lifelines.length > 0 && random() < 0.5) events.push({ type: 'timeConstraintAdded', view: timing.id, lifeline: lifelines[0]!, from: 0, to: 5, text: '{0..5}' } as WorkspaceEvent)
    return events
  },
  regions: (random, ws) => {
    // A composite state on the Overview with states inside it, on the view inside it (J105).
    const added: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Seeded state', at: { x: -2000, y: -2000 } } as WorkspaceEvent
    const after = appliedAll(ws, [added])
    const composite = after.model.objects.at(-1)
    if (composite === undefined || after === ws) return []
    const inside = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, i): WorkspaceEvent => ({ type: 'objectAdded', view: `inside-${composite.id}`, kind: 'box', name: `State ${i + 1}`, at: { x: i * 300, y: 0 } }) as WorkspaceEvent)
    return [added, ...inside]
  },
  sysmlViews: (random, ws) => {
    const top = topBoxes(ws)
    if (random() < 0.3) return []
    return [{ type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Seeded parts', copy: false, sysml: { metaclass: 'ViewUsage' }, expose: top.length > 0 ? someOf(random, top) : [] } as WorkspaceEvent]
  },
}

// Slice 4 of #119: the examples of the catalogue (J90), landscapes gathered from other workspaces
// (J99), the rules of the notations (J87), icons (J7, #104) and Docker Compose files (J100).

/** The families of the earlier slices, one of them for a call between those of slice 4. */
const EARLIER = [...Object.values(EDITS), ...Object.values(ABOUT), ...Object.values(STORIES)] as readonly FamilyOf[]
export const earlier: FamilyOf = (...asked) => pick(asked[0], EARLIER)(...asked)
/** The rules OCL decides: its own, and UML's of a stereotype's constraints. */
export const OCL_RULES = ['ocl.syntax', 'ocl.context', 'ocl.unchecked', 'ocl.definition', 'ocl.invariant', 'ocl.undecided', 'ocl.derive', 'ocl.init', 'ocl.precondition', 'ocl.postcondition', 'uml.stereotype-constraint'] as const
export interface HintSaid {
  rule: string
  rule_set: string
  severity: string
  box_id?: string
  relationship_id?: string
  view_id?: string
  message: string
}
interface RulesSaid {
  rule_sets: { id: string; name: string; on: boolean }[]
  hints: HintSaid[]
}
export const checkedOf = (said: Said | undefined) => (said as Answered).answer as unknown as RulesSaid
