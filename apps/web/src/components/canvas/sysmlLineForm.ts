import { SYSML_CONNECTION_PARTS, isSysmlConnectionMetaclass, tidySysmlConnection } from '@drillgram/model'
import type { SysmlConnection, SysmlConnectionMetaclass } from '@drillgram/model'

// What a line of the interconnection view says beyond its kind, as its form holds it (SysML 4/10,
// J143), as `sysmlForm.ts` holds a box: a flow's item, the type of a connection, an interface or a
// flow, and the feature chains of its ends, each a field of text as SysML writes it. An agent edits
// the same with `edit_relationship`. Its name is the line's label, in the field "Label".

/** The parts the form edits, in the order SysML writes them: `flow name : Type of Item from a.p to b.q`. */
export const SYSML_LINE_FIELDS = ['item', 'type', 'sourceChain', 'targetChain'] as const
export type SysmlLineField = (typeof SYSML_LINE_FIELDS)[number]

export type SysmlLineForm = Record<SysmlLineField, string>

/** What each field is called in the form, and what it asks. */
export const SYSML_LINE_FIELD: Readonly<Record<SysmlLineField, { label: string; placeholder: string; title: string }>> = {
  item: { label: 'Item', placeholder: 'Fuel', title: 'What flows, as SysML writes it after "of": Fuel, fuel : Fuel' },
  type: { label: 'Type', placeholder: 'FuelLine', title: 'What it is typed by: a connection, interface or flow definition' },
  sourceChain: { label: 'Source chain', placeholder: 'tank.fuelOut', title: 'Its first end as SysML writes it, a feature chain from where the line is written' },
  targetChain: { label: 'Target chain', placeholder: 'engine.fuelIn', title: 'Its second end, the same way' },
}

/** The fields a line of this metaclass offers: the parts of `SYSML_LINE_FIELDS` it has (`SYSML_CONNECTION_PARTS`). */
export function sysmlLineFieldsOf(metaclass: SysmlConnectionMetaclass | ''): SysmlLineField[] {
  if (!isSysmlConnectionMetaclass(metaclass)) return []
  const parts: readonly string[] = SYSML_CONNECTION_PARTS[metaclass]
  return SYSML_LINE_FIELDS.filter((field) => parts.includes(field))
}

/** The form of what a line says; empty fields for what it does not. */
export function sysmlLineFormOf(sysml: SysmlConnection | undefined): SysmlLineForm {
  return { item: sysml?.item ?? '', type: sysml?.type ?? '', sourceChain: sysml?.sourceChain ?? '', targetChain: sysml?.targetChain ?? '' }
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
  return tidySysmlConnection(rest) ?? before
}
