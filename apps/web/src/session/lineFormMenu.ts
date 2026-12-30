import { isSysmlBehaviourLine, parseTransitionLabel, sameSysml, sameUml, tidySysmlConnection, tidyUmlConnection } from '@drillgram/model'
import type { Connection, SysmlConnection, SysmlConnectionMetaclass, WorkspaceEvent } from '@drillgram/model'
import { SYSML_RELATIONSHIP_KINDS, SYSML_RELATIONSHIP_LABEL } from '../components/canvas/sysmlForm'
import { SYSML_LINE_FIELD, newFlowRow, sysmlLineCarries, sysmlLineFieldsOf, sysmlLineFormOf, sysmlOfLineForm } from '../components/canvas/sysmlLineForm'
import type { SysmlLineForm } from '../components/canvas/sysmlLineForm'
import { NAVIGABILITY, RELATIONSHIP_KINDS, RELATIONSHIP_LABEL, endsFormOf, hasEnds, isFlowKind, relationshipKindOf, umlOfKind } from '../components/canvas/umlForm'
import type { EndsForm, RelationshipKind } from '../components/canvas/umlForm'
import type { FormChoice, FormField } from './boxFormMenu'

// The form of a line (J2, J37, J89): what it holds, what it asks, what a kind picked in it changes at once and
// what it saves. LineForm.vue shows it and DiagramEditor.vue makes its changes. The core says the same
// (`session_editor`, packages/core/src/session/forms/), for the native apps.

/** What the form of a line holds as it is typed. */
export interface LineSaid {
  label: string
  technology: string
  ends: EndsForm
  sysml: SysmlLineForm
}

/** What a line says now, as its form starts. */
export function lineSaysNow({ label = '', technology = '', uml, sysml }: Pick<Connection, 'label' | 'technology' | 'uml' | 'sysml'>): LineSaid {
  const ends = endsFormOf(uml)
  // A SysML succession or transition (SysML 6/10): its parts in the fields of a transition.
  const behaves = !uml && isSysmlBehaviourLine(sysml?.metaclass)
  return {
    label,
    technology,
    ends: behaves ? { ...ends, trigger: sysml!.trigger ?? '', guard: sysml!.guard ?? '', effect: sysml!.effect ?? '' } : ends,
    sysml: sysmlLineFormOf(sysml),
  }
}

export interface LineFormAsked {
  /** What it is in UML and SysML now. */
  kind: RelationshipKind | ''
  sysmlKind: SysmlConnectionMetaclass | ''
  technology: string
  /** UML is in use at the line: on the view, at an end, or it is UML already (J117); SysML so (J140). */
  umlShown?: boolean
  sysmlShown?: boolean
  /** The view is drawn in UML or SysML; the line has a colour or a style of its own. */
  modelled?: boolean
  styled?: boolean
}

const STYLE = 'Style'
const KIND_CHOICES: readonly FormChoice[] = [{ value: '', label: 'UML kind: none' }, ...RELATIONSHIP_KINDS.map((kind) => ({ value: kind, label: RELATIONSHIP_LABEL[kind] }))]
const SYSML_CHOICES: readonly FormChoice[] = [{ value: '', label: 'None' }, ...SYSML_RELATIONSHIP_KINDS.map((kind) => ({ value: kind, label: SYSML_RELATIONSHIP_LABEL[kind] }))]

/** What an end of an association says (J89): its multiplicity, its role, and whether it is reached from the other (issue #41). */
const endFields = (end: 'source' | 'target', other: 'source' | 'target', hint: string): FormField[] => [
  { id: `uml.${end}.multiplicity`, as: 'text', label: `${end === 'source' ? 'Source' : 'Target'} multiplicity`, hint, title: `Multiplicity at the ${end}`, under: STYLE },
  { id: `uml.${end}.role`, as: 'text', label: `${end === 'source' ? 'Source' : 'Target'} role`, hint: 'role', title: `Role at the ${end}`, under: STYLE },
  { id: `uml.${end}.navigable`, as: 'choice', label: `${end === 'source' ? 'Source' : 'Target'} navigability`, title: `Can the ${other} reach the ${end}?`, choices: NAVIGABILITY, under: STYLE },
]
const END_FIELDS: readonly FormField[] = [...endFields('source', 'target', '1'), ...endFields('target', 'source', '*')]

/** The parts of a transition (J105), a SysML one too (SysML 6/10), in fields of their own: its line says them as UML writes them. */
const TRANSITION: readonly FormField[] = [
  { id: 'trigger', as: 'text', label: 'Trigger', hint: 'e.g. tick', title: 'The event that fires it' },
  { id: 'guard', as: 'text', label: 'Guard', hint: '[Guard]', title: 'What must hold for it to fire' },
  { id: 'effect', as: 'text', label: 'Effect', hint: '/ Effect', title: 'What it does when it fires' },
]
/** A SysML succession says its guard alone. */
const SUCCESSION: readonly FormField[] = [{ id: 'guard', as: 'text', label: 'Guard', hint: '[Guard]', title: 'What must hold for it to be taken' }]

/** Its label and its technology. A line whose parts are its label asks for those (J105, SysML 6/10). */
function says({ kind, sysmlKind, technology, sysmlShown }: LineFormAsked): readonly FormField[] {
  if (kind === 'Transition' || (kind === '' && sysmlKind === 'Transition')) return TRANSITION
  if (kind === '' && sysmlKind === 'Succession') return SUCCESSION
  // A SysML line is named, as SysML names a connection; it has no technology (J176). One that has one keeps its field.
  if (sysmlShown && kind === '' && !technology) return [{ id: 'label', as: 'text', label: 'Name', hint: 'e.g. fuelLine' }]
  return [
    { id: 'label', as: 'text', label: 'Label', hint: 'What for? e.g. Sends orders to' },
    { id: 'technology', as: 'text', label: 'Technology', hint: 'How? e.g. HTTPS' },
  ]
}

/** What a kind of UML says beside its label: its ends, or a part of its own. */
function umlParts(kind: RelationshipKind | ''): readonly FormField[] {
  const own = (id: string, label: string, title: string): FormField => ({ id: `uml.${id}`, as: 'text', label, hint: label, title, under: STYLE })
  // The association a link is an instance of (J110), by its name; the line shows it.
  if (kind === 'Link') return [...END_FIELDS, own('association', 'Association', 'The association it is an instance of, e.g. places')]
  if (hasEnds(kind)) return END_FIELDS
  // Where an extend extends its use case (UML 3/15), shown after «extend».
  if (kind === 'Extend') return [own('extensionPoint', 'Extension point', 'Where it extends the use case, e.g. Discount')]
  // A flow of an activity (J106): its guard, drawn in brackets where it leaves, and whether it interrupts the region it leaves.
  if (!isFlowKind(kind)) return []
  return [
    { id: 'guard', as: 'text', label: 'Guard', hint: '[guard]', title: 'The guard: when the flow is taken', under: STYLE },
    { id: 'uml.interrupting', as: 'check', label: 'Interrupting', title: 'It stops what runs in the region it leaves', under: STYLE },
  ]
}

/** The flows and messages a connection or an interface carries (SysML 4/10, J143), as SysML declares them in its body. */
const FLOWS: FormField = {
  id: 'sysml.flows',
  as: 'entries',
  label: 'Flows it carries',
  row: 'Flow',
  parts: [
    { id: 'kind', as: 'choice', label: 'kind', title: 'A flow of items, or a message', choices: [{ value: 'flow', label: 'Flow' }, { value: 'message', label: 'Message' }] },
    { id: 'name', as: 'text', label: 'name', hint: 'name', title: 'Its name, if it has one' },
    { id: 'type', as: 'text', label: 'type', hint: 'FlowDef', title: 'What it is typed by: a flow definition' },
    { id: 'item', as: 'text', label: 'item', hint: 'Item', title: 'What it carries, as SysML writes it after "of": Fuel' },
    { id: 'runs', as: 'choice', label: 'runs', title: 'The way it runs along the line', choices: [{ value: 'forward', label: 'source → target' }, { value: 'back', label: 'target → source' }] },
  ],
  adds: { label: 'Add flow', title: 'Add a flow or a message this line carries', entry: newFlowRow(), focus: 'item' },
  removes: { label: 'Remove flow', title: 'Take this flow off the line' },
  under: STYLE,
}

/** What a kind of SysML says beside its name (J143): its item, type and the chains of its ends, as SysML writes them, and what it carries. */
const sysmlParts = (kind: SysmlConnectionMetaclass | ''): FormField[] => [
  ...sysmlLineFieldsOf(kind).map((part): FormField => {
    const { label, placeholder, title } = SYSML_LINE_FIELD[part]
    return { id: `sysml.${part}`, as: 'text', label, hint: placeholder, title, under: STYLE }
  }),
  ...(sysmlLineCarries(kind) ? [FLOWS] : []),
]

/** What the form of a line asks, as it stands. A kind picked in it is saved at once, and may make another form. */
export function lineFormMenu(asked: LineFormAsked): { fields: FormField[]; open: string[] } {
  const { kind, sysmlKind, umlShown, sysmlShown, modelled, styled } = asked
  return {
    fields: [
      ...says(asked),
      ...(umlShown ? [{ id: 'uml.kind', as: 'choice', label: 'UML relationship', choices: KIND_CHOICES, under: STYLE, asks: 'save' } as const] : []),
      ...(umlShown ? umlParts(kind) : []),
      ...(sysmlShown ? [{ id: 'sysml.kind', as: 'choice', label: 'SysML kind', choices: SYSML_CHOICES, under: STYLE, asks: 'save' } as const] : []),
      ...(sysmlShown ? sysmlParts(sysmlKind) : []),
    ],
    // Open where a look or a kind was picked, and where the kind of a relationship comes first (#57).
    open: styled || modelled || kind !== '' || sysmlKind !== '' ? [STYLE] : [],
  }
}

type Line = Pick<Connection, 'id' | 'label' | 'technology' | 'uml' | 'sysml'>

/** Without parts said, what a line said as its label, read as a transition's parts (J105): it keeps what it said. */
const partsOfLabel = (ends: EndsForm, label: string) => (ends.trigger || ends.guard || ends.effect ? undefined : parseTransitionLabel(label))

/** Another kind of UML relationship picked for a line, with the ends typed so far; `''`: none. The ends then, and the change, none where it says so already. */
export function lineKindPicked(line: Line, { label, ends }: Pick<LineSaid, 'label' | 'ends'>, kind: RelationshipKind | ''): { ends: EndsForm; events: WorkspaceEvent[] } {
  const parts = kind === 'Transition' ? partsOfLabel(ends, label) : undefined
  const now = parts ? { ...ends, trigger: parts.trigger ?? '', guard: parts.guard ?? '', effect: parts.effect ?? '' } : ends
  const uml = umlOfKind(kind, now, line.uml)
  return { ends: now, events: sameUml(tidyUmlConnection(uml), line.uml) ? [] : [{ type: 'connectionTyped', connection: line.id, ...(uml && { uml }) }] }
}

/** Another kind of SysML relationship so (J140); what it is in UML stays. */
export function lineSysmlKindPicked(line: Line, { label, ends }: Pick<LineSaid, 'label' | 'ends'>, kind: SysmlConnectionMetaclass | ''): { ends: EndsForm; events: WorkspaceEvent[] } {
  const made = (sysml: SysmlConnection | undefined): WorkspaceEvent[] => (sameSysml(sysml, line.sysml) ? [] : [{ type: 'connectionTyped', connection: line.id, sysml: sysml ?? null }])
  if (!isSysmlBehaviourLine(kind)) return { ends, events: made(kind === '' ? undefined : { metaclass: kind }) }
  // A succession says its guard alone (SysML 6/10).
  const parts = partsOfLabel(ends, label)
  const guarded = parts && { ...ends, guard: parts.guard ?? '' }
  const now = guarded ? (kind === 'Transition' ? { ...guarded, trigger: parts.trigger ?? '', effect: parts.effect ?? '' } : guarded) : ends
  const { trigger, guard, effect } = now
  return { ends: now, events: made(tidySysmlConnection({ metaclass: kind, trigger, guard, effect })) }
}

/** What the form of a line saves: a change each for its label and technology, for what it says in UML and in SysML, none where nothing changed. */
export function lineSaved(line: Line, { label, technology, ends, sysml }: LineSaid): WorkspaceEvent[] {
  const connection = line.id
  // A SysML succession or transition says its parts (SysML 6/10): they are its label too.
  if (!line.uml && line.sysml && isSysmlBehaviourLine(line.sysml.metaclass)) {
    const { trigger, guard, effect } = ends
    const after = tidySysmlConnection({ metaclass: line.sysml.metaclass, trigger, guard, effect })
    return after && !sameSysml(after, line.sysml) ? [{ type: 'connectionTyped', connection, sysml: after }] : []
  }
  const events: WorkspaceEvent[] = []
  // A transition's line says its parts (J105): they are its label.
  if (line.uml?.metaclass !== 'Transition' && (label.trim() !== (line.label ?? '') || technology.trim() !== (line.technology ?? ''))) {
    events.push({ type: 'connectionLabelled', connection, label, technology })
  }
  // The ends of a UML relationship, and the parts of a transition, when they were changed in the form (J89, J105).
  const uml = line.uml && umlOfKind(relationshipKindOf(line.uml), ends, line.uml)
  if (uml && !sameUml(endsFormOf(uml), endsFormOf(line.uml))) events.push({ type: 'connectionTyped', connection, uml })
  // A SysML line's item, type and chains (J143) so.
  if (line.sysml && sysmlLineFieldsOf(line.sysml.metaclass).length > 0) {
    const after = sysmlOfLineForm(sysml, line.sysml)
    if (!sameSysml(after, line.sysml)) events.push({ type: 'connectionTyped', connection, sysml: after })
  }
  return events
}
