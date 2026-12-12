import { SYSML_DIRECTIONS, SYSML_KEYWORD, tidySysmlFeature } from './model'
import type { SysmlElement, SysmlFeature } from './model'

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
 * What a usage's card says as its title: `engine : Engine[2]`, its name as the box has it; a
 * definition's and a package's, its name.
 */
export function sysmlTitle(name: string, sysml: SysmlElement | undefined): string {
  if (!sysml) return name
  // A send or an accept named by its keyword alone says what it sends or accepts (SysML 6/10): `Stop() to driver`.
  if ((sysml.metaclass === 'SendActionUsage' || sysml.metaclass === 'AcceptActionUsage') && name === SYSML_KEYWORD[sysml.metaclass] && sysml.payload !== undefined) {
    return [sysml.payload, sysml.via === undefined ? undefined : `via ${sysml.via}`, sysml.receiver === undefined ? undefined : `to ${sysml.receiver}`].filter(Boolean).join(' ')
  }
  const { type, multiplicity, isConjugated } = sysml
  return printSysmlFeature({ name, ...(type !== undefined && { type }), ...(multiplicity !== undefined && { multiplicity }), ...(isConjugated && { isConjugated }) }, { quoted: false })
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
