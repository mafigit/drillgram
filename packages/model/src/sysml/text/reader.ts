import { isSysmlToken, isTrivia, printSysml } from './cst'
import { isSysmlLayoutPackage } from './layout'
import { SYSML_WRITTEN_KEYWORDS, sysmlHeader, sysmlStatement } from './writer'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReferenceRole } from './document'
import type { SysmlElementDescription, SysmlMemberDescription, SysmlRelationshipDescription, SysmlWrittenMetaclass } from './writer'

// A SysML v2 text read back into the description the writer writes from (SysML 3/10). An
// element is described when the writer would write its header the same, character for
// character; anything else is kept as its text (`kind: 'text'`), so nothing is lost and nothing
// is guessed. Notes between members are not part of a description. The layout's package is not
// either: `readSysmlLayout` reads it.

/** The members at the top of a text, described. */
export function readSysmlMembers(document: SysmlTextDocument): SysmlMemberDescription[] {
  return document.elements.filter((element) => !isSysmlLayoutPackage(element)).map((element) => describe(element, document.text))
}

function describe(element: SysmlTextElement, source: string): SysmlMemberDescription {
  const described = element.metaclass in SYSML_WRITTEN_KEYWORDS ? describeElement(element, source) : undefined
  return described ?? describeRelationship(element) ?? asText(element, source)
}

const referencesOf = (element: SysmlTextElement, role: SysmlTextReferenceRole) => element.references.filter((reference) => reference.role === role)

function describeElement(element: SysmlTextElement, source: string): SysmlElementDescription | undefined {
  const description: SysmlElementDescription = { kind: 'element', metaclass: element.metaclass as SysmlWrittenMetaclass }
  if (element.shortName !== undefined) description.shortName = element.shortName
  if (element.name !== undefined) description.name = element.name
  if (element.modifiers.isAbstract) description.isAbstract = true
  if (element.modifiers.direction !== undefined) description.direction = element.modifiers.direction
  const typing = referencesOf(element, 'typing')[0]
  if (typing !== undefined) {
    description.type = typing.text
    if (typing.conjugated) description.isConjugated = true
  }
  if (element.multiplicity !== undefined) description.multiplicity = element.multiplicity.text
  const specializes = [...referencesOf(element, 'specialization'), ...referencesOf(element, 'subsetting')].map((reference) => reference.text)
  if (specializes.length > 0) description.specializes = specializes
  const redefines = referencesOf(element, 'redefinition').map((reference) => reference.text)
  if (redefines.length > 0) description.redefines = redefines
  if (element.value !== undefined) description.value = element.value.text

  const body = element.body
  if (body === undefined) return undefined
  const header = element.node.children.slice(0, element.node.children.indexOf(body)).map(printSysml).join('').trim()
  if (header !== sysmlHeader(description)) return undefined
  const inside = body.children.filter((child) => !(isSysmlToken(child) && isTrivia(child)))
  if (inside.length === 1) return printSysml(inside[0]!) === ';' ? description : undefined
  // A body of members only, at least one: an empty `{ }` is not what the writer writes.
  const content = inside.slice(1, -1)
  if (content.length === 0 || content.some((child) => isSysmlToken(child) || child.element !== true)) return undefined
  let members = element.members
  const first = members[0]
  if (first?.metaclass === 'Documentation' && first.name === undefined && first.annotation?.locale === undefined && /^doc\s+\/\*/.test(first.text)) {
    description.doc = first.annotation!.body
    members = members.slice(1)
  }
  if (members.length > 0) description.members = members.map((member) => describe(member, source))
  return description
}

const RELATIONSHIPS: Record<string, [SysmlRelationshipDescription['relationship'], SysmlTextReferenceRole, SysmlTextReferenceRole]> = {
  ConnectionUsage: ['connect', 'end', 'end'],
  BindingConnectorAsUsage: ['bind', 'end', 'end'],
  AllocationUsage: ['allocate', 'end', 'end'],
  FlowUsage: ['flow', 'end', 'end'],
  SuccessionAsUsage: ['succession', 'end', 'end'],
  SatisfyRequirementUsage: ['satisfy', 'satisfactionSubject', 'referenceSubsetting'],
  Dependency: ['dependency', 'client', 'supplier'],
}

function describeRelationship(element: SysmlTextElement): SysmlRelationshipDescription | undefined {
  const shape = RELATIONSHIPS[element.metaclass]
  if (shape === undefined) return undefined
  const [relationship, sourceRole, targetRole] = shape
  const sources = referencesOf(element, sourceRole)
  const targets = referencesOf(element, targetRole)
  const [source, target] = sourceRole === targetRole ? [sources[0], sources[1]] : [sources[0], targets[0]]
  if (source === undefined || target === undefined) return undefined
  const description: SysmlRelationshipDescription = { kind: 'relationship', relationship, source: source.text, target: target.text }
  return sysmlStatement(description) === element.text ? description : undefined
}

/** An element as its text, the indentation of its line taken off the lines after its first. */
function asText(element: SysmlTextElement, source: string): SysmlMemberDescription {
  const lineStart = Math.max(source.lastIndexOf('\n', element.span.start - 1), source.lastIndexOf('\r', element.span.start - 1)) + 1
  const indent = /^[ \t]*/.exec(source.slice(lineStart, element.span.start))![0]
  const lines = element.text.split(/\r\n|\r|\n/)
  const text = lines.map((line, index) => (index > 0 && line.startsWith(indent) ? line.slice(indent.length) : line)).join('\n')
  return { kind: 'text', text }
}
