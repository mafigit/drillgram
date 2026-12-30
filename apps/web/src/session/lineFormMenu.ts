import { isSysmlBehaviourLine, parseTransitionLabel, sameSysml, sameUml, tidySysmlConnection, tidyUmlConnection } from '@drillgram/model'
import type { Connection, SysmlConnection, SysmlConnectionMetaclass, WorkspaceEvent } from '@drillgram/model'
import { SYSML_RELATIONSHIP_KINDS, SYSML_RELATIONSHIP_LABEL } from '../components/canvas/sysmlForm'
import { sysmlLineFieldsOf, sysmlLineFormOf, sysmlOfLineForm } from '../components/canvas/sysmlLineForm'
import type { SysmlLineForm } from '../components/canvas/sysmlLineForm'
import { NAVIGABILITY, RELATIONSHIP_KINDS, RELATIONSHIP_LABEL, endsFormOf, hasEnds, relationshipKindOf, umlOfKind } from '../components/canvas/umlForm'
import type { EndsForm, RelationshipKind } from '../components/canvas/umlForm'
import type { FormChoice, FormField } from './boxFormMenu'

// The form of a line (J2, J37, J89): what it holds, what it asks, what a kind picked in it changes at once and
// what it saves. LineForm.vue shows it and DiagramEditor.vue makes its changes; what a transition, a flow, an extend,
// a link and a kind of SysML ask beside these fields the page still knows itself. The core says the same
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

/** Its label and its technology. A line whose parts are its label asks for those (J105, SysML 6/10). */
function says({ kind, sysmlKind, technology, sysmlShown }: LineFormAsked): FormField[] {
  if (kind === 'Transition' || (kind === '' && isSysmlBehaviourLine(sysmlKind))) return []
  // A SysML line is named, as SysML names a connection; it has no technology (J176). One that has one keeps its field.
  if (sysmlShown && kind === '' && !technology) return [{ id: 'label', as: 'text', label: 'Name', hint: 'e.g. fuelLine' }]
  return [
    { id: 'label', as: 'text', label: 'Label', hint: 'What for? e.g. Sends orders to' },
    { id: 'technology', as: 'text', label: 'Technology', hint: 'How? e.g. HTTPS' },
  ]
}

/** What the form of a line asks, as it stands. A kind picked in it is saved at once, and may make another form. */
export function lineFormMenu(asked: LineFormAsked): { fields: FormField[]; open: string[] } {
  const { kind, sysmlKind, umlShown, sysmlShown, modelled, styled } = asked
  return {
    fields: [
      ...says(asked),
      ...(umlShown ? [{ id: 'uml.kind', as: 'choice', label: 'UML relationship', choices: KIND_CHOICES, under: STYLE, asks: 'save' } as const] : []),
      ...(umlShown && hasEnds(kind) ? END_FIELDS : []),
      ...(sysmlShown ? [{ id: 'sysml.kind', as: 'choice', label: 'SysML kind', choices: SYSML_CHOICES, under: STYLE, asks: 'save' } as const] : []),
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
