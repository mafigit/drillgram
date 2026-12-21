// Texts of OCL for the differential of the core's OCL (#119, slice 3d; ocl.spec.ts, and the session's
// family of constraints): what the reference's own tests parse and check, as `pnpm corpus:record`
// wrote it down, and texts made at random from the grammar with the names a workspace has.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Workspace } from '@drillgram/model'
import { CORPUS } from './corpus'

export interface RecordedOcl {
  file: string
  documents: string[]
  expressions: string[]
  workspaces: Workspace[]
}

/** What the model's own tests parsed and checked (corpus/record.setup.ts), by test file. */
export function recordedOcl(): RecordedOcl[] {
  const folder = join(CORPUS, 'ocl')
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .sort()
    .map((file) => ({ file, ...(JSON.parse(readFileSync(join(folder, file), 'utf8')) as Omit<RecordedOcl, 'file'>) }))
}

/** mulberry32: a seeded source of random numbers in [0, 1). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The names a workspace gives an expression to speak of. */
export interface Vocabulary {
  classes: string[]
  properties: string[]
  operations: { on: string; name: string; parameters: string[] }[]
  literals: string[]
  objects: string[]
}

const METACLASSES = ['Class', 'Component', 'Interface', 'Element', 'Constraint', 'Classifier', 'Port', 'Association']
const ELEMENT_PROPERTIES = ['name', 'visibility', 'isAbstract', 'ownedAttribute', 'attribute', 'ownedOperation', 'ownedLiteral', 'general', 'provided', 'required', 'clientDependency', 'ownedRule', 'ownedElement', 'owner', 'stereotype', 'type', 'multiplicity', 'slot', 'kind', 'specification', 'memberEnd', 'endType', 'source', 'target', 'lower', 'upper', 'ownedParameter', 'value']

export function vocabulary(ws: Workspace): Vocabulary {
  const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1)
  const identifier = (name: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
  const classes = ws.model.objects.filter((o) => ['Class', 'Interface', 'Enumeration', 'Component', 'DataType', 'Stereotype'].includes(o.uml?.metaclass ?? '')).map((o) => o.name)
  const properties = [
    ...ws.model.objects.flatMap((o) => [...(o.uml?.attributes ?? []).map((a) => a.name), ...(o.uml?.slots ?? []).map((s) => s.feature)]),
    ...ws.model.connections.flatMap((c) => [c.uml?.source?.role ?? '', c.uml?.target?.role ?? '']),
    ...classes.map(lowerFirst),
  ]
  return {
    classes: [...new Set(classes)].filter(identifier),
    properties: [...new Set(properties)].filter(identifier),
    operations: ws.model.objects.flatMap((o) => (identifier(o.name) ? (o.uml?.operations ?? []).filter((one) => identifier(one.name)).map((one) => ({ on: o.name, name: one.name, parameters: (one.parameters ?? []).map((p) => p.name).filter(identifier) })) : [])),
    literals: ws.model.objects.flatMap((o) => (identifier(o.name) ? (o.uml?.literals ?? []).filter(identifier).map((literal) => `${o.name}::${literal}`) : [])),
    objects: ws.model.objects.filter((o) => o.uml?.metaclass === 'InstanceSpecification').map((o) => o.name),
  }
}

type Kind = 'bool' | 'number' | 'string' | 'collection' | 'object' | 'any'

/** Texts made from the grammar: `words` one expression's tokens, `document` a constraint's. */
export function maker(random: () => number, said: Vocabulary, elements = false) {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
  const chance = (p: number) => random() < p
  const names = said.classes.length > 0 ? said.classes : ['Thing']
  const properties = elements ? ELEMENT_PROPERTIES : said.properties.length > 0 ? said.properties : ['size']
  let bound: string[] = []

  const joined = (lists: string[][]) => lists.flatMap((one, at) => (at === 0 ? one : [',', ...one]))
  const type = (): string[] =>
    chance(0.5) ? [pick(['Integer', 'Real', 'String', 'Boolean', 'OclAny', ...names])] : chance(0.6) ? [pick(['Set', 'Bag', 'Sequence', 'OrderedSet', 'Collection']), '(', pick(['Integer', ...names]), ')'] : chance(0.5) ? ['Tuple', '(', 'a', ':', 'Integer', ')'] : ['Shop', '::', pick(names)]
  const inBrackets = (words: string[]) => (words.length === 1 ? words : ['(', ...words, ')'])

  function within(variables: string[], make: () => string[]): string[] {
    const outer = bound
    bound = [...bound, ...variables]
    const words = make()
    bound = outer
    return words
  }

  function iterator(depth: number, names: readonly string[], body: Kind): string[] {
    const name = pick(names)
    const variables = chance(0.25) ? [] : chance(0.85) ? [pick(['x', 'y', 'each'])] : ['a', 'b']
    const declared = joined(variables.map((one) => [one, ...(chance(0.2) ? [':', ...type()] : [])]))
    return ['->', name, '(', ...(variables.length > 0 ? [...declared, '|'] : []), ...within(variables, () => make(depth - 1, body)), ')']
  }

  const source = (depth: number) => inBrackets(make(depth - 1, 'collection'))

  function make(depth: number, wanted: Kind): string[] {
    // A share of expressions of the wrong type: their words are the reference's too.
    const kind: Kind = wanted === 'any' || chance(0.06) ? pick(['bool', 'number', 'string', 'collection', 'object']) : wanted
    if (chance(0.03)) return [pick(['null', 'invalid', 'nowhere', 'Integer', 'self'])]
    if (depth > 0 && chance(0.07)) return ['if', ...make(depth - 1, 'bool'), 'then', ...make(depth - 1, kind), 'else', ...make(depth - 1, kind), 'endif']
    if (depth > 0 && chance(0.06)) {
      const name = pick(['v', 'w'])
      return ['let', name, ...(chance(0.4) ? [':', ...type()] : []), '=', ...make(depth - 1, 'any'), 'in', ...within([name], () => make(depth - 1, kind))]
    }
    if (depth > 0 && chance(0.05)) return ['Tuple', '{', 'p', '=', ...make(depth - 1, kind), ',', 'q', ':', ...type(), '=', ...make(depth - 1, 'any'), '}', '.', pick(['p', 'p', 'q', 'r'])]
    switch (kind) {
      case 'bool':
        if (depth <= 0) return [pick(['true', 'false', ...bound])]
        return pick([
          () => [...inBrackets(make(depth - 1, 'bool')), pick(['and', 'or', 'xor', 'implies']), ...inBrackets(make(depth - 1, 'bool'))],
          () => ['not', ...inBrackets(make(depth - 1, 'bool'))],
          () => [...inBrackets(make(depth - 1, 'number')), pick(['<', '>', '<=', '>=', '=', '<>']), ...inBrackets(make(depth - 1, 'number'))],
          () => [...inBrackets(make(depth - 1, 'string')), pick(['<', '>', '=', '<>']), ...inBrackets(make(depth - 1, 'string'))],
          () => [...make(depth - 1, 'object'), pick(['=', '<>']), ...pick([() => ['null'], () => make(depth - 1, 'object')])()],
          () => [...source(depth), '->', pick(['isEmpty', 'notEmpty']), '(', ')'],
          () => [...source(depth), '->', pick(['includes', 'excludes']), '(', ...make(depth - 1, 'any'), ')'],
          () => [...source(depth), '->', pick(['includesAll', 'excludesAll']), '(', ...make(depth - 1, 'collection'), ')'],
          () => [...source(depth), ...iterator(depth, ['forAll', 'exists', 'one', 'isUnique', 'any'], 'bool')],
          () => [...inBrackets(make(depth - 1, 'any')), '.', pick(['oclIsKindOf', 'oclIsTypeOf']), '(', pick(['Integer', 'Real', 'String', 'Set', 'OclAny', ...names]), ')'],
          () => [...inBrackets(make(depth - 1, 'any')), '.', pick(['oclIsUndefined', 'oclIsInvalid']), '(', ')'],
          () => [...inBrackets(make(depth - 1, 'string')), '.', pick(['equalsIgnoreCase', 'toBoolean']), '(', ...make(depth - 1, 'string'), ')'],
        ])()
      case 'number':
        if (depth <= 0) return [pick(['0', '1', '2', '3', '7', '42', '1.5', '2.0', '1e3', '0.1', ...bound])]
        return pick([
          () => [...inBrackets(make(depth - 1, 'number')), pick(['+', '-', '*', '/', 'div', 'mod']), ...inBrackets(make(depth - 1, 'number'))],
          () => ['-', ...inBrackets(make(depth - 1, 'number'))],
          () => [...inBrackets(make(depth - 1, 'number')), '.', pick(['abs', 'floor', 'round']), '(', ')'],
          () => [...inBrackets(make(depth - 1, 'number')), '.', pick(['max', 'min', 'div', 'mod']), '(', ...make(depth - 1, 'number'), ')'],
          () => [...source(depth), '->', pick(['size', 'sum', 'max', 'min', 'first', 'last']), '(', ')'],
          () => [...source(depth), '->', pick(['count', 'indexOf', 'at']), '(', ...make(depth - 1, 'any'), ')'],
          () => [...inBrackets(make(depth - 1, 'string')), '.', pick(['size', 'toInteger', 'toReal']), '(', ')'],
          () => [...inBrackets(make(depth - 1, 'string')), '.', 'indexOf', '(', ...make(depth - 1, 'string'), ')'],
          () => [...source(depth), '->', 'iterate', '(', 'x', ';', 'acc', ':', 'Integer', '=', ...make(depth - 1, 'number'), '|', ...within(['x', 'acc'], () => make(depth - 1, 'number')), ')'],
          () => ['self', '.', pick(properties)],
        ])()
      case 'string':
        if (depth <= 0) return [pick(["'Ann'", "'a'", "''", "'12'", "' 4.5 '", "'it''s'", "'ß😀İ'", "'a\\nb'", ...bound])]
        return pick([
          () => [...inBrackets(make(depth - 1, 'string')), '+', ...inBrackets(make(depth - 1, 'string'))],
          () => [...inBrackets(make(depth - 1, 'string')), '.', 'concat', '(', ...make(depth - 1, 'string'), ')'],
          () => [...inBrackets(make(depth - 1, 'string')), '.', 'substring', '(', ...make(depth - 1, 'number'), ',', ...make(depth - 1, 'number'), ')'],
          () => [...inBrackets(make(depth - 1, 'string')), '.', pick(['toUpper', 'toLower', 'toUpperCase', 'toString']), '(', ')'],
          () => [...inBrackets(make(depth - 1, 'string')), '.', 'at', '(', ...make(depth - 1, 'number'), ')'],
          () => [...inBrackets(make(depth - 1, 'any')), '.', 'toString', '(', ')'],
          () => ['self', '.', pick(properties)],
        ])()
      case 'collection':
        if (depth <= 0) return [pick(['Set', 'Bag', 'Sequence', 'OrderedSet']), '{', '1', ',', '2', '..', '4', '}']
        return pick([
          () => [pick(['Set', 'Bag', 'Sequence', 'OrderedSet', 'Collection']), '{', ...joined(Array.from({ length: Math.floor(random() * 4) }, () => (chance(0.2) ? [...make(0, 'number'), '..', ...make(0, 'number')] : make(depth - 1, pick(['number', 'number', 'string', 'any']))))), '}'],
          () => [pick(names), '.', 'allInstances', '(', ')'],
          () => [...source(depth), ...iterator(depth, ['select', 'reject'], 'bool')],
          () => [...source(depth), ...iterator(depth, ['collect', 'collectNested', 'sortedBy'], pick(['number', 'string', 'any']))],
          () => ['self', ...iterator(depth, ['closure'], 'object')],
          () => [...source(depth), '->', pick(['including', 'excluding', 'append', 'prepend']), '(', ...make(depth - 1, 'any'), ')'],
          () => [...source(depth), '->', pick(['union', 'intersection', 'symmetricDifference']), '(', ...make(depth - 1, 'collection'), ')'],
          () => [...source(depth), '->', pick(['asSet', 'asBag', 'asSequence', 'asOrderedSet', 'reverse', 'flatten']), '(', ')'],
          () => [...source(depth), '-', ...source(depth)],
          () => [...source(depth), '.', pick(properties)],
          () => ['self', '.', pick(properties)],
          () => [...inBrackets(make(depth - 1, 'string')), '.', 'characters', '(', ')'],
        ])()
      default:
        if (depth <= 0) return [pick(['self', ...bound])]
        return pick([
          () => ['self'],
          () => ['self', '.', pick(properties)],
          () => [pick(properties)],
          () => [...inBrackets(make(depth - 1, 'object')), '.', pick(properties)],
          () => [...inBrackets(make(depth - 1, 'object')), '.', 'oclAsType', '(', pick(names), ')'],
          () => [...inBrackets(make(depth - 1, 'collection')), ...iterator(depth, ['any'], 'bool')],
          () => (said.literals.length > 0 ? pick(said.literals).split(/(::)/) : ['self']),
          () => (said.operations.length > 0 ? [pick(said.operations).name, '(', ...(chance(0.6) ? make(depth - 1, 'number') : []), ')'] : ['self']),
          () => [pick(properties), '@', 'pre'],
        ])()
    }
  }

  const clause = (depth: number, kinds: readonly string[]): string[] => {
    const kind = pick(kinds)
    if (kind === 'def') {
      const name = pick(['spare', 'fee', 'twice', ...properties])
      return ['def', ':', name, ...(chance(0.5) ? ['(', ...(chance(0.7) ? ['n', ':', 'Integer'] : []), ')'] : []), ...(chance(0.7) ? [':', ...type()] : []), '=', ...within(['n'], () => make(depth, 'any'))]
    }
    return [kind, ...(chance(0.3) ? [pick(['rule', 'adult', 'always'])] : []), ':', ...make(depth, kind === 'body' || kind === 'derive' || kind === 'init' ? 'any' : 'bool')]
  }

  return {
    words: (depth: number, wanted: Kind = 'any') => make(depth, wanted),
    document(depth: number): string[] {
      const many = 1 + Math.floor(random() * 2)
      if (chance(0.15)) return Array.from({ length: many }, () => clause(depth, ['inv', 'inv', 'def'])).flat()
      return Array.from({ length: chance(0.2) ? 2 : 1 }, () => {
        const context = pick([...names, ...names, ...(elements ? METACLASSES : [])])
        const operation = said.operations.length > 0 && chance(0.4) ? pick(said.operations) : undefined
        if (operation) {
          const declared = operation.parameters.length > 0 && chance(0.6) ? joined(operation.parameters.map((one) => [one, ':', 'Integer'])) : []
          const settable = [...properties, ...properties]
          const post = () => ['post', ':', pick(settable), '=', ...make(depth - 1, 'number'), ...(chance(0.4) ? ['and', 'self', '.', pick(settable), '=', pick(settable), '@', 'pre'] : [])]
          return ['context', operation.on, '::', operation.name, '(', ...declared, ')', ...(chance(0.3) ? [':', 'Integer'] : []), ...within(operation.parameters, () => Array.from({ length: many }, () => (chance(0.5) ? post() : clause(depth, ['pre', 'post', 'body']))).flat())]
        }
        if (chance(0.25)) return ['context', context, '::', pick(properties), ':', 'Integer', ...clause(depth, ['init', 'derive'])]
        return ['context', ...(chance(0.1) ? ['me', ':'] : []), context, ...Array.from({ length: many }, () => clause(depth, ['inv', 'inv', 'inv', 'def'])).flat()]
      }).flat()
    },
  }
}

const STRAY = ['and', '(', ')', '->', '.', ',', '|', '..', "'", '=', 'inv', 'let', 'in', '::', '@', 'pre', '#', '"', '{', '}', ':', ';', '1', 'x', 'endif', 'Set', '/*', '--', '\n', 'context', 'Tuple', '😀', "_'and'", '\\', '$', '1.', '&&']

/** The words as text, their spaces and comments as anybody might write them. */
export function written(random: () => number, words: readonly string[]): string {
  let text = ''
  for (const word of words) {
    const apart = /[A-Za-z0-9_]$/.test(text) && /^[A-Za-z0-9_]/.test(word)
    const gap = random()
    // A minus before a minus is a comment.
    text += `${apart || gap < 0.55 || (text.endsWith('-') && /^[-]/.test(word)) ? ' ' : ''}${gap < 0.015 ? '-- said\r\n' : gap < 0.03 ? '/* so */' : gap < 0.045 ? '\n  ' : gap < 0.05 ? '\t' : ''}${word}`
  }
  return text
}

/** The words with one thing wrong: a cut, two swapped, one put in, one left out; or the text cut at a letter. */
export function broken(random: () => number, words: readonly string[]): string {
  const at = Math.floor(random() * Math.max(1, words.length))
  const how = Math.floor(random() * 5)
  const list = [...words]
  if (how === 0) return written(random, list.slice(0, at))
  if (how === 1) {
    const other = Math.floor(random() * Math.max(1, words.length))
    ;[list[at], list[other]] = [list[other]!, list[at]!]
    return written(random, list)
  }
  if (how === 2) list.splice(at, 0, STRAY[Math.floor(random() * STRAY.length)]!)
  if (how === 3) list.splice(at, 1)
  const text = written(random, list)
  if (how < 4) return text
  const chars = [...text]
  return chars.slice(0, Math.floor(random() * chars.length)).join('')
}
