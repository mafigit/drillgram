import { SYSML_DIRECTIONS, SYSML_KEYWORD, tidySysmlFeature } from './model'
import { isRequirementMetaclass, requirementCompartments, stakeholderCompartments } from './requirements'
import { caseCompartments, framedSubject, isSysmlCase } from './cases'
import type { SysmlDirection, SysmlElement, SysmlFeature } from './model'

// A feature of a compartment as SysML v2 writes it, the form's row and the card's line alike:
// `in <m> mass : Real[1]`, a port's conjugated type `fuel : ~FuelPort`. Written from the grammar of
// a feature's declaration (direction, short name, name, typing, multiplicity); what else a feature
// can say there (a value, a redefinition) is for later slices.

/** A name as SysML writes it: plain when it is a basic name, else in single quotes. */
export function sysmlName(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

/** A short name as SysML writes it, in angle brackets: `<m>`, `<'1.2'>`. */
export function sysmlShortName(shortName: string): string {
  return `<${sysmlName(shortName)}>`
}

/**
 * A feature, or a usage's title, as SysML writes it: `in <m> mass : Real[1]`. Each piece only when
 * it is said; a name alone is the name.
 */
export function printSysmlFeature(feature: SysmlFeature, { quoted = true }: { quoted?: boolean } = {}): string {
  const pieces = [
    feature.direction,
    feature.shortName !== undefined ? sysmlShortName(feature.shortName) : undefined,
    quoted ? sysmlName(feature.name) : feature.name,
  ].filter((piece) => piece !== undefined)
  const type = feature.type !== undefined ? ` : ${feature.isConjugated ? '~' : ''}${feature.type}` : ''
  const multiplicity = feature.multiplicity !== undefined ? `[${feature.multiplicity}]` : ''
  return `${pieces.join(' ')}${type}${multiplicity}`
}

/**
 * What a usage's card says as its title: `engine : Engine[2]`, its name as the box has it, after
 * a `^` where it is inherited; a definition's and a package's, its name.
 */
export function sysmlTitle(name: string, sysml: SysmlElement | undefined): string {
  if (!sysml) return name
  // What a usage has from its definition (J152) is marked as SysML's notation marks an inherited feature: `^controller : Controller`.
  if (sysml.inherited !== undefined) return `^${sysmlTitle(name, { ...sysml, inherited: undefined })}`
  // A send or an accept named by its keyword alone says what it sends or accepts (SysML 6/10): `Stop() to driver`.
  if ((sysml.metaclass === 'SendActionUsage' || sysml.metaclass === 'AcceptActionUsage') && name === SYSML_KEYWORD[sysml.metaclass] && sysml.payload !== undefined) {
    return [sysml.payload, sysml.via === undefined ? undefined : `via ${sysml.via}`, sysml.receiver === undefined ? undefined : `to ${sysml.receiver}`].filter(Boolean).join(' ')
  }
  // A perform named by its keyword alone says what it performs: `perform steer;` is titled `steer`.
  if (sysml.metaclass === 'PerformActionUsage' && name === SYSML_KEYWORD.PerformActionUsage && sysml.performs !== undefined && sysml.type === undefined) return sysml.performs
  const { type, multiplicity, isConjugated } = sysml
  // A requirement's and a constraint's id before its name (SysML 5/10): `<R1> massLimit`.
  const id = isRequirementMetaclass(sysml.metaclass) && sysml.shortName !== undefined ? `<${sysml.shortName}> ` : ''
  return id + printSysmlFeature({ name, ...(type !== undefined && { type }), ...(multiplicity !== undefined && { multiplicity }), ...(isConjugated && { isConjugated }) }, { quoted: false })
}

/**
 * The named compartments a card shows, in order, a row each as SysML writes it: "attributes" and
 * "ports" (SysML 1/10); a requirement's "doc", "subject", "require constraints" and "assume
 * constraints", a constraint's "expression" (SysML 5/10). The canvas, its measure and the SVG
 * draw these.
 */
export function sysmlCompartmentsOf(sysml: SysmlElement): { name: string; rows: string[]; pins?: SysmlDirection[] }[] {
  const features = (['attributes', 'ports'] as const).flatMap((name) => (sysml[name]?.length ? [{ name, rows: sysml[name]!.map((feature) => printSysmlFeature(feature, { quoted: false })) }] : []))
  const requirement = requirementCompartments(sysml)
  // A case's subject and objective (SysML 7/10).
  const cases = caseCompartments(sysml)
  // A case's stakeholders, concerns and frames, after its objective, as a requirement's.
  const rows = isSysmlCase(sysml.metaclass) ? stakeholderCompartments(sysml) : { stakeholders: [], concerns: [] }
  return [...requirement.before, ...cases.before, ...features, ...behaviourCompartments(sysml), ...requirement.after, ...cases.after, ...rows.stakeholders, ...rows.concerns]
}

/**
 * What the frame around a case says (SysML 7/10): its subject as SysML writes it, `vehicle :
 * Vehicle`; none for a box that is no case or a case of no subject. The canvas, its measure and the
 * SVG draw the case inside it.
 */
export function sysmlSubjectFrame(sysml: SysmlElement): string | undefined {
  const subject = framedSubject(sysml)
  return subject === undefined ? undefined : printSysmlFeature(subject, { quoted: false })
}

/**
 * Behaviour's compartments (SysML 6/10): an action's "parameters", each also a pin on the card's
 * border (`pins`: `in` on the left, `out` on the right, `inout` both); a state's "actions", `entry
 * action ignite`.
 */
function behaviourCompartments(sysml: SysmlElement): { name: string; rows: string[]; pins?: SysmlDirection[] }[] {
  const parameters = sysml.parameters ?? []
  const actions = (['entry', 'do', 'exit'] as const).flatMap((which) => (sysml[which] === undefined ? [] : [`${which} ${sysml[which]}`]))
  return [
    ...(parameters.length > 0 ? [{ name: 'parameters', rows: parameters.map((feature) => printSysmlFeature(feature, { quoted: false })), pins: parameters.map((feature) => feature.direction ?? 'in') }] : []),
    ...(actions.length > 0 ? [{ name: 'actions', rows: actions }] : []),
  ]
}

const NAME = String.raw`(?:'(?:[^'\\]|\\.)*'|[^\s:<>\[\]~']+)`
const FEATURE = new RegExp(
  String.raw`^(?:(${SYSML_DIRECTIONS.join('|')})\s+)?(?:<\s*(${NAME})\s*>\s*)?(${NAME})\s*(?:\[\s*([^\]]*?)\s*\]\s*)?(?::\s*(~?)\s*([^\[\]]+?)\s*)?(?:\[\s*([^\]]*?)\s*\]\s*)?;?$`,
)

const unquoted = (name: string | undefined) => (name !== undefined && /^'.*'$/.test(name) ? name.slice(1, -1).replace(/\\(.)/g, '$1') : name)

/**
 * A row of a compartment read: its direction, short name, name, type (a `~` before it conjugates
 * it) and multiplicity, before or after the type (`wheels[4] : Wheel`, `wheels : Wheel[4]`).
 * `undefined` for what is no feature: an empty row, a row with no name.
 */
export function parseSysmlFeature(line: string): SysmlFeature | undefined {
  const match = FEATURE.exec(line.trim())
  if (!match) return undefined
  const [, direction, shortName, name, before, conjugated, type, after] = match
  return tidySysmlFeature({
    name: unquoted(name),
    shortName: unquoted(shortName),
    type,
    multiplicity: after ?? before,
    direction,
    isConjugated: conjugated === '~' || undefined,
  })
}
