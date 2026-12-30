import { SYSML_CONNECTION_PARTS, isSysmlConnectionMetaclass, tidySysmlConnection } from '@drillgram/model'
import type { SysmlConnection, SysmlConnectionMetaclass, SysmlLineFlow } from '@drillgram/model'

// What a line of the interconnection view says beyond its kind, as its form holds it (SysML 4/10,
// J143), as `sysmlForm.ts` holds a box: a flow's item, the type of a connection, an interface or a
// flow, and the feature chains of its ends, each a field of text as SysML writes it; a connection's
// and an interface's flows and messages, a row each. An agent edits the same with
// `edit_relationship`. Its name is the line's label, in the field "Label".

/** The parts the form edits, in the order SysML writes them: `flow name : Type of Item from a.p to b.q`; a junction's end its multiplicity, `[1] s ::> a.x`. */
export const SYSML_LINE_FIELDS = ['item', 'type', 'sourceChain', 'targetChain', 'multiplicity'] as const
export type SysmlLineField = (typeof SYSML_LINE_FIELDS)[number]

/** A flow or a message a connection carries, as its row in the form says it: a text each. */
export interface SysmlFlowRow {
  kind: SysmlLineFlow['kind']
  name: string
  type: string
  item: string
  /** `back`: from the line's target to its source. */
  runs: 'forward' | 'back'
  /** Which of the line's flows it shows, by its place among them; absent for one added in the form. */
  from?: number
}

export type SysmlLineForm = Record<SysmlLineField, string> & { flows: SysmlFlowRow[] }

/** A row for a flow added in the form: a flow of nothing said yet, from the line's source to its target. */
export function newFlowRow(): Omit<SysmlFlowRow, 'from'> {
  return { kind: 'flow', name: '', type: '', item: '', runs: 'forward' }
}

/** Whether a line of this metaclass carries flows and messages: a connection, an interface. */
export function sysmlLineCarries(metaclass: SysmlConnectionMetaclass | ''): boolean {
  return isSysmlConnectionMetaclass(metaclass) && (SYSML_CONNECTION_PARTS[metaclass] as readonly string[]).includes('flows')
}

/** What each field is called in the form, and what it asks. */
export const SYSML_LINE_FIELD: Readonly<Record<SysmlLineField, { label: string; placeholder: string; title: string }>> = {
  item: { label: 'Item', placeholder: 'Fuel', title: 'What flows, as SysML writes it after "of": Fuel, fuel : Fuel' },
  type: { label: 'Type', placeholder: 'FuelLine', title: 'What it is typed by: a connection, interface or flow definition' },
  sourceChain: { label: 'Source chain', placeholder: 'tank.fuelOut', title: 'Its first end as SysML writes it, a feature chain from where the line is written' },
  targetChain: { label: 'Target chain', placeholder: 'engine.fuelIn', title: 'Its second end, the same way' },
  multiplicity: { label: 'End multiplicity', placeholder: '1', title: 'How many at this end of the connection, as SysML writes it in brackets before the end: 1, 0..1' },
}

/** The fields a line of this metaclass offers: the parts of `SYSML_LINE_FIELDS` it has (`SYSML_CONNECTION_PARTS`). */
export function sysmlLineFieldsOf(metaclass: SysmlConnectionMetaclass | ''): SysmlLineField[] {
  if (!isSysmlConnectionMetaclass(metaclass)) return []
  const parts: readonly string[] = SYSML_CONNECTION_PARTS[metaclass]
  return SYSML_LINE_FIELDS.filter((field) => parts.includes(field))
}

/** The form of what a line says; empty fields for what it does not. */
export function sysmlLineFormOf(sysml: SysmlConnection | undefined): SysmlLineForm {
  const flows = (sysml?.flows ?? []).map((flow, from): SysmlFlowRow => ({ kind: flow.kind, name: flow.name ?? '', type: flow.type ?? '', item: flow.item ?? '', runs: flow.isReversed ? 'back' : 'forward', from }))
  return { item: sysml?.item ?? '', type: sysml?.type ?? '', sourceChain: sysml?.sourceChain ?? '', targetChain: sysml?.targetChain ?? '', multiplicity: sysml?.multiplicity ?? '', flows }
}

/** What a flow says, without the text it was read from. */
const partsOf = ({ text: _text, ...parts }: SysmlLineFlow) => parts

/**
 * A row as the flow it is: the line's flow it shows where the row says the same (its text kept, so
 * that the export writes it as it came in), else one of the row's parts alone, written from them.
 */
function flowOfRow(row: SysmlFlowRow, before: readonly SysmlLineFlow[]): SysmlLineFlow {
  const fresh: SysmlLineFlow = { kind: row.kind, name: row.name, type: row.type, item: row.item, ...(row.runs === 'back' && { isReversed: true as const }) }
  const was = row.from === undefined ? undefined : before[row.from]
  const tidy = tidySysmlConnection({ metaclass: 'ConnectionUsage', flows: [fresh] })?.flows?.[0] ?? { kind: row.kind }
  return was !== undefined && JSON.stringify(partsOf(was)) === JSON.stringify(tidy) ? was : tidy
}

/**
 * The line as the form says it: its parts of the form as typed (an empty field none), the rest of
 * what it said as it was; only the parts its metaclass has (`tidySysmlConnection`).
 */
export function sysmlOfLineForm(form: SysmlLineForm, before: SysmlConnection): SysmlConnection {
  const fields = sysmlLineFieldsOf(before.metaclass)
  const rest: Record<string, unknown> = { ...before }
  for (const field of SYSML_LINE_FIELDS) delete rest[field]
  for (const field of fields) rest[field] = form[field]
  if (sysmlLineCarries(before.metaclass)) rest.flows = form.flows.map((row) => flowOfRow(row, before.flows ?? []))
  return tidySysmlConnection(rest) ?? before
}
