import { DiagramFormatError } from '../diagram/model'
import type { Diagram, Relationship } from '../diagram/model'
import { isOperationText, modifiersLeftOut, parseAttribute, parseOperation } from './members'
import { CLASSIFIER_KEYWORD, isClassifier, tidyUmlConnection, tidyUmlElement } from './model'
import type { UmlAttribute, UmlConnection, UmlElement, UmlEnd, UmlMetaclass, UmlOperation } from './model'
import { parseSlot } from './instance'
import type { UmlSlot } from './instance'
import { constraintName } from './constraint'
import type { PumlLine, PumlText, Tally } from './plantumlReadLines'
import { Board, cannotRead, endOf, fillOf, labelOf, readName, readTail } from './plantumlReadParts'
import type { ReadElement } from './plantumlReadParts'
import { CLASS_END, ENTITY_MARKS, LINE_KEYWORD, labelWithKeyword, linkReader } from './plantumlReadLinks'
import type { ReadLink } from './plantumlReadLinks'
import { readNote } from './plantumlReadNotes'
import { tableOf } from '../own'

// A PlantUML class diagram (plantuml.com/class-diagram), with its objects (plantuml.com/object-
// diagram) and packages, read for the import, true to its input:
//
// - A classifier by its keyword: `class`, `abstract class`, `interface`, `enum`; `annotation`,
//   `entity`, `exception`, `struct`, `record`, `dataclass` as classes with that stereotype, a
//   `protocol` an interface with its stereotype, `metaclass` and `stereotype` as UML's. Its members
//   in its body or after `Name :`, UML's way (`+name : String [0..1]`) and Java's (`String name`,
//   `int age()`), `{static}` and `{abstract}` anywhere before the name, an enumeration's literals.
//   `extends` and `implements` are a generalization and a realization.
// - An `object` and a `map` as an instance specification, `name : Class` its classifier, its slots.
// - A `package` or `namespace` as a package around what it holds; the dots of a name (`net.shop.Cart`)
//   are packages too, as PlantUML reads them.
// - A relationship by its ends: a triangle a generalization (dotted: a realization), a diamond
//   an aggregation, an arrow a navigable end, a cross one that is not, the marks of an entity
//   relation (`||`, `}o`) multiplicities; a dotted line with an arrow a dependency, its keyword
//   (`<<import>>`, `<<access>>`, `<<merge>>`, `<<include>>`) what UML calls it. The texts in quotes at
//   its ends are its multiplicities and roles, its colour and dashes are kept. A lollipop (`-()`)
//   is an interface its class provides. Between two objects a line is a link.
// - A note as a sticky note, stuck on what it is beside or tied to (`N1 .. Order`); one that says a
//   constraint in braces (`{inv: …}`) as an OCL constraint, on a relationship when it is on a link.
//
// Left out and said: hidden links, compartment titles, the spots of stereotypes, the outline and
// text styles of boxes, bold lines, the ends of a line Drillgram does not draw (`#`, `+`), links
// drawn to a member (drawn to its class), `together` groups, JSON objects.

const DECLARATION = /^(abstract\s+class|abstract|class|interface|enum|annotation|entity|exception|struct|protocol|metaclass|stereotype|record|dataclass|circle|diamond)\s+(.*)$/i

/** What each keyword declares: a metaclass, whether abstract, a stereotype it says, a shape for what is none. */
const KEYWORDS: Record<string, { metaclass?: UmlMetaclass; isAbstract?: true; stereotype?: string; shape?: 'circle' | 'diamond' }> = {
  class: { metaclass: 'Class' },
  'abstract class': { metaclass: 'Class', isAbstract: true },
  abstract: { metaclass: 'Class', isAbstract: true },
  interface: { metaclass: 'Interface' },
  enum: { metaclass: 'Enumeration' },
  annotation: { metaclass: 'Class', stereotype: 'annotation' },
  entity: { metaclass: 'Class', stereotype: 'entity' },
  exception: { metaclass: 'Class', stereotype: 'exception' },
  struct: { metaclass: 'Class', stereotype: 'struct' },
  record: { metaclass: 'Class', stereotype: 'record' },
  dataclass: { metaclass: 'Class', stereotype: 'dataclass' },
  protocol: { metaclass: 'Interface', stereotype: 'protocol' },
  metaclass: { metaclass: 'Metaclass' },
  stereotype: { metaclass: 'Stereotype' },
  circle: { shape: 'circle' },
  diamond: { shape: 'diamond' },
}

/** A keyword in a stereotype that says the metaclass, as the export writes it (`<<dataType>>`) or a tool may. */
const METACLASS_STEREOTYPE: Record<string, UmlMetaclass> = tableOf({ datatype: 'DataType', interface: 'Interface', enumeration: 'Enumeration', enum: 'Enumeration' })

/** How a package's stereotype may say how to draw it: not a stereotype, an outline. */
const PACKAGE_STYLE: Record<string, 'folder' | 'cube' | 'cloud' | 'cylinder' | undefined> = tableOf({
  folder: 'folder',
  rectangle: 'folder',
  frame: 'folder',
  node: 'cube',
  cloud: 'cloud',
  database: 'cylinder',
})

/** A member of a classifier as written, with where it stands. */
interface Member {
  text: string
  line: number
  afterSeparator: boolean
}

type ClassElement = ReadElement & { members?: Member[]; read?: Partial<UmlElement> }

/** The members of a classifier, read UML's way first, then Java's; the modifiers UML data has no place for counted. */
function featuresOf(metaclass: UmlMetaclass, members: readonly Member[], left: Tally): Pick<UmlElement, 'attributes' | 'operations' | 'literals' | 'slots'> {
  const modifiers = (text: string, feature: 'attribute' | 'operation', line: number) => {
    const out = modifiersLeftOut(text, feature).length
    if (out > 0) left.count('modifier of a member', 'modifiers of members', line, out)
  }
  const attributes: UmlAttribute[] = []
  const operations: UmlOperation[] = []
  const literals: string[] = []
  const slots: UmlSlot[] = []
  for (const member of members) {
    let text = member.text
    let forced: 'field' | 'method' | undefined
    text = text.replace(/\{(field|method)\}\s*/i, (_, which: string) => {
      forced = which.toLowerCase() as 'field' | 'method'
      return ''
    })
    if (metaclass !== 'InstanceSpecification') {
      // An entity's `* id` marks an attribute that must have a value; a stereotype before or after a
      // member (`<<FK>>`, `«id»`) has no place in UML's data of a feature. Both are counted.
      const mandatory = /^\*\s*(?=[^\s*])/.exec(text)
      if (mandatory) {
        text = text.slice(mandatory[0].length)
        left.count('mark of a mandatory attribute', 'marks of mandatory attributes', member.line)
      }
      const stereotype = /^(?:<<[^<>]*>>|«[^«»]*»)\s*|\s*(?:<<[^<>]*>>|«[^«»]*»)$/
      for (let found = stereotype.exec(text); found && found[0].trim() !== text.trim(); found = stereotype.exec(text)) {
        text = (text.slice(0, found.index) + text.slice(found.index + found[0].length)).trim()
        left.count('stereotype of a member', 'stereotypes of members', member.line)
      }
    }
    // `+{abstract} name()`: the mark goes before the sign, where UML's text has it.
    text = text.replace(/^([+\-#~])\s*(\{(?:static|abstract|classifier)\})\s*/i, '$2 $1').trim()
    if (metaclass === 'InstanceSpecification') {
      const slot = parseSlot(text)
      if (slot) slots.push(slot)
      continue
    }
    if (metaclass === 'Enumeration' && forced === undefined && !member.afterSeparator && /^[\p{L}_$][\p{L}\p{N}_$]*(\s*\(.*\))?\s*[,;]?$/u.test(text)) {
      literals.push(text.replace(/\s*[,;]$/, ''))
      continue
    }
    if (forced === 'method' || (forced !== 'field' && isOperationText(text))) {
      const operation = parseOperation(text) ?? javaOperation(text) ?? parseOperation(text, { mermaid: true })
      if (operation) modifiers(text, 'operation', member.line)
      operations.push(operation ?? { name: text })
    } else {
      const attribute = parseAttribute(text) ?? parseAttribute(text, { mermaid: true })
      if (attribute) modifiers(text, 'attribute', member.line)
      attributes.push(attribute ?? { name: text })
    }
  }
  return { attributes, operations, literals, slots }
}

/** An operation written as Java writes it, its return type first: `int age(String unit)`. */
function javaOperation(text: string): UmlOperation | undefined {
  const java = /^((?:\{[^}]*\}\s*)*)([+\-#~]?)\s*([\p{L}\p{N}_$.<>[\],?\s]+?)\s+([\p{L}_$][\p{L}\p{N}_$]*)\s*(\(.*\))\s*(\{[^}]*\})?$/u.exec(text)
  if (!java) return undefined
  const [, marks = '', sign = '', returnType = '', name = '', parameters = '', modifiers = ''] = java
  return parseOperation(`${marks}${sign}${name}${parameters} : ${returnType.trim()} ${modifiers}`.trim(), { mermaid: true }) ?? undefined
}

/** A class diagram's lines read into a diagram, with what was left out. */
export function readClassDiagram(source: PumlText): { diagram: Diagram; left: Tally } {
  const board = new Board()
  const { left } = board
  const lines = source.lines
  const readLink = linkReader(CLASS_END)
  /** The open blocks: a package, a `together`, a classifier's or an object's body, a JSON object. */
  const open: { what: 'package' | 'together' | 'body' | 'json'; element?: ClassElement; line: PumlLine; afterSeparator?: boolean; braces?: number }[] = []
  let separator: string | undefined = '.'

  const holder = (): ClassElement | undefined => [...open].reverse().find((block) => block.what === 'package')?.element

  // A package holds the names of what is declared in it: two classes of one name in two packages
  // are two. A code is kept by the package it was declared in; a name is looked for in the package
  // of the line, then in each around it, then at the top, then as the one box anywhere of that name.

  /** A code as a package keeps it: the name itself at the top. */
  const key = (scope: string | undefined, name: string) => (scope === undefined ? name : `${scope}\u0000${name}`)

  /** The box a name of a line stands for, from the package the line stands in. */
  const lookup = (name: string): ClassElement | undefined => {
    for (let scope = holder(); scope; scope = scope.inside !== undefined ? board.byIdOf(scope.inside) : undefined) {
      const found = board.code(key(scope.id, name))
      if (found) return found
    }
    return board.find(name)
  }

  /** A package for each part of a dotted name before its last, nested; the box they hold, by the last part. */
  const packagesOf = (name: string, line: number): { name: string; inside?: string } => {
    const here = holder()?.id
    const parts = separator !== undefined && separator !== '' ? name.split(separator) : [name]
    if (parts.length < 2 || parts.some((part) => part === '')) return { name, ...(here !== undefined && { inside: here }) }
    let inside = here
    let path = ''
    for (const part of parts.slice(0, -1)) {
      path = path === '' ? part : `${path}${separator}${part}`
      const known = board.code(key(inside, part)) ?? board.code(key(here, path))
      inside = (
        known ??
        board.add([key(inside, part), key(here, path)], { kind: 'box', name: part, shape: 'folder', uml: { metaclass: 'Package' }, ...(inside !== undefined && { inside }) }, line, { idFrom: path, shown: [path] })
      ).id
    }
    return { name: parts.at(-1)!, ...(inside !== undefined && { inside }) }
  }

  /** The box a name stands for, made as a class where it is new (as PlantUML makes one). */
  const ensure = (name: string, line: number): ClassElement => {
    const known = lookup(name)
    if (known) return known
    const placed = packagesOf(name, line)
    return board.add(
      [key(holder()?.id, name), key(placed.inside, placed.name)],
      { kind: 'box', name: placed.name, ...(placed.inside !== undefined && { inside: placed.inside }), uml: { metaclass: 'Class' } },
      line,
      { idFrom: name, shown: [name, placed.name] },
    )
  }

  /** The names a declaration gives: what is shown, and the code the file refers to it by (its id is made of). */
  const namesOf = (name: { name: string; form: string }, alias: { name: string; form: string } | undefined) => {
    if (!alias) return { shown: name.name, code: name.name }
    const [shown, code] = alias.form === 'quoted' && name.form !== 'quoted' ? [alias.name, name.name] : [name.name, alias.name]
    return { shown, code }
  }

  const declare = (keyword: string, rest: string, line: PumlLine) => {
    const said = KEYWORDS[keyword.toLowerCase().replace(/\s+/g, ' ')]!
    const name = readName(rest)
    if (!name) cannotRead('class diagram', line)
    const tail = readTail(name!.rest)
    if (tail.rest !== '' || tail.open === '[') cannotRead('class diagram', line)
    const { shown, code } = namesOf(name!, tail.alias)
    // A generic class is referred to by its name without its parameters too: `Loanable<T>`, `Loanable`.
    const codes = [code, ...(/^[^<]+<.*>$/.test(code) ? [code.replace(/<.*$/, '')] : [])]
    const here = holder()?.id
    let element = codes.map((one) => board.code(key(here, one))).find(Boolean) as ClassElement | undefined
    if (!element) {
      const placed = name!.form === 'plain' && !tail.alias ? packagesOf(shown, line.line) : { name: shown, ...(here !== undefined && { inside: here }) }
      element = board.add(
        [...codes.map((one) => key(here, one)), ...(placed.name !== shown ? [key(placed.inside, placed.name)] : [])],
        { kind: 'box', name: placed.name, ...(placed.inside !== undefined && { inside: placed.inside }) },
        line.line,
        { idFrom: code, shown: [shown, placed.name, ...codes] },
      )
    } else {
      for (const one of codes) board.alias(key(here, one), element)
      if (tail.alias) {
        element.name = shown
        board.show(shown, element)
      }
    }
    if (said.shape) {
      element.shape = said.shape
      delete element.uml
    } else {
      let metaclass = said.metaclass!
      let isAbstract = said.isAbstract
      const stereotypes = said.stereotype ? [said.stereotype] : []
      for (const stereotype of tail.stereotypes) {
        const word = stereotype.toLowerCase()
        if (word === CLASSIFIER_KEYWORD[metaclass]?.toLowerCase()) continue
        if (metaclass === 'Class' && METACLASS_STEREOTYPE[word]) metaclass = METACLASS_STEREOTYPE[word]!
        else if (word === 'abstract') isAbstract = true
        else stereotypes.push(stereotype)
      }
      element.uml = { metaclass, ...(isAbstract && { isAbstract }), ...(stereotypes.length > 0 && { stereotypes }) }
    }
    const { fill, styled } = fillOf(tail.colour)
    if (fill) element.fill = fill
    if (styled) left.count('box outline or text style', 'box outline and text styles', line.line)
    if (tail.spots > 0) left.count('stereotype spot', 'stereotype spots', line.line, tail.spots)
    for (const general of tail.extends) relate(element, ensure(general, line.line), { metaclass: 'Generalization' }, line.line)
    for (const contract of tail.implements) relate(element, ensure(contract, line.line), { metaclass: 'Realization' }, line.line)
    if (tail.open === '{') open.push({ what: 'body', element, line })
    // A body on the line of its declaration: an enumeration's literals between commas, else members between semicolons.
    if (tail.inline !== undefined) for (const part of tail.inline.split(element.uml?.metaclass === 'Enumeration' ? /\s*,\s*/ : /\s*;\s*/)) if (part !== '') member(element, part, line, false)
  }

  const relate = (from: ClassElement, to: ClassElement, uml: UmlConnection | undefined, line: number, more: Partial<Relationship> = {}) => {
    const tidy = uml && tidyUmlConnection(uml)
    board.relationships.push({ from: from.id, to: to.id, ...more, ...(tidy && { uml: tidy }), at: line })
  }

  const declareObject = (keyword: string, rest: string, line: PumlLine) => {
    const name = readName(rest)
    if (!name) cannotRead('object diagram', line)
    const tail = readTail(name!.rest)
    if (tail.rest !== '' || tail.open === '[') cannotRead('object diagram', line)
    const { shown, code } = namesOf(name!, tail.alias)
    const titled = /^(.*?)\s*:\s*(.+)$/.exec(shown)
    const own = titled ? titled[1]!.trim() || shown : shown
    const here = holder()?.id
    const codes = tail.alias ? [code] : [own, code]
    let element = codes.map((one) => board.code(key(here, one))).find(Boolean) as ClassElement | undefined
    if (!element) element = board.add(codes.map((one) => key(here, one)), { kind: 'box', name: own, ...(here !== undefined && { inside: here }) }, line.line, { idFrom: codes[0], shown: [own, ...codes] })
    else element.name = own
    element.uml = { metaclass: 'InstanceSpecification', ...(titled && { classifier: titled[2]!.trim() }), ...(tail.stereotypes.length > 0 && { stereotypes: tail.stereotypes }) }
    const { fill, styled } = fillOf(tail.colour)
    if (fill) element.fill = fill
    if (styled) left.count('box outline or text style', 'box outline and text styles', line.line)
    if (tail.open === '{') open.push({ what: 'body', element: Object.assign(element, { mapped: keyword.toLowerCase() === 'map' }), line })
    if (tail.inline !== undefined) {
      Object.assign(element, { mapped: keyword.toLowerCase() === 'map' })
      for (const part of tail.inline.split(/\s*;\s*/)) if (part !== '') member(element, part, line, false)
    }
  }

  const declarePackage = (rest: string, line: PumlLine) => {
    const name = readName(rest)
    if (!name) cannotRead('class diagram', line)
    const tail = readTail(name!.rest)
    if (tail.rest !== '' || tail.open === '[') cannotRead('class diagram', line)
    if (tail.inline !== undefined) cannotRead('class diagram', line)
    const { shown, code } = namesOf(name!, tail.alias)
    let shape: 'folder' | 'cube' | 'cloud' | 'cylinder' = 'folder'
    const stereotypes: string[] = []
    for (const stereotype of tail.stereotypes) {
      const style = PACKAGE_STYLE[stereotype.toLowerCase()]
      if (style) shape = style
      else stereotypes.push(stereotype)
    }
    const here = holder()?.id
    const known = board.code(key(here, code)) as ClassElement | undefined
    const placed = known ? { name: known.name } : name!.form === 'plain' && !tail.alias ? packagesOf(shown, line.line) : { name: shown, ...(here !== undefined && { inside: here }) }
    const element =
      known ??
      (placed.name !== shown ? (board.code(key(placed.inside, placed.name)) as ClassElement | undefined) : undefined) ??
      board.add(
        [key(here, code), ...(placed.name !== shown ? [key(placed.inside, placed.name)] : [])],
        { kind: 'box', name: placed.name, ...(placed.inside !== undefined && { inside: placed.inside }) },
        line.line,
        { idFrom: code, shown: [shown, placed.name, code] },
      )
    element.shape = shape
    element.uml = { metaclass: 'Package', ...(stereotypes.length > 0 && { stereotypes }) }
    const { fill, styled } = fillOf(tail.colour)
    if (fill) element.fill = fill
    if (styled) left.count('box outline or text style', 'box outline and text styles', line.line)
    if (tail.open === '{') open.push({ what: 'package', element, line })
  }

  const member = (element: ClassElement, text: string, line: PumlLine, afterSeparator: boolean) => {
    if ((element as { mapped?: boolean }).mapped) {
      const entry = /^(.*?)\s*(?:=>|\*-+>)\s*(.*)$/.exec(text)
      if (entry) text = `${entry[1]!.trim()} = ${entry[2]!.trim()}`
    }
    ;(element.members ??= []).push({ text, line: line.line, afterSeparator })
  }

  /** A line: what it is in UML by its ends and keyword, or the note it ties. */
  const link = (read: ReadLink, line: PumlLine) => {
    let toMember = false
    const endName = (name: string) => {
      const member = /^(.*?)::[^:]+$/.exec(name)
      if (member && lookup(name) === undefined) {
        toMember = true
        return member[1]!.replace(/^"(.*)"$/, '$1')
      }
      return name.replace(/^"(.*)"$/, '$1')
    }
    const [fromName, toName] = [endName(read.from), endName(read.to)]
    if (read.style.hidden) {
      // A hidden line only helps the layout; the boxes it joins are made all the same.
      ensure(fromName, line.line)
      ensure(toName, line.line)
      left.count('hidden link', 'hidden links', line.line)
      return
    }
    if (toMember) left.count('member a line was drawn to, the line drawn to its class', 'members lines were drawn to, the lines drawn to their classes', line.line)
    // A lollipop: the interface at the ball, provided by the class at the other end.
    const ball = (mark: string) => mark === '()' || mark === '0'
    if (ball(read.tail) || ball(read.head)) {
      const [provider, contract] = ball(read.tail) ? [fromName, toName] : [toName, fromName]
      const owner = ensure(provider, line.line)
      if (owner.uml?.metaclass === 'Class' || owner.uml?.metaclass === 'Component') {
        owner.read = { ...owner.read, provided: [...(owner.read?.provided ?? []), lookup(contract)?.name ?? contract] }
        return
      }
    }
    const [from, to] = [ensure(fromName, line.line), ensure(toName, line.line)]
    const note = (one: ClassElement) => one.shape === 'stickyNote'
    if (note(from) || note(to)) {
      const [sticky, other] = note(from) ? [from, to] : [to, from]
      if (sticky.attachedTo === undefined && !note(other)) {
        sticky.attachedTo = other.id
        return
      }
      relate(from, to, undefined, line.line, { line: 'dashed' })
      return
    }
    const { keyword, label, technology } = labelOf(read.said)
    const { colour, line: style, bold } = read.style
    if (bold) left.count('bold line', 'bold lines', line.line)
    if (read.qualifiers > 0) left.count('qualifier of an association end', 'qualifiers of association ends', line.line, read.qualifiers)
    const more: Partial<Relationship> = { ...(technology && { technology }), ...(colour && { colour }) }
    const triangle = read.head === '<|' || read.head === '^' || read.tail === '|>' || read.tail === '^'
    if (triangle) {
      const swap = read.head === '<|' || read.head === '^'
      relate(swap ? to : from, swap ? from : to, { metaclass: read.dotted ? 'Realization' : 'Generalization' }, line.line, { ...more, ...(labelWithKeyword(keyword, label) && { label: labelWithKeyword(keyword, label) }), ...(style && { line: style }) })
      return
    }
    const known = keyword === undefined ? undefined : LINE_KEYWORD[keyword.toLowerCase()]
    const swapDependency = read.head === '<' && read.tail === ''
    if (known) {
      const extension = known.metaclass === 'Extend' ? /^\(([^)]*)\)\s*(.*)$/.exec(label ?? '') : undefined
      const said = extension ? extension[2]!.trim() : label
      const uml: UmlConnection = { ...known, ...(extension && extension[1]!.trim() && { extensionPoint: extension[1]!.trim() }) }
      relate(swapDependency ? to : from, swapDependency ? from : to, uml, line.line, { ...more, ...(said && { label: said }), ...(style && { line: style }) })
      return
    }
    const words = labelWithKeyword(keyword, label)
    const labelled = { ...more, ...(words && { label: words }) }
    const marks = (mark: string, said: string | undefined): UmlEnd => {
      const end = endOf(said)
      if (mark === '*') end.aggregation = 'composite'
      else if (mark === 'o') end.aggregation = 'shared'
      else if (mark === '<' || mark === '>') end.navigable = true
      else if (mark === 'x') end.navigable = false
      else if (ENTITY_MARKS[mark] !== undefined) end.multiplicity ??= ENTITY_MARKS[mark]
      else if (mark !== '') left.count('line end Drillgram does not draw', 'line ends Drillgram does not draw', line.line)
      return end
    }
    const instances = from.uml?.metaclass === 'InstanceSpecification' && to.uml?.metaclass === 'InstanceSpecification'
    if (read.dotted && !instances) {
      const arrow = read.tail === '>' || read.head === '<' || read.tail === '>>' || read.head === '<<'
      if (arrow) {
        relate(swapDependency ? to : from, swapDependency ? from : to, { metaclass: 'Dependency' }, line.line, { ...labelled, ...(style && style !== 'dashed' && { line: style }) })
        return
      }
      if (read.head === '' && read.tail === '') {
        left.count('line without an arrow head, drawn with one', 'lines without arrow heads, drawn with one', line.line)
        relate(from, to, undefined, line.line, { ...labelled, line: style ?? 'dashed' })
        return
      }
    }
    const source = marks(read.head, read.fromEnd)
    const target = marks(read.tail, read.toEnd)
    const ends = { ...(Object.keys(source).length > 0 && { source }), ...(Object.keys(target).length > 0 && { target }) }
    if (instances) {
      relate(from, to, { metaclass: 'Link', ...ends, ...(label && { association: label }) }, line.line, { ...more, ...(keyword && { label: `<<${keyword}>>` }), ...(style && { line: style }), ...(read.dotted && !style && { line: 'dashed' }) })
      return
    }
    relate(from, to, { metaclass: 'Association', ...ends }, line.line, { ...labelled, ...((style ?? (read.dotted ? 'dashed' : undefined)) && { line: style ?? 'dashed' }) })
  }

  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!
    const { text } = line
    const block = open.at(-1)
    if (block?.what === 'json') {
      block.braces! += (text.match(/\{/g) ?? []).length - (text.match(/\}/g) ?? []).length
      if (block.braces! <= 0) open.pop()
      continue
    }
    if (block?.what === 'body') {
      if (text === '}') {
        open.pop()
        continue
      }
      const separated = /^(--|\.\.|==|__)(.*?)(--|\.\.|==|__)?$/.exec(text)
      if (separated) {
        if (separated[2]!.trim() !== '') left.count('compartment title', 'compartment titles', line.line)
        block.afterSeparator = true
        continue
      }
      member(block.element!, text, line, block.afterSeparator ?? false)
      continue
    }
    const noted = readNote(lines, at)
    if (noted) {
      at = noted.next - 1
      const { note } = noted
      const constraint = /^\{([\s\S]*)\}$/.exec(note.text)
      if (note.onLink) {
        const last = board.relationships.at(-1)
        if (constraint && last && constraint[1]!.trim() !== '') {
          const specification = constraint[1]!.trim()
          const made = board.add([], { kind: 'box', name: constraintName(specification), shape: 'stickyNote', uml: { metaclass: 'Constraint', specification }, ...(holder() && { inside: holder()!.id }) }, note.line)
          last.constraints = [...(last.constraints ?? []), made.id]
          continue
        }
        board.note(note.text, note.line, { ...(note.colour && { colour: note.colour }), ...(holder() && { inside: holder()!.id }) })
        continue
      }
      const target = note.targets.length === 1 ? ensure(note.targets[0]!.replace(/::.*$/, ''), note.line) : undefined
      if (constraint && constraint[1]!.trim() !== '') {
        const specification = constraint[1]!.trim()
        const made = board.add(note.alias !== undefined ? [note.alias] : [], {
          kind: 'box',
          name: constraintName(specification),
          shape: 'stickyNote',
          uml: { metaclass: 'Constraint', specification },
          ...(target && { attachedTo: target.id }),
          ...(holder() && { inside: holder()!.id }),
        }, note.line)
        if (note.alias !== undefined) board.alias(note.alias, made)
        continue
      }
      board.note(note.text, note.line, {
        ...(note.alias !== undefined && { alias: note.alias }),
        ...(note.colour && { colour: note.colour }),
        ...(target && target.shape !== 'stickyNote' && { attachedTo: target.id }),
        ...(holder() && { inside: holder()!.id }),
      })
      continue
    }
    if (text === '}') {
      if (!block) throw new DiagramFormatError('Unexpected }', line.line)
      open.pop()
      continue
    }
    const space = /^set\s+(namespaceSeparator|separator)\s+(\S+)$/i.exec(text)
    if (space) {
      separator = space[2]!.toLowerCase() === 'none' ? undefined : space[2]!
      continue
    }
    if (/^together\s*\{$/i.test(text)) {
      left.count('together group', 'together groups', line.line)
      open.push({ what: 'together', line })
      continue
    }
    const pkg = /^(package|namespace)\s+(.*)$/i.exec(text)
    if (pkg) {
      declarePackage(pkg[2]!, line)
      continue
    }
    // An association class: `(Buyer, Apple) .. Purchase`, or the other way round.
    const end = String.raw`("[^"]+"|[\p{L}\p{N}_.$]+)`
    const pair = new RegExp(String.raw`^\(\s*${end}\s*,\s*${end}\s*\)\s*[-.]+\s*${end}$|^${end}\s*[-.]+\s*\(\s*${end}\s*,\s*${end}\s*\)$`, 'u').exec(text)
    if (pair) {
      const [a, b, c] = pair[1] !== undefined ? [pair[1], pair[2]!, pair[3]!] : [pair[5]!, pair[6]!, pair[4]!]
      const unquote = (name: string) => name.replace(/^"(.*)"$/, '$1')
      relate(ensure(unquote(a), line.line), ensure(unquote(b), line.line), { metaclass: 'Association' }, line.line)
      ensure(unquote(c), line.line)
      left.count('association class, drawn as a class beside its association', 'association classes, drawn as classes beside their associations', line.line)
      continue
    }
    const diamond = /^<>\s+(.*)$/.exec(text)
    if (diamond) {
      declare('diamond', diamond[1]!, line)
      continue
    }
    const json = /^json\s+.*\{$/i.exec(text)
    if (json) {
      left.count('JSON object', 'JSON objects', line.line)
      open.push({ what: 'json', line, braces: 1 })
      continue
    }
    // A line is read before the keywords: a class may be named like one (`Object <|-- Crate`).
    const read = readLink(text)
    if (read) {
      link(read, line)
      continue
    }
    const object = /^(object|map)\s+(.*)$/i.exec(text)
    if (object) {
      declareObject(object[1]!, object[2]!, line)
      continue
    }
    const declared = DECLARATION.exec(text)
    if (declared) {
      declare(declared[1]!, declared[2]!, line)
      continue
    }
    const outside = /^("[^"]+"|[\p{L}\p{N}_.$]+)\s*:\s*(.+)$/u.exec(text)
    if (outside) {
      const element = ensure(outside[1]!.replace(/^"(.*)"$/, '$1'), line.line)
      const said = outside[2]!.trim()
      const stereotype = /^<<\s*(.+?)\s*>>$/.exec(said)
      if (stereotype && element.uml) element.uml = { ...element.uml, stereotypes: [...(element.uml.stereotypes ?? []), stereotype[1]!] }
      else member(element, said, line, false)
      continue
    }
    cannotRead('class diagram', line)
  }
  const unclosed = open[0]
  if (unclosed) {
    const what = unclosed.what === 'package' ? `The package ${unclosed.element!.name}` : unclosed.what === 'body' ? `The body of ${unclosed.element!.name}` : unclosed.what === 'json' ? 'This JSON object' : 'This together group'
    throw new DiagramFormatError(`${what} is not closed with }`, unclosed.line.line)
  }

  const elements = board.boxes().map((element) => {
    const { members, read, mapped: _, ...rest } = element as ClassElement & { mapped?: boolean }
    if (!rest.uml) return rest
    const features = members && members.length > 0 ? featuresOf(rest.uml.metaclass, members, left) : {}
    const uml = tidyUmlElement({ ...rest.uml, ...features, ...read })
    return { ...rest, ...(uml && { uml }) }
  })
  const instances = elements.filter((element) => element.uml?.metaclass === 'InstanceSpecification').length
  const classifiers = elements.filter((element) => isClassifier(element.uml?.metaclass)).length
  const packages = new Set(elements.filter((element) => element.uml?.metaclass === 'Package').map((element) => element.id))
  const lines_ = board.lines()
  const notation =
    instances > 0 && instances >= classifiers
      ? 'umlObject'
      : packages.size > 0 && (classifiers === 0 || lines_.some((r) => packages.has(r.from) || packages.has(r.to)))
        ? 'umlPackage'
        : 'umlClass'
  return { diagram: { level: 'context', elements, relationships: lines_, notation }, left }
}
