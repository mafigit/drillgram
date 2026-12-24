import { isRequirementRow, requirementLines, requirementRowTexts } from './importRequirements'
import { sysmlName } from './writer'
import { sysmlReferenceName } from '../tree'
import { REQUIREMENT_CONNECTION_METACLASSES } from '../requirements'
import { isSysmlCase, isVerificationCase } from '../cases'
import { isSysmlUsage } from '../model'
import type { SysmlEditTarget, SysmlPlace, SysmlTextEditor } from './editor'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlMemberDescription } from './writer'
import type { SysmlTree, SysmlTreeNode } from '../tree'
import type { SysmlConstraint } from '../requirements'
import type { SysmlElement, SysmlFeature } from '../model'
import type { Relationship } from '../../diagram/model'

// Requirements written as SysML v2 text (SysML 5/10), for the export (`export.ts`): a box's
// subject, constraints and expression as its members, and the lines of requirements as the
// statements SysML v2 writes them in. A drawn model is written fresh; an imported text is edited
// only where the workspace differs from what the import reads of it.
//
// - A satisfy is `satisfy R by x;`, a derivation the Requirement Derivation library's connection
//   with an `#original` end and a `#derive` end, a refinement `#refinement dependency from a to b;`:
//   each in the innermost box that holds both its ends, else at the top. Library names are
//   qualified (`#RequirementDerivation::derivation`), so the text needs no import to read.
// - A verify is `verification { objective { verify R; } }` in the box that verifies: SysML v2 takes
//   `verify` in a requirement's body only, and a verification case comes in SysML 7/10.
// - A name of a feature where SysML wants an accessible one (a satisfy's ends, a derivation's, a
//   verify's) goes through the usages it is nested in with dots: `vehicle.engine`.

const DERIVATION = '#RequirementDerivation::derivation'
const ORIGINAL = '#RequirementDerivation::original'
const DERIVED = '#RequirementDerivation::derive'
const REFINEMENT = '#ModelingMetadata::refinement'

const isRequirementLine = (line: Relationship) => (REQUIREMENT_CONNECTION_METACLASSES as readonly string[]).includes(line.sysml?.metaclass ?? '')
/** A line written as a statement of requirements: not a verify from a verification case, which its objective says (SysML 7/10, `exportCases.ts`). */
const isRequirementStatementLine = (tree: SysmlTree, line: Relationship) => isRequirementLine(line) && !(line.sysml?.metaclass === 'Verify' && isVerificationCase(tree.nodes.get(line.from)?.element.sysml?.metaclass))

/** A box's subject as its member writes it: `subject v : Vehicle;`. */
const subjectText = (subject: SysmlFeature) => `subject ${sysmlName(subject.name)}${subject.type !== undefined ? ` : ${subject.type}` : ''};`

/** A constraint of a requirement as its member writes it: `require constraint fuelled : Fuelled { fuel > 0 }`. */
function constraintText(kind: 'require' | 'assume', constraint: SysmlConstraint): string {
  const head = [`${kind} constraint`, constraint.name !== undefined ? sysmlName(constraint.name) : undefined, constraint.type !== undefined ? `: ${constraint.type}` : undefined].filter(Boolean).join(' ')
  return constraint.expression === undefined ? `${head};` : `${head} { ${constraint.expression} }`
}

/** A stakeholder or a concern of a requirement as its member writes it: `stakeholder se : 'Systems Engineer';`, `concern noise : Noise[0..1];`. */
const rowText = (keyword: 'stakeholder' | 'concern', row: SysmlFeature) =>
  `${keyword} ${sysmlName(row.name)}${row.type !== undefined ? ` : ${row.type}` : ''}${row.multiplicity !== undefined ? `[${row.multiplicity}]` : ''};`

/** The members a part of a requirement's rows writes, in order; a row that says more as it was written. */
export function partTexts(sysml: SysmlElement, part: RequirementRowPart): string[] {
  switch (part) {
    case 'subject':
      return sysml.subject === undefined ? [] : [subjectText(sysml.subject)]
    case 'require':
    case 'assume':
      return (sysml[part] ?? []).map((row) => row.written ?? constraintText(part, row))
    case 'stakeholders':
      return (sysml.stakeholders ?? []).map((row) => row.written ?? rowText('stakeholder', row))
    case 'concerns':
      return (sysml.concerns ?? []).map((row) => row.written ?? rowText('concern', row))
    case 'frames':
      return (sysml.frames ?? []).map((frame) => (typeof frame === 'string' ? `frame ${frame};` : frame.written))
  }
}

/** The parts a box writes as its own members: a case's stakeholders, concerns and frames are its objective's (SysML 7/10, `exportCases.ts`). */
const ownParts = (sysml: SysmlElement, parts: readonly RequirementRowPart[]) => (isSysmlCase(sysml.metaclass) ? parts.filter((part) => part !== 'stakeholders' && part !== 'concerns' && part !== 'frames') : parts)

/** The parts of a requirement written as rows: the subject and its stakeholders first, the rest after the attributes. */
export type RequirementRowPart = 'subject' | 'stakeholders' | 'require' | 'assume' | 'concerns' | 'frames'
const FIRST: readonly RequirementRowPart[] = ['subject', 'stakeholders']
const ROWS: readonly RequirementRowPart[] = ['require', 'assume', 'concerns', 'frames']

/** What a requirement's or a constraint's data writes as members of its box, fresh: the subject and stakeholders first, the constraints, concerns and frames after the rows, the expression last. */
export function requirementMembers(sysml: SysmlElement | undefined): { first: SysmlMemberDescription[]; rows: SysmlMemberDescription[]; last: SysmlMemberDescription[] } {
  const text = (value: string): SysmlMemberDescription => ({ kind: 'text', text: value })
  const of = (parts: readonly RequirementRowPart[]) => (sysml === undefined ? [] : ownParts(sysml, parts).flatMap((part) => partTexts(sysml, part)).map(text))
  return {
    first: of(FIRST),
    rows: of(ROWS),
    last: sysml?.expression !== undefined ? [text(sysml.expression)] : [],
  }
}

/** The box a statement of a line stands in: the verifier for a verify, the requirement that requires for a require, else the innermost box around both ends; undefined at the top. */
export function ownerOf(tree: SysmlTree, line: Relationship): SysmlTreeNode | undefined {
  const [from, to] = [tree.nodes.get(line.from)!, tree.nodes.get(line.to)!]
  if (line.sysml?.metaclass === 'Verify' || line.sysml?.metaclass === 'Require' || line.sysml?.metaclass === 'Assume') return from
  const around = new Set<SysmlTreeNode>()
  for (let at = from.parent; at !== undefined; at = at.parent) around.add(at)
  for (let at = to.parent; at !== undefined; at = at.parent) if (around.has(at)) return at
  return undefined
}

/** A name of a box as a statement in an owner writes it. */
export function nameIn(tree: SysmlTree, owner: SysmlTreeNode | undefined, target: string): string {
  // Written as a member of the owner: a node of no box of its own whose parent is the owner.
  const here = owner === undefined ? undefined : ({ element: { id: '', kind: 'box', name: '' }, parent: owner, children: [] } as SysmlTreeNode)
  return sysmlReferenceName(tree, here, tree.nodes.get(target)!)
}

/** Whether a box is written as a usage: a feature, whose members a name reaches with a dot. */
const isFeature = (node: SysmlTreeNode | undefined) => node !== undefined && !node.boundary && (node.element.sysml === undefined || isSysmlUsage(node.element.sysml.metaclass))

/**
 * A feature as a statement in an owner names it where SysML wants an accessible feature (a satisfy's
 * ends, a derivation's, a verify's): through the usages it is nested in with dots
 * (`vehicle.engine`), the rest as a qualified name.
 */
export function featureIn(tree: SysmlTree, owner: SysmlTreeNode | undefined, target: string): string {
  const chain: SysmlTreeNode[] = [tree.nodes.get(target)!]
  while (isFeature(chain[0]!.parent) && chain[0]!.parent !== owner && !isAround(chain[0]!.parent!, owner)) chain.unshift(chain[0]!.parent!)
  return [nameIn(tree, owner, chain[0]!.element.id), ...chain.slice(1).map((node) => sysmlName(node.element.name))].join('.')
}

/** Whether a box is the owner or around it: a statement there finds its members by name. */
function isAround(node: SysmlTreeNode, owner: SysmlTreeNode | undefined): boolean {
  for (let at = owner; at !== undefined; at = at.parent) if (at === node) return true
  return false
}

/** The statements of these lines, written in an owner, a derivation's ends with one original in one statement. */
function statements(tree: SysmlTree, owner: SysmlTreeNode | undefined, lines: Relationship[]): string[] {
  const name = (id: string) => nameIn(tree, owner, id)
  const feature = (id: string) => featureIn(tree, owner, id)
  const written: string[] = []
  const verified: string[] = []
  const derivations = new Map<string, string[]>()
  for (const line of lines) {
    switch (line.sysml!.metaclass) {
      case 'Satisfy':
        written.push(`satisfy ${feature(line.to)} by ${feature(line.from)};`)
        break
      case 'Verify':
        if (verified.length === 0) written.push('verification')
        verified.push(`verify ${feature(line.to)};`)
        break
      case 'Require':
      case 'Assume':
        // How many after what it names (#103): `require c2 [0..*];`.
        written.push(`${line.sysml!.metaclass === 'Assume' ? 'assume' : 'require'} ${feature(line.to)}${line.sysml!.multiplicity !== undefined ? ` [${line.sysml!.multiplicity}]` : ''};`)
        break
      case 'Refinement':
        written.push(`${REFINEMENT} dependency ${line.label === undefined ? '' : `${sysmlName(line.label)} `}from ${name(line.from)} to ${name(line.to)};`)
        break
      case 'Derivation': {
        const derived = derivations.get(line.to)
        if (derived !== undefined) derived.push(line.from)
        else {
          derivations.set(line.to, [line.from])
          written.push(`derivation:${line.to}`)
        }
        break
      }
    }
  }
  return written.map((text) => {
    // The verifies of a box in one verification, its objective (SysML 7/10 brings verification cases).
    if (text === 'verification') return ['verification {', '    objective {', ...verified.map((one) => `        ${one}`), '    }', '}'].join('\n')
    if (!text.startsWith('derivation:')) return text
    const original = text.slice('derivation:'.length)
    const ends = [`    end ${ORIGINAL} ::> ${feature(original)};`, ...derivations.get(original)!.map((from) => `    end ${DERIVED} ::> ${feature(from)};`)]
    return [`${DERIVATION} connection {`, ...ends, '}'].join('\n')
  })
}

/** The lines of requirements whose statements stand in an owner (undefined: the top), as members of a fresh text. */
export function requirementStatements(tree: SysmlTree, owner: SysmlTreeNode | undefined, lines: Relationship[]): SysmlMemberDescription[] {
  const here = lines.filter((line) => isRequirementStatementLine(tree, line) && tree.nodes.has(line.from) && tree.nodes.has(line.to) && ownerOf(tree, line) === owner)
  return statements(tree, owner, here).map((text) => ({ kind: 'text', text }))
}

/** Whether a dependency is a refinement: written and read as one of requirements, not as a plain dependency. */
export function isRequirementStatement(element: SysmlTextElement): boolean {
  return requirementLines(element, 'owner', () => 'box') !== undefined
}

/** What the edit of an imported text needs of the export. */
export interface RequirementEdit {
  document: SysmlTextDocument
  editor: SysmlTextEditor
  tree: SysmlTree
  lines: Relationship[]
  /** Whether an element of the text is one the import read as a box. */
  isBoxText: (element: SysmlTextElement) => boolean
  /** The id a box of the text has in the diagram now: undefined for a name that is no box, null for a box gone. */
  boxNow: (element: SysmlTextElement | undefined) => string | null | undefined
  /** Where a box of the diagram is in the edited text. */
  handle: (node: SysmlTreeNode) => SysmlEditTarget | undefined
  /** Where a member goes at the top of the text: before the layout's package. */
  atTop: () => SysmlPlace
  guarded: (what: string, edit: () => void) => void
}

/**
 * The statements of requirements in an imported text, edited: one whose lines are all still there
 * stays as written; the others go, and the lines new are written as statements in their owner.
 */
export function editRequirementStatements(edit: RequirementEdit): void {
  const { document, editor, tree, lines } = edit
  const wanted = lines.filter((line) => isRequirementStatementLine(tree, line) && tree.nodes.has(line.from) && tree.nodes.has(line.to))
  const left = new Set(wanted)
  const box = (reference: SysmlTextReference) => edit.boxNow(document.resolveTo(reference, (one) => edit.boxNow(one) !== undefined))
  for (const element of document.all()) {
    // Those the import read as lines: at the top of the file or in a box, not inside kept text.
    if (element.owner !== undefined && !edit.isBoxText(element.owner)) continue
    const owner = element.owner === undefined ? undefined : edit.boxNow(element.owner)
    const read = requirementLines(element, owner ?? undefined, box)
    if (read === undefined) continue
    const found = read.map((line) => (line === null ? undefined : [...left].find((one) => one.from === line.from && one.to === line.to && one.sysml?.metaclass === line.metaclass && one.label === line.label && one.sysml?.multiplicity === line.multiplicity)))
    if (found.every((line) => line !== undefined)) {
      for (const line of found) left.delete(line!)
      continue
    }
    edit.guarded('A line of requirements', () => editor.removeMember(element))
  }
  const byOwner = new Map<SysmlTreeNode | undefined, Relationship[]>()
  for (const line of wanted) {
    if (!left.has(line)) continue
    const owner = ownerOf(tree, line)
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), line])
  }
  for (const [owner, here] of byOwner) {
    const target = owner === undefined ? undefined : edit.handle(owner)
    for (const text of statements(tree, owner, here)) edit.guarded('A line of requirements', () => editor.addMember(target, text, target === undefined ? edit.atTop() : {}))
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * A requirement's subject and constraints and a constraint's expression, edited in place in an
 * imported text: the rows of a part that changed taken out and written anew where they stood.
 */
export function editRequirementParts(editor: SysmlTextEditor, text: SysmlTextElement, now: SysmlElement, was: SysmlElement): void {
  if (now.expression !== was.expression) editor.setResult(text, now.expression)
  const parts = ownParts(now, [...FIRST, ...ROWS]).filter((part) => !same(now[part], was[part]))
  if (parts.length === 0) return
  const members = text.members
  const replaced = new Set(parts.flatMap((part) => requirementRowTexts(text, part)))
  const rows = members.filter((member) => isRequirementRow(member, text) || (member.metaclass === 'AttributeUsage' && !member.members.length))
  for (const part of parts) {
    const old = requirementRowTexts(text, part)
    const written = partTexts(now, part)
    // Where they stood: before what came after the last of them; a part new after the other rows, a subject after the doc.
    const after = old.at(-1) ?? (part === 'subject' ? undefined : rows.filter((row) => !replaced.has(row)).at(-1))
    const from = after === undefined ? members.findIndex((member) => member.metaclass !== 'Documentation') : members.indexOf(after) + 1
    const next = from < 0 ? undefined : members.slice(from).find((member) => !replaced.has(member))
    for (const row of old) editor.removeMember(row)
    for (const line of written) editor.addMember(text, line, next === undefined ? {} : { before: next })
  }
}
