import { isSysmlToken, isTrivia, sysmlSpan } from './cst'
import { tidyRequirementLineParts, tidySysmlConstraint, tidySysmlExpression } from '../requirements'
import { tidySysmlFeature } from '../model'
import type { SysmlNode } from './cst'
import type { SysmlTextElement, SysmlTextReference } from './document'
import type { RequirementConnectionMetaclass, SysmlConstraint, SysmlFrame, SysmlRequirementParts, SysmlStakeholderRow } from '../requirements'
import type { SysmlMetaclass } from '../model'

// Requirements read into boxes and lines (SysML 5/10), for the import (`import.ts`) and for the
// export of an imported text (`export.ts`), which must read a text exactly as the import does.
//
// - A requirement and a constraint, each a definition or a usage, is a box, unless it is a member
//   by a keyword: `require constraint`, `verify r`, an `objective` (those are no boxes of their own).
// - A requirement's first `subject v : Vehicle;` is its subject, and each `require constraint` and
//   `assume constraint` that says no more than a name, a type and an expression is a row of it; a
//   constraint's expression (the last thing in its body) is its expression. What says more stays
//   kept text (`require fullMass;`, a constraint with a doc of its own). Its stakeholders, concerns
//   and frames are rows, also one that says more (`stakeholder :>> owner;`, `frame concern c { … }`):
//   that row keeps its member as written.
// - `satisfy R by x;` is a line from x to R; `verify R;` in a box a line from that box to R, and so
//   is `verification { objective { verify R; } }` in a box, which the export writes for a verify
//   (only a requirement's body takes `verify R;` itself); a connection `#derivation` with an
//   `#original` end and `#derive` ends a line from each derived requirement to the original one; a
//   dependency `#refinement` a line from each client to each supplier; `require r1;` in a box a line
//   from that box to r1 (SysML 7/10). Only where every end is a
//   box; else the statement is kept text. A declaration in a satisfy (`satisfy requirement r : R by
//   x`), a negated one and one with a body stay text too.

/** The requirements' and constraints' metaclasses of the text that are boxes, for `BOXES`. */
export const REQUIREMENT_BOXES: Readonly<Record<string, SysmlMetaclass>> = {
  RequirementDefinition: 'RequirementDefinition',
  RequirementUsage: 'RequirementUsage',
  ConstraintDefinition: 'ConstraintDefinition',
  ConstraintUsage: 'ConstraintUsage',
  // A concern def, a concern, a viewpoint def and a viewpoint (#103): requirements, with their rows.
  ConcernDefinition: 'ConcernDefinition',
  ConcernUsage: 'ConcernUsage',
  ViewpointDefinition: 'ViewpointDefinition',
  ViewpointUsage: 'ViewpointUsage',
}

/**
 * Whether an element the box list names is a box here: not a requirement or a constraint that is a
 * member by a keyword, and not a concern that is a row of the requirement it stands in (`concern
 * noise : Noise;`).
 */
export function requirementIsBox(element: SysmlTextElement): boolean {
  if (REQUIREMENT_BOXES[element.metaclass] === undefined) return true
  if (element.owner !== undefined && isRequirementText(element.owner) && otherRowKind(element) !== undefined) return false
  return element.membership === undefined
}

/** Whether an element of the text is a requirement whose box keeps the rows: a requirement, a concern or a viewpoint, a definition or a usage. */
const REQUIREMENT_TEXTS: readonly string[] = ['RequirementDefinition', 'RequirementUsage', 'ConcernDefinition', 'ConcernUsage', 'ViewpointDefinition', 'ViewpointUsage']
const isRequirementText = (element: SysmlTextElement | undefined) => element !== undefined && REQUIREMENT_TEXTS.includes(element.metaclass)
const isConstraintText = (element: SysmlTextElement | undefined) => element?.metaclass === 'ConstraintDefinition' || element?.metaclass === 'ConstraintUsage'

/** The nodes of a body that are no member and no token: its expression. */
function expressionNodes(element: SysmlTextElement): SysmlNode[] {
  return (element.body?.children ?? []).filter((child): child is SysmlNode => !isSysmlToken(child) && child.element !== true)
}

/**
 * The expression at the end of an element's body, as written, but that its lines after the first are
 * as deep as they are below the line it starts on (`a and\n    b`): so it is the same wherever it is
 * written, and the writer puts it at its place (`SysmlTextEditor.setResult`, a member's lines). None
 * when it has none.
 */
export function sysmlBodyExpression(element: SysmlTextElement, text: string): { text: string; node: SysmlNode } | undefined {
  const nodes = expressionNodes(element)
  if (nodes.length !== 1) return undefined
  const span = sysmlSpan(nodes[0]!)
  const lineStart = Math.max(text.lastIndexOf('\n', span.start - 1), text.lastIndexOf('\r', span.start - 1)) + 1
  const base = /^[ \t]*/.exec(text.slice(lineStart, span.start))![0]
  const written = text.slice(span.start, span.end).replace(/(\r\n|\r|\n)([ \t]*)/g, (_, _end: string, indent: string) => `\n${indent.startsWith(base) ? indent.slice(base.length) : ''}`)
  return { text: written, node: nodes[0]! }
}

/** Whether an element's body holds nothing but an expression (or nothing at all, `;`). */
function bodyHoldsOnlyAnExpression(element: SysmlTextElement): boolean {
  return element.members.length === 0 && expressionNodes(element).length <= 1 && (element.body?.children ?? []).every((child) => !isSysmlToken(child) || isTrivia(child) || ['{', '}', ';'].includes(child.text))
}

/** Whether nothing modifies an element beyond what a row says; a multiplicity too, where the row keeps one. */
function plain(element: SysmlTextElement, multiplied = false): boolean {
  const m = element.modifiers
  return (
    element.visibility === undefined &&
    !element.afterThen &&
    (multiplied || element.multiplicity === undefined) &&
    element.value === undefined &&
    element.shortName === undefined &&
    m.direction === undefined &&
    !(m.isAbstract || m.isVariation || m.isIndividual || m.isDerived || m.isConstant || m.isReference || m.isEnd || m.isOrdered || m.isNonunique || m.isNegated) &&
    m.portion === undefined
  )
}

const typedOnce = (element: SysmlTextElement) => element.references.length <= 1 && element.references.every((reference) => reference.role === 'typing' && !reference.conjugated)

/** Whether a member is a requirement's subject as a row of it: its first subject, a name and at most a type. */
export function isSubjectRow(element: SysmlTextElement, owner: SysmlTextElement): boolean {
  if (element.membership !== 'subject' || element.metaclass !== 'ReferenceUsage') return false
  if (owner.members.find((member) => member.membership === 'subject') !== element) return false
  return element.name !== undefined && plain(element) && typedOnce(element) && element.members.length === 0 && expressionNodes(element).length === 0
}

/**
 * Whether a member is a row of a requirement's require or assume constraints, and which: one that
 * says a name, a type and an expression (`require constraint { … }`), and one that says more
 * (#103: `require #goal g;`, `require constraint c5 :>> c;`), kept as written. `require fullMass;`,
 * which names what it requires, is none: a line where that is a box, else kept text.
 */
function constraintRowKind(element: SysmlTextElement): 'require' | 'assume' | undefined {
  if (element.metaclass !== 'ConstraintUsage' || (element.membership !== 'require' && element.membership !== 'assume')) return undefined
  if (!new RegExp(`^${element.membership}\\b`).test(element.text) || namesWhatItRequires(element)) return undefined
  return element.membership
}

/** Whether a row of constraints says no more than a name, a type and an expression: `require constraint fuelled : Fuelled { fuel > 0 }`. */
const isPlainConstraintRow = (element: SysmlTextElement) => /^(require|assume)\s+constraint\b/.test(element.text) && plain(element) && typedOnce(element) && bodyHoldsOnlyAnExpression(element)

/** A member with no body to speak of: `;` or `{ }`. */
const bodiless = (element: SysmlTextElement) => element.members.length === 0 && expressionNodes(element).length === 0 && bodyHoldsOnlyAnExpression(element)

/** The rows of a requirement besides its subject and constraints (SysML 5/10): its stakeholders, its concerns, what it frames. */
type OtherRow = 'stakeholders' | 'concerns' | 'frames'

/**
 * Which of those rows a member is: `stakeholder se : Engineer;`, `concern noise : Noise;`, `frame
 * modularity;` (SysML 5/10), and also what says more (SysML 7/10): `stakeholder :>> owner;`, `frame
 * concern c { … }`, a concern with a body. Those keep their member as written (`isPlainRow` false).
 */
function otherRowKind(element: SysmlTextElement): OtherRow | undefined {
  if (element.metaclass === 'PartUsage' && element.membership === 'stakeholder') return /^stakeholder\b/.test(element.text) ? 'stakeholders' : undefined
  if (element.metaclass !== 'ConcernUsage') return undefined
  if (element.membership === undefined) return /^concern\b/.test(element.text) ? 'concerns' : undefined
  return element.membership === 'frame' && /^frame\b/.test(element.text) ? 'frames' : undefined
}

/** Whether a row says no more than a row's parts: a stakeholder's or a concern's name, type and multiplicity, a frame's concern by name. */
function isPlainRow(element: SysmlTextElement, kind: OtherRow): boolean {
  if (kind !== 'frames') return element.name !== undefined && plain(element, true) && typedOnce(element) && bodiless(element)
  if (/^frame\s+(concern\b|#)/.test(element.text)) return false
  const [reference] = element.references
  return element.name === undefined && element.references.length === 1 && reference!.role === 'referenceSubsetting' && plain(element, true) && bodiless(element)
}

/** A member as written, its lines after the first as deep as they are below the line it starts on: so it is the same wherever it is written. */
function writtenOf(element: SysmlTextElement, text: string): string {
  const span = sysmlSpan(element.node)
  const lineStart = Math.max(text.lastIndexOf('\n', span.start - 1), text.lastIndexOf('\r', span.start - 1)) + 1
  const base = /^[ \t]*/.exec(text.slice(lineStart, span.start))![0]
  return text.slice(span.start, span.end).replace(/(\r\n|\r|\n)([ \t]*)/g, (_, _end: string, indent: string) => `\n${indent.startsWith(base) ? indent.slice(base.length) : indent.trimStart()}`)
}

/** What a row that says more is named by: its name, else the feature it redefines or subsets, else what it is. */
const rowName = (element: SysmlTextElement) => element.name ?? element.effectiveName ?? element.references.find((reference) => reference.role !== 'typing')?.text ?? element.references[0]?.text ?? (element.membership === 'stakeholder' ? 'stakeholder' : 'concern')

/** A stakeholder or a concern as its row keeps it; one that says more with its member as written. */
function rowFeatureOf(element: SysmlTextElement, kind: OtherRow, text: string): SysmlStakeholderRow | undefined {
  if (isPlainRow(element, kind)) return tidySysmlFeature({ name: element.name, type: element.references[0]?.text, multiplicity: element.multiplicity?.text }, false)
  return { name: rowName(element), written: writtenOf(element, text) }
}

/** A frame as its row keeps it: the concern by its name as written and how many (`c3[0..*]`), or its member as written. */
function frameOf(element: SysmlTextElement, text: string): SysmlFrame {
  return isPlainRow(element, 'frames') ? `${element.references[0]!.text}${element.multiplicity?.text ?? ''}` : { name: rowName(element), written: writtenOf(element, text) }
}

/** The stakeholders, concerns and frames among the members of a requirement (or of a case's objective), as its rows keep them. */
export function stakeholderRows(owner: SysmlTextElement, text: string): Pick<SysmlRequirementParts, 'stakeholders' | 'concerns' | 'frames'> {
  const others = (kind: OtherRow) => owner.members.filter((member) => otherRowKind(member) === kind)
  const stakeholders = others('stakeholders').flatMap((member) => rowFeatureOf(member, 'stakeholders', text) ?? [])
  const concerns = others('concerns').flatMap((member) => rowFeatureOf(member, 'concerns', text) ?? [])
  const frames = others('frames').map((member) => frameOf(member, text))
  return { ...(stakeholders.length > 0 && { stakeholders }), ...(concerns.length > 0 && { concerns }), ...(frames.length > 0 && { frames }) }
}

/** Whether a member is a stakeholder, a concern or a frame, a row of its owner's. */
export const isStakeholderRow = (element: SysmlTextElement): boolean => otherRowKind(element) !== undefined

/** Whether a member of an owner is one of the parts of a requirement the import reads into its box: a subject, a constraint, a stakeholder, a concern, a frame. */
export function isRequirementRow(element: SysmlTextElement, owner: SysmlTextElement): boolean {
  if (!isRequirementText(owner)) return false
  return isSubjectRow(element, owner) || constraintRowKind(element) !== undefined || otherRowKind(element) !== undefined
}

/** A constraint of a requirement as its row keeps it; one that says more with its member as written. */
function constraintOf(element: SysmlTextElement, text: string): SysmlConstraint | undefined {
  if (!isPlainConstraintRow(element)) return tidySysmlConstraint({ name: element.name ?? element.effectiveName, written: writtenOf(element, text) })
  return tidySysmlConstraint({ name: element.name, type: element.references[0]?.text, expression: sysmlBodyExpression(element, text)?.text })
}

/** The parts of a requirement's or a constraint's box read from its text: subject, constraints, expression. */
export function requirementData(element: SysmlTextElement, text: string): SysmlRequirementParts {
  if (isConstraintText(element)) {
    const expression = tidySysmlExpression(sysmlBodyExpression(element, text)?.text)
    return expression === undefined ? {} : { expression }
  }
  if (!isRequirementText(element)) return {}
  const subject = element.members.find((member) => isSubjectRow(member, element))
  const rows = (kind: 'require' | 'assume') => element.members.filter((member) => constraintRowKind(member) === kind).flatMap((member) => constraintOf(member, text) ?? [])
  const [require, assume] = [rows('require'), rows('assume')]
  return {
    ...(subject !== undefined && { subject: tidySysmlFeature({ name: subject.name, type: subject.references[0]?.text }) }),
    ...(require.length > 0 && { require }),
    ...(assume.length > 0 && { assume }),
    ...stakeholderRows(element, text),
  }
}

/** The text's rows of a requirement's subject, constraints, stakeholders, concerns or frames, in order. */
export function requirementRowTexts(owner: SysmlTextElement, part: 'subject' | 'require' | 'assume' | OtherRow): SysmlTextElement[] {
  return owner.members.filter((member) => (part === 'subject' ? isSubjectRow(member, owner) : part === 'require' || part === 'assume' ? constraintRowKind(member) === part : otherRowKind(member) === part))
}

/** A line of requirements as read: from one box to another, by their ids. */
export interface RequirementLine {
  from: string
  to: string
  metaclass: RequirementConnectionMetaclass
  label?: string
  /** Of a require or an assume (#103): how many, as written, without its brackets. */
  multiplicity?: string
}

/** The last name of a reference: `derivation` of `RequirementDerivation::derivation`. */
const lastName = (reference: SysmlTextReference) => reference.path.at(-1)?.at(-1)
/** Whether an element is marked by exactly one metadata, one of these names (short or long). */
const markedAs = (element: SysmlTextElement, names: readonly string[]) => {
  const metadata = element.references.filter((reference) => reference.role === 'metadata')
  return metadata.length === 1 && names.includes(lastName(metadata[0]!) ?? '')
}
const DERIVATION = ['derivation', 'DerivationMetadata']
const ORIGINAL = ['original', 'OriginalRequirementMetadata']
const DERIVED = ['derive', 'DerivedRequirementMetadata']
const REFINEMENT = ['refinement', 'Refinement']

/** Whether a statement has nothing beyond its keyword and its names: no name, no body, no prefix. */
const bare = (element: SysmlTextElement, keyword: string) =>
  new RegExp(`^${keyword}\\s`).test(element.text) &&
  element.name === undefined &&
  element.shortName === undefined &&
  (keyword === 'verification' || element.members.length === 0) &&
  expressionNodes(element).length === 0 &&
  !element.modifiers.isNegated

/** Whether a require says nothing beyond its keyword and what it names: no prefix. */
const plainRequire = (element: SysmlTextElement) => element.visibility === undefined && element.value === undefined && !element.afterThen && Object.values(element.modifiers).every((modifier) => modifier === undefined || modifier === false)

/**
 * Whether a require or an assume names what it requires and says no more but how many: `require r1;`,
 * `require c2 [0..*];`, `assume r1;` (#103). A line where what it names is a box.
 */
function namesWhatItRequires(element: SysmlTextElement): boolean {
  const kind = element.membership
  if (element.metaclass !== 'ConstraintUsage' || (kind !== 'require' && kind !== 'assume') || !bare(element, kind)) return false
  return element.references.length === 1 && element.references[0]!.role === 'referenceSubsetting' && plainRequire(element)
}

/** Whether a member is `verify R;`, and no more. */
const isVerify = (element: SysmlTextElement) =>
  element.metaclass === 'RequirementUsage' && element.membership === 'verify' && bare(element, 'verify') && element.references.length === 1 && element.references[0]!.role === 'referenceSubsetting'

/**
 * The lines a statement of requirements draws, each end resolved to a box by `box` (`undefined`:
 * no box, `null`: a box no longer there); undefined when it is no such statement or an end is no
 * box. `owner` is the box the statement stands in, if any.
 */
export function requirementLines(element: SysmlTextElement, owner: string | undefined, box: (reference: SysmlTextReference) => string | null | undefined): (RequirementLine | null)[] | undefined {
  const ends = (references: SysmlTextReference[]) => references.map(box)
  const resolved = (ids: (string | null | undefined)[]): ids is (string | null)[] => ids.every((id) => id !== undefined)
  const line = (from: string | null, to: string | null, metaclass: RequirementConnectionMetaclass, label?: string, multiplicity?: string): RequirementLine | null =>
    from === null || to === null ? null : { from, to, metaclass, ...(label !== undefined && { label }), ...(multiplicity !== undefined && { multiplicity }) }
  const roles = element.references.map((reference) => reference.role)
  switch (element.metaclass) {
    case 'SatisfyRequirementUsage': {
      if (!bare(element, 'satisfy') || roles.join() !== 'referenceSubsetting,satisfactionSubject') return undefined
      const [to, from] = ends(element.references)
      return resolved([to, from]) ? [line(from!, to!, 'Satisfy')] : undefined
    }
    case 'RequirementUsage': {
      if (owner === undefined || !isVerify(element)) return undefined
      const [to] = ends(element.references)
      return to === undefined ? undefined : [line(owner, to, 'Verify')]
    }
    case 'ConstraintUsage': {
      // `require r1;` in a requirement (SysML 7/10), with how many (`require c2 [0..*];`) and `assume r1;`
      // (#103): a line from it to what it names, where both are boxes.
      if (owner === undefined || !namesWhatItRequires(element)) return undefined
      const metaclass = element.membership === 'assume' ? 'Assume' : 'Require'
      const [to] = ends(element.references)
      return to === undefined ? undefined : [line(owner, to, metaclass, undefined, tidyRequirementLineParts({ metaclass, multiplicity: element.multiplicity?.text }).multiplicity)]
    }
    case 'VerificationCaseUsage': {
      // `verification { objective { verify R; } }` in a box: what the export writes for a verify
      // from a box that is no verification case (SysML 7/10 brings those).
      const objective = element.members[0]
      if (owner === undefined || !bare(element, 'verification') || element.references.length > 0 || element.members.length !== 1) return undefined
      if (objective?.membership !== 'objective' || objective.name !== undefined || objective.references.length > 0 || expressionNodes(objective).length > 0) return undefined
      if (objective.members.length === 0 || !objective.members.every(isVerify)) return undefined
      const targets = ends(objective.members.map((member) => member.references[0]!))
      return resolved(targets) ? targets.map((to) => line(owner, to, 'Verify')) : undefined
    }
    case 'ConnectionUsage': {
      if (!markedAs(element, DERIVATION) || roles.join() !== 'metadata' || element.name !== undefined || element.shortName !== undefined || element.members.length < 2) return undefined
      const endOf = (member: SysmlTextElement) =>
        member.modifiers.isEnd && member.name === undefined && member.members.length === 0 && member.references.length === 2 && member.references[1]!.role === 'referenceSubsetting' ? member.references[1]! : undefined
      const originals = element.members.filter((member) => markedAs(member, ORIGINAL))
      const derived = element.members.filter((member) => markedAs(member, DERIVED))
      if (originals.length !== 1 || derived.length === 0 || originals.length + derived.length !== element.members.length) return undefined
      const references = [...originals, ...derived].map(endOf)
      if (references.some((reference) => reference === undefined)) return undefined
      const ids = ends(references as SysmlTextReference[])
      if (!resolved(ids)) return undefined
      const [original, ...rest] = ids
      return rest.map((from) => line(from, original!, 'Derivation'))
    }
    case 'Dependency': {
      if (!markedAs(element, REFINEMENT)) return undefined
      const of = (role: string) => element.references.filter((reference) => reference.role === role)
      const [clients, suppliers] = [ends(of('client')), ends(of('supplier'))]
      if (clients.length === 0 || suppliers.length === 0 || !resolved(clients) || !resolved(suppliers)) return undefined
      return clients.flatMap((from) => suppliers.map((to) => line(from, to, 'Refinement', element.name)))
    }
    default:
      return undefined
  }
}
