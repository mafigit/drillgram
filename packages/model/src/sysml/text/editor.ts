import { isSysmlToken, isTrivia, printSysml } from './cst'
import { parseSysml, sysmlCategory } from './document'
import { SysmlSyntaxError } from './errors'
import { parseSysmlTree } from './parser'
import { sysmlComment, sysmlMultiplicity, sysmlName, writeSysmlMember } from './writer'
import type { SysmlChild, SysmlNode, SysmlSpan, SysmlToken } from './cst'
import type { SysmlTextDocument } from './document'
import type { SysmlMemberDescription } from './writer'

// Edits on a parsed SysML v2 text (SysML 3/10). The editor works on its own copy of the
// document's tree: an edit replaces the tokens and nodes of the element it touches, and every
// other token stays as it was, so printing gives the text back byte for byte but for the edits.
// Edits compose: an element is named by its node, which stays the same through any edit, so the
// elements of the document read at the start, and the members an edit adds, can be edited again.
//
// - What a name, a type or a value is, is written as SysML v2 text: `Vehicles::Car`, `[0..*]`,
//   `1500 [kg]`. A name of an element (`rename`) is a name, quoted as needed.
// - An edit checks its own text: a part that does not read throws `SysmlEditError`, and an edit
//   of an element's header that would leave the element unreadable is undone and throws too.
// - References to an element are not followed: a rename or a move leaves the names that point to
//   it as they are written. The caller edits them as well (`setReferences`).

/** An edit that cannot be made: the element is gone, the text given does not read, there is no place for it. */
export class SysmlEditError extends Error {
  override name = 'SysmlEditError'
}

/** An element to edit: one of the document the editor was made from, or one an edit added. */
export interface SysmlEditTarget {
  readonly node: SysmlNode
}

/** What `setReferences` writes: `typing` `:`, `specialization` `:>` (on a usage, its subsetting), `subsetting` `:>`, `redefinition` `:>>`. */
export type SysmlEditRole = 'typing' | 'specialization' | 'subsetting' | 'redefinition'

export type SysmlDirection = 'in' | 'out' | 'inout'

export interface SysmlPlace {
  /** Before this member of the same owner; at the end without it. */
  before?: SysmlEditTarget
  /** Indented as this member of the same owner, not as the one it goes before: `else b;` after `if g then a;`. */
  indentAs?: SysmlEditTarget
}

const ws = (text: string): SysmlToken => ({ kind: 'whitespace', text, offset: 0 })
const keyword = (text: string): SysmlToken => ({ kind: 'keyword', text, offset: 0 })
const BREAK = /\r\n|\r|\n/g
const breaks = (text: string): number => text.match(BREAK)?.length ?? 0
const isWhitespace = (child: SysmlChild | undefined): child is SysmlToken => child !== undefined && isSysmlToken(child) && child.kind === 'whitespace'
const isSymbol = (child: SysmlChild | undefined, text: string): boolean => child !== undefined && isSysmlToken(child) && child.kind === 'symbol' && child.text === text
const isLineNote = (child: SysmlChild | undefined): boolean => child !== undefined && isSysmlToken(child) && child.kind === 'note' && !child.text.startsWith('//*')
const isElement = (child: SysmlChild | undefined): child is SysmlNode => child !== undefined && !isSysmlToken(child) && child.element === true

// Where each part of a header goes, in the order SysML v2 writes them: `part name : T[n] :> s :>> r = v { … }`.
const RANK: Record<string, number> = {
  Identification: 0,
  Typing: 1,
  Multiplicity: 2,
  Specialization: 3,
  Subsetting: 3,
  Redefinition: 4,
  ReferenceSubsetting: 5,
  CrossSubsetting: 5,
  FeatureValue: 6,
  Body: 7,
}
// The keywords before an element's own keyword, in the order SysML v2 writes them.
const PREFIX_RANK: Record<string, number> = {
  public: 0, private: 0, protected: 0,
  then: 1, variant: 1, return: 1, subject: 1, actor: 1, stakeholder: 1, objective: 1, require: 1, assume: 1, frame: 1, verify: 1, render: 1, entry: 1, do: 1, exit: 1, member: 1,
  in: 2, out: 2, inout: 2,
  derived: 3,
  abstract: 4, variation: 4,
  constant: 5, const: 5,
  end: 6,
  ref: 7,
  composite: 7, portion: 7, var: 7,
  individual: 8, snapshot: 8, timeslice: 8,
  standard: 9, library: 9,
}
const ROLE_KINDS: Record<SysmlEditRole, string> = { typing: 'Typing', specialization: 'Specialization', subsetting: 'Subsetting', redefinition: 'Redefinition' }
const ROLE_OPERATORS: Record<SysmlEditRole, string> = { typing: ':', specialization: ':>', subsetting: ':>', redefinition: ':>>' }

/** Edits on a parsed SysML v2 text that leave all else as it was. */
export class SysmlTextEditor {
  private readonly root: SysmlNode
  private readonly copies = new Map<SysmlNode, SysmlNode>()
  private readonly parents = new WeakMap<SysmlNode, SysmlNode>()
  /** The line end of the text: its first, or `\n`. */
  readonly eol: string

  constructor(document: SysmlTextDocument) {
    this.root = this.copy(document.root, undefined)
    this.eol = /\r\n|\r|\n/.exec(document.text)?.[0] ?? '\n'
  }

  /** The text with every edit so far. */
  print(): string {
    return printSysml(this.root)
  }

  /** The text with every edit so far, read again. Throws `SysmlSyntaxError` if the edits left it unreadable. */
  document(): SysmlTextDocument {
    return parseSysml(this.print())
  }

  /** Where an element is in `print()`. */
  span(target: SysmlEditTarget): SysmlSpan {
    const node = this.node(target)
    let offset = 0
    let start = -1
    const walk = (current: SysmlNode): boolean => {
      if (current === node) start = offset
      for (const child of current.children) {
        if (isSysmlToken(child)) offset += child.text.length
        else if (walk(child)) return true
      }
      return current === node
    }
    walk(this.root)
    return { start, end: offset }
  }

  /** Its members as they are now, in order. */
  members(owner?: SysmlEditTarget): SysmlEditTarget[] {
    const container = owner === undefined ? this.root : bodyOf(this.node(owner))
    return container === undefined ? [] : container.children.filter(isElement).map((node) => ({ node }))
  }

  /** The element whose body holds it, or undefined at the top of the file. */
  owner(target: SysmlEditTarget): SysmlEditTarget | undefined {
    let current = this.parents.get(this.node(target))
    while (current !== undefined && current !== this.root && current.element !== true) current = this.parents.get(current)
    return current === undefined || current === this.root ? undefined : { node: current }
  }

  /** Gives an element a new name (`rename(car, 'Sports Car')` writes `'Sports Car'`), or a name where it had none. */
  rename(target: SysmlEditTarget, name: string): void {
    const node = this.node(target)
    const written = sysmlName(name)
    const identification = node.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'Identification')
    if (identification !== undefined) {
      let short = false
      const at = identification.children.findIndex((child) => {
        if (!isSysmlToken(child) || isTrivia(child)) return false
        if (child.text === '<') short = true
        else if (child.text === '>') short = false
        return child.kind === 'name' && !short
      })
      if (at >= 0) {
        identification.children[at] = { kind: 'name', text: written, offset: 0 }
        return
      }
      // Only a short name, `<'id'>`: the name follows it.
      this.guard(node, () => identification.children.push(ws(' '), { kind: 'name', text: written, offset: 0 }))
      return
    }
    this.declaration(target, 'place for a name')
    const fragment = this.fragment(`part ${written};`, 'Identification', `'${name}' as a name`)
    // A send or an accept, `send x;`, takes its name after `action` (SysML 6/10): `action s send x;`.
    if ((node.kind === 'SendActionUsage' || node.kind === 'AcceptActionUsage') && !hasKeyword(node, 'action')) {
      this.guard(node, () => {
        const at = node.children.findIndex((child) => (isSysmlToken(child) ? child.kind === 'keyword' && child.text === 'send' : child.kind === 'Trigger'))
        this.insert(node, at, [keyword('action'), ws(' '), fragment, ws(' ')])
      })
      return
    }
    // A perform of an action, `perform steer;`, becomes one of its own name: `perform action p ::> steer;`.
    const subsetting = node.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'ReferenceSubsetting')
    if (node.kind === 'PerformActionUsage' && !hasKeyword(node, 'action') && subsetting !== undefined) {
      this.guard(node, () => {
        this.insert(subsetting, 0, [{ kind: 'symbol', text: '::>', offset: 0 }, ws(' ')])
        this.insert(node, node.children.indexOf(subsetting), [keyword('action'), ws(' '), fragment, ws(' ')])
      })
      return
    }
    this.guard(node, () => {
      const next = node.children.findIndex((child) => !isSysmlToken(child) && RANK[child.kind] !== undefined)
      const anchor = lastSignificant(node.children, next < 0 ? node.children.length : next)
      if (anchor < 0) this.insert(node, 0, [fragment, ws(' ')])
      else this.insert(node, anchor + 1, [ws(' '), fragment])
    })
  }

  /**
   * Gives an element a short name, `<V1>` before its name, quoted as needed and as the one before it
   * was (`<'R2'>` for `<'R1'>`); undefined takes it out.
   */
  setShortName(target: SysmlEditTarget, shortName: string | undefined): void {
    const node = this.node(target)
    const identification = node.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'Identification')
    const children = identification?.children ?? []
    const open = children.findIndex((child) => isSysmlToken(child) && child.text === '<')
    const close = children.findIndex((child) => isSysmlToken(child) && child.text === '>')
    const old = open < 0 ? undefined : children.slice(open + 1, close).find((child): child is SysmlToken => isSysmlToken(child) && child.kind === 'name')
    const written = shortName === undefined ? undefined : old?.text.startsWith("'") && !sysmlName(shortName).startsWith("'") ? `'${shortName}'` : sysmlName(shortName)
    if (written !== undefined && old?.text === written) return
    if (identification === undefined) {
      if (written === undefined) return
      this.declaration(target, 'place for a short name')
      const fragment = this.fragment(`part <${written}>;`, 'Identification', `'${shortName}' as a short name`)
      this.guard(node, () => {
        const next = node.children.findIndex((child) => !isSysmlToken(child) && RANK[child.kind] !== undefined)
        const anchor = lastSignificant(node.children, next < 0 ? node.children.length : next)
        if (anchor < 0) this.insert(node, 0, [fragment, ws(' ')])
        else this.insert(node, anchor + 1, [ws(' '), fragment])
      })
      return
    }
    this.guard(node, () => {
      if (open >= 0) {
        if (written !== undefined) {
          identification.children.splice(open, close - open + 1, ...this.fragment(`part <${written}>;`, 'Identification', `'${shortName}' as a short name`).children)
          return
        }
        // The short name goes, and the space between it and the name.
        const end = isWhitespace(children[close + 1]) ? close + 1 : close
        identification.children.splice(open, end - open + 1)
        return
      }
      if (written === undefined) return
      const fresh = this.fragment(`part <${written}>;`, 'Identification', `'${shortName}' as a short name`)
      identification.children.splice(0, 0, ...fresh.children, ws(' '))
    })
  }

  /**
   * Writes the first step of a reference anew, as names quoted as needed (`['Power', 'Engine']`),
   * from the top of the text with `global` (`$::Engine`): what follows it in a chain stays.
   */
  setReferenceStart(reference: { readonly node: SysmlNode }, names: string[], global = false): void {
    const node = this.node(reference)
    const first = node.kind === 'QualifiedName' ? node : findNode(node, 'QualifiedName')
    if (first === undefined) throw new SysmlEditError('The reference has no name.')
    const written = `${global ? '$::' : ''}${names.map(sysmlName).join('::')}`
    const fresh = this.fragment(`part x : ${written};`, 'QualifiedName', `${written} as a name`)
    if (first === node) {
      node.children.splice(0, node.children.length, ...fresh.children)
      this.adopt(node)
      return
    }
    this.replace(this.parents.get(first)!, first, fresh)
  }

  /**
   * Writes a reference of one name anew, as a node of its own (`then Off;` to `then On;`, SysML 6/10):
   * the name it had is gone, so that `keepNamesFound` does not write back what it found before.
   */
  replaceReference(reference: { readonly node: SysmlNode }, names: string[]): void {
    const node = this.node(reference)
    const parent = this.parents.get(node)
    if (node.kind !== 'QualifiedName' || parent === undefined) throw new SysmlEditError('The reference is no name of its own.')
    const written = names.map(sysmlName).join('::')
    this.replace(parent, node, this.fragment(`part x : ${written};`, 'QualifiedName', `${written} as a name`))
  }

  /**
   * Writes the steps of a feature chain up to the one at `upTo` (from 0) anew as one name, quoted as
   * needed, from the top of the text with `global`: what follows that step stays. `car.engine.fuelIn`
   * with `upTo` 1 and `['Chassis', 'engine']` becomes `Chassis::engine.fuelIn`.
   */
  setReferenceSteps(reference: { readonly node: SysmlNode }, upTo: number, names: string[], global = false): void {
    if (upTo === 0) {
      this.setReferenceStart(reference, names, global)
      return
    }
    const node = this.node(reference)
    const written = `${global ? '$::' : ''}${names.map(sysmlName).join('::')}`
    const fresh = this.fragment(`part x : ${written};`, 'QualifiedName', `${written} as a name`)
    if (node.kind === 'FeatureChain') {
      const steps = node.children.flatMap((child, at) => (isSysmlToken(child) ? [] : [at]))
      const [first, last] = [steps[0], steps[upTo]]
      if (first === undefined || last === undefined) throw new SysmlEditError(`The reference has no step ${upTo + 1}.`)
      node.children.splice(first, last - first + 1, fresh)
      this.parents.set(fresh, node)
      this.adopt(fresh)
      return
    }
    // In an expression `a.b.c` is `(a.b).c`: the chain of the first steps is the first part of the next.
    const inner = (at: SysmlNode) => at.children.find((child): child is SysmlNode => !isSysmlToken(child))
    let length = 1
    for (let at: SysmlNode | undefined = node; at?.kind === 'FeatureChainExpression'; at = inner(at)) length++
    let steps: SysmlNode | undefined = node
    for (let i = length - 1; i > upTo && steps !== undefined; i--) steps = inner(steps)
    if (node.kind !== 'FeatureChainExpression' || upTo >= length || steps === undefined) throw new SysmlEditError(`The reference has no step ${upTo + 1}.`)
    this.replace(this.parents.get(steps)!, steps, fresh)
  }

  /**
   * Writes one step of a feature chain (from 0) anew as several, quoted as needed: what comes before
   * and after it stays. `car.engine.fuelIn` with `step` 1 and `['powertrain', 'engine']` becomes
   * `car.powertrain.engine.fuelIn`.
   */
  setReferenceStep(reference: { readonly node: SysmlNode }, step: number, names: string[]): void {
    const node = this.node(reference)
    const written = names.map(sysmlName).join('.')
    const fresh = names.length === 1 ? this.fragment(`part x : ${written};`, 'QualifiedName', `${written} as a name`) : this.fragment(`part x :> ${written};`, 'FeatureChain', `${written} as a chain`)
    const steps: SysmlNode[] =
      node.kind === 'FeatureChain'
        ? node.children.filter((child): child is SysmlNode => !isSysmlToken(child))
        : node.kind === 'FeatureChainExpression'
          ? expressionSteps(node)
          : [node]
    const old = steps[step]
    if (old === undefined || step === 0) throw new SysmlEditError(`The reference has no step ${step + 1} after its first.`)
    if (node.kind === 'FeatureChain' && fresh.kind === 'FeatureChain') {
      // The steps of a chain are its own parts: `car`, `.`, `powertrain`, `.`, `engine`.
      const at = node.children.indexOf(old)
      node.children.splice(at, 1, ...fresh.children)
      this.adopt(node)
      return
    }
    this.replace(this.parents.get(old)!, old, fresh)
  }

  /**
   * Keeps the first `count` steps of a feature chain (at least one) and takes the rest out:
   * `car.engine.fuelIn` with `count` 1 becomes `car`.
   */
  setReferenceLength(reference: { readonly node: SysmlNode }, count: number): void {
    const node = this.node(reference)
    if (count < 1) throw new SysmlEditError('A chain keeps one step at least.')
    if (node.kind === 'FeatureChain') {
      const steps = node.children.flatMap((child, at) => (isSysmlToken(child) ? [] : [at]))
      const last = steps[count - 1]
      if (last === undefined) throw new SysmlEditError(`The reference has no step ${count}.`)
      node.children.splice(last + 1)
      return
    }
    // In an expression `a.b.c` is `(a.b).c`: the chain of the first steps is the first part of the next.
    const inner = (at: SysmlNode) => at.children.find((child): child is SysmlNode => !isSysmlToken(child))
    let length = 1
    for (let at: SysmlNode | undefined = node; at?.kind === 'FeatureChainExpression'; at = inner(at)) length++
    if (node.kind !== 'FeatureChainExpression' || count > length) throw new SysmlEditError(`The reference has no step ${count}.`)
    let kept: SysmlNode | undefined = node
    for (let i = length; i > count && kept !== undefined; i--) kept = inner(kept)
    if (kept === undefined || kept === node) return
    this.replace(this.parents.get(node)!, node, kept)
  }

  /**
   * The names an element's header gives for a role (as `setReferences` names it), in their order:
   * each a target that `setReferenceStart` and `locator` take.
   */
  referenceNodes(target: SysmlEditTarget, role: SysmlEditRole): SysmlEditTarget[] {
    const node = this.declaration(target, `${role} to read`)
    const definition = node.kind.endsWith('Definition') || node.kind === 'Package'
    const kind = role === 'specialization' && !definition ? 'Subsetting' : role === 'subsetting' && definition ? 'Specialization' : ROLE_KINDS[role]
    const names = (at: SysmlNode): SysmlNode[] =>
      at.kind === 'QualifiedName' || at.kind === 'FeatureChain' ? [at] : at.children.flatMap((child) => (isSysmlToken(child) ? [] : names(child)))
    return node.children
      .filter((child): child is SysmlNode => !isSysmlToken(child) && child.kind === kind)
      .flatMap((part) => part.children.flatMap((child) => (isSysmlToken(child) ? [] : names(child))))
      .map((name) => ({ node: name }))
  }

  /**
   * Where each node is now in `print()`: the offset of its first token that is no note or
   * whitespace. A node of the document the editor was made from is found by itself, as an edit
   * names it; undefined for one taken out.
   */
  locator(): (node: SysmlNode) => number | undefined {
    const offsets = firstTokenOffsets(this.root)
    return (node) => offsets.get(this.copies.get(node) ?? node)
  }

  /**
   * Writes one name of a reference anew, quoted as needed: the name at `index`, counted over all of
   * its steps (`Vehicles::Car.engine` has three). For a renamed element, the names that point to it.
   */
  renameInReference(reference: { readonly node: SysmlNode }, index: number, name: string): void {
    const node = this.node(reference)
    let count = 0
    const walk = (current: SysmlNode): boolean => {
      for (let i = 0; i < current.children.length; i++) {
        const child = current.children[i]!
        if (!isSysmlToken(child)) {
          if (walk(child)) return true
          continue
        }
        if (child.kind !== 'name') continue
        if (count++ === index) {
          current.children[i] = { kind: 'name', text: sysmlName(name), offset: 0 }
          return true
        }
      }
      return false
    }
    if (!walk(node)) throw new SysmlEditError(`The reference has no name ${index + 1}.`)
  }

  /**
   * Sets the names an element is typed by (`:`), specializes (`:>`, a usage's subsetting) or
   * redefines (`:>>`), as written: `['Vehicles::Car']`, `['~FuelPort']` for a conjugated port.
   * An empty list takes them out. The same names as before change nothing.
   */
  setReferences(target: SysmlEditTarget, role: SysmlEditRole, names: string[]): void {
    const node = this.declaration(target, `${role} to set`)
    const definition = node.kind.endsWith('Definition') || node.kind === 'Package'
    const kind = role === 'specialization' && !definition ? 'Subsetting' : role === 'subsetting' && definition ? 'Specialization' : ROLE_KINDS[role]
    const existing = node.children.filter((child): child is SysmlNode => !isSysmlToken(child) && child.kind === kind)
    const current = existing.flatMap((part) => referenceTexts(part))
    if (current.length === names.length && current.every((name, index) => name === names[index])) return
    this.guard(node, () => {
      if (names.length === 0) {
        for (const part of existing) this.removePart(node, part)
        return
      }
      const snippet = `${definition ? 'part def' : 'part'} x ${ROLE_OPERATORS[role]} ${names.join(', ')};`
      const fragment = this.fragment(snippet, kind, `${names.join(', ')} as names`)
      const [first, ...rest] = existing
      if (first === undefined) {
        this.insertPart(node, kind, fragment, ' ')
        return
      }
      // Keeps the way it was written (`defined by`, `specializes`) and the space after it.
      const keep = first.children.findIndex((child) => !isSysmlToken(child))
      const from = fragment.children.findIndex((child) => !isSysmlToken(child))
      first.children.splice(keep, first.children.length - keep, ...fragment.children.slice(from))
      this.adopt(first)
      for (const part of rest) this.removePart(node, part)
    })
  }

  /** Sets the multiplicity, `[0..*]` or `0..*`, as written; undefined takes it out. */
  setMultiplicity(target: SysmlEditTarget, multiplicity: string | undefined): void {
    const node = this.declaration(target, 'multiplicity')
    const existing = node.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'Multiplicity')
    this.guard(node, () => {
      if (multiplicity === undefined) {
        if (existing !== undefined) this.removePart(node, existing)
        return
      }
      const written = sysmlMultiplicity(multiplicity)
      const fragment = this.fragment(`part x${written};`, 'Multiplicity', `${written} as a multiplicity`)
      if (existing !== undefined) this.replace(node, existing, fragment)
      else this.insertPart(node, 'Multiplicity', fragment, '')
    })
  }

  /** Writes `abstract` before the element's keyword, or takes it out. */
  setAbstract(target: SysmlEditTarget, isAbstract: boolean): void {
    this.setPrefix(target, ['abstract'], isAbstract ? 'abstract' : undefined)
  }

  /** Writes `in`, `out` or `inout` before the element's keyword, or takes it out. */
  setDirection(target: SysmlEditTarget, direction: SysmlDirection | undefined): void {
    this.setPrefix(target, ['in', 'out', 'inout'], direction)
  }

  /** Sets the text of its first `doc` comment, which becomes its first member if it had none; undefined takes it out. */
  setDoc(target: SysmlEditTarget, doc: string | undefined): void {
    const node = this.node(target)
    const existing = bodyOf(node)?.children.find((child): child is SysmlNode => isElement(child) && child.kind === 'Documentation')
    if (doc === undefined) {
      if (existing !== undefined) this.removeMember({ node: existing })
      return
    }
    if (existing === undefined) {
      const first = bodyOf(node)?.children.find(isElement)
      this.addMember(target, `doc ${sysmlComment(doc)}`, first === undefined ? {} : { before: { node: first } })
      return
    }
    const at = existing.children.findIndex((child) => isSysmlToken(child) && child.kind === 'comment')
    const indent = this.lineIndent(existing)
    const text = sysmlComment(doc).replace(/\n/g, `${this.eol}${indent}`)
    existing.children[at] = { kind: 'comment', text, offset: 0 }
  }

  /** Sets its value, an expression as written (`1500 [kg]`), with `=` or the operator given (`:=`, `default`); undefined takes it out. */
  setValue(target: SysmlEditTarget, value: string | undefined, operator?: string): void {
    const node = this.declaration(target, 'value')
    const existing = node.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'FeatureValue')
    this.guard(node, () => {
      if (value === undefined) {
        if (existing !== undefined) this.removePart(node, existing)
        return
      }
      const written =
        operator ??
        (existing === undefined
          ? '='
          : existing.children
              .filter((child): child is SysmlToken => isSysmlToken(child) && !isTrivia(child))
              .map((token) => token.text)
              .join(' '))
      const fragment = this.fragment(`attribute x ${written} ${value};`, 'FeatureValue', `${value} as a value`)
      if (existing !== undefined) this.replace(node, existing, fragment)
      else this.insertPart(node, 'FeatureValue', fragment, ' ')
    })
  }

  /**
   * Sets the expression at the end of its body, as written (`fuel > 0`): a constraint's, a
   * calculation's result (SysML 5/10). Undefined takes it out. A body of `;` becomes `{ … }`.
   */
  setResult(target: SysmlEditTarget, expression: string | undefined): void {
    const node = this.declaration(target, 'result')
    const body = bodyOf(node)
    const existing = body?.children.filter((child): child is SysmlNode => !isSysmlToken(child) && child.element !== true)
    if (existing !== undefined && existing.length > 1) throw new SysmlEditError('Its body holds more than one expression.')
    const old = existing?.[0]
    this.guard(node, () => {
      if (expression === undefined) {
        if (old !== undefined) this.removePart(body!, old)
        return
      }
      const indent = this.lineIndent(node)
      // Its lines after the first as deep below the line it starts on as they say: that of the one it replaces, else its own.
      const from = old === undefined ? `${indent}    ` : this.lineIndent(old)
      const lines = expression.replace(/\r\n|\r|\n/g, `${this.eol}${from}`)
      const fresh = this.fragment(`constraint def x {${this.eol}${indent}    ${lines}${this.eol}${indent}}`, 'Body', `${expression} as an expression`)
      if (old !== undefined) {
        const replacement = fresh.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.element !== true)!
        this.replace(body!, old, replacement)
        return
      }
      const open = body?.children.some((child) => isSysmlToken(child) && child.text === '{')
      if (body === undefined || !open) {
        if (body !== undefined) {
          const at = node.children.indexOf(body)
          this.replace(node, body, fresh)
          if (!isWhitespace(node.children[at - 1])) this.insert(node, at, [ws(' ')])
        } else this.insert(node, node.children.length, [ws(' '), fresh])
        return
      }
      // Before the closing brace, on a line of its own after the last member.
      let close = body.children.length - 1
      while (close > 0 && !(isSysmlToken(body.children[close]!) && (body.children[close] as SysmlToken).text === '}')) close--
      const at = lastSignificant(body.children, close) + 1
      const inner = fresh.children.filter((child) => !(isSysmlToken(child) && (child.text === '{' || child.text === '}')))
      const trailing = inner.length > 0 && isSysmlToken(inner.at(-1)!) && isTrivia(inner.at(-1) as SysmlToken) ? inner.slice(0, -1) : inner
      this.insert(body, at, trailing)
    })
  }

  // --- behaviour (SysML 6/10)

  /**
   * Makes a usage a definition (`view v` becomes `view def v`) or the other way round: `def` written
   * after its keyword or taken out. What it is typed by or specializes is the caller's (#103).
   */
  setDefinition(target: SysmlEditTarget, isDefinition: boolean): void {
    const node = this.node(target)
    const wanted = isDefinition ? node.kind.replace(/Usage$/, 'Definition') : node.kind.replace(/Definition$/, 'Usage')
    if (wanted === node.kind) return
    const at = node.children.findIndex((child) => isSysmlToken(child) && child.kind === 'keyword' && PREFIX_RANK[child.text] === undefined)
    if (at < 0) throw new SysmlEditError(`No keyword to make ${isDefinition ? 'a definition' : 'a usage'} of: ${printSysml(node)}`)
    this.guard(node, () => {
      if (isDefinition) node.children.splice(at + 1, 0, ws(' '), keyword('def'))
      else {
        let def = at + 1
        while (def < node.children.length && isSysmlToken(node.children[def]!) && isTrivia(node.children[def] as SysmlToken)) def++
        if ((node.children[def] as SysmlToken | undefined)?.text === 'def') node.children.splice(at + 1, def - at)
      }
      node.kind = wanted
    })
  }

  /** Writes `then` before the element's keyword (`then fork f;`: it follows the member before it), or takes it out. */
  setThen(target: SysmlEditTarget, isThen: boolean): void {
    this.setPrefix(target, ['then'], isThen ? 'then' : undefined)
  }

  /** Writes `parallel` after a state's header (`state s parallel { … }`, a body made for it where it had none), or takes it out. */
  setParallel(target: SysmlEditTarget, isParallel: boolean): void {
    const node = this.declaration(target, "'parallel'")
    const body = this.body(node)
    const at = body.children.findIndex((child) => !(isSysmlToken(child) && isTrivia(child)))
    const found = at >= 0 && isSysmlToken(body.children[at]!) && (body.children[at] as SysmlToken).text === 'parallel'
    if (found === isParallel) return
    this.guard(node, () => {
      if (!isParallel) {
        // `parallel {` loses the space after it; `parallel;` the space before it.
        if (isWhitespace(body.children[at + 1])) body.children.splice(at, 2)
        else {
          body.children.splice(at, 1)
          const before = node.children.indexOf(body) - 1
          if (isWhitespace(node.children[before])) node.children.splice(before, 1)
        }
        return
      }
      const open = body.children.some((child) => isSysmlToken(child) && child.text === '{')
      if (open) body.children.splice(0, 0, keyword('parallel'), ws(' '))
      else {
        // SysML's parallel state has a body: `state s;` becomes `state s parallel { }`.
        const semicolon = body.children.findIndex((child) => isSymbol(child, ';'))
        body.children.splice(semicolon, 1, keyword('parallel'), ws(' '), { kind: 'symbol', text: '{', offset: 0 }, ws(' '), { kind: 'symbol', text: '}', offset: 0 })
        const at = node.children.indexOf(body)
        if (!isWhitespace(node.children[at - 1])) node.children.splice(at, 0, ws(' '))
      }
    })
  }

  /**
   * Sets a part of a send or an accept as written: what it sends or accepts (`Stop()`, `sig :
   * Signal`, `after 5 [s]`), the port after `via`, whom a send sends to after `to`. Undefined takes
   * it out.
   */
  setActionPart(target: SysmlEditTarget, part: 'payload' | 'via' | 'to', text: string | undefined): void {
    const node = this.node(target)
    if (node.kind !== 'SendActionUsage' && node.kind !== 'AcceptActionUsage') throw new SysmlEditError(`This ${node.kind} has no ${part}.`)
    const send = node.kind === 'SendActionUsage'
    if (!send && part === 'to') throw new SysmlEditError('An accept has no receiver.')
    // An accept's parts are in its trigger; a send's in its header.
    const container = send ? node : node.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'Trigger')
    if (container === undefined) throw new SysmlEditError('This accept has no trigger.')
    const kinds = part === 'payload' ? ['Payload', 'TriggerValue'] : part === 'via' ? ['Via'] : ['To']
    const existing = container.children.find((child): child is SysmlNode => !isSysmlToken(child) && kinds.includes(child.kind))
    this.guard(node, () => {
      if (text === undefined) {
        if (existing !== undefined) this.removePart(container, existing)
        return
      }
      const keywordOf = send ? 'send' : 'accept'
      const snippet = part === 'payload' ? `action x ${keywordOf} ${text};` : send ? `action x send p ${part} ${text};` : `action x accept p via ${text};`
      const what = `${text} as ${part === 'payload' ? 'what it says' : `its ${part}`}`
      const parsed = this.fragment(snippet, send ? 'SendActionUsage' : 'Trigger', what)
      const fresh = parsed.children.find((child): child is SysmlNode => !isSysmlToken(child) && kinds.includes(child.kind))
      if (fresh === undefined) throw new SysmlEditError(`${what} does not read as one.`)
      if (existing !== undefined) {
        this.replace(container, existing, fresh)
        return
      }
      // After the parts before it, else after the keyword: `send p via q to r`.
      const order = ['Payload', 'TriggerValue', 'Via', 'To']
      const rank = order.indexOf(kinds[0]!)
      let after = container.children.findIndex((child) => isSysmlToken(child) && child.kind === 'keyword' && child.text === keywordOf)
      container.children.forEach((child, index) => {
        if (!isSysmlToken(child) && order.includes(child.kind) && order.indexOf(child.kind) < rank) after = index
      })
      this.insert(container, after + 1, [ws(' '), fresh])
    })
  }

  /**
   * Sets the action a perform performs, as written: `perform steer;`, and for a perform declared
   * with `action`, `perform action p : P ::> steer;`. Undefined takes it out: `perform action;`.
   */
  setPerformed(target: SysmlEditTarget, name: string | undefined): void {
    const node = this.node(target)
    if (node.kind !== 'PerformActionUsage') throw new SysmlEditError(`This ${node.kind} performs nothing.`)
    const existing = node.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'ReferenceSubsetting')
    const declared = node.children.some((child) => isSysmlToken(child) && child.kind === 'keyword' && child.text === 'action')
    if (existing !== undefined && name !== undefined && referenceTexts(existing).join(', ') === name) return
    this.guard(node, () => {
      if (name === undefined) {
        if (existing === undefined) return
        if (declared) this.removePart(node, existing)
        else node.children[node.children.indexOf(existing)] = keyword('action')
        return
      }
      const fragment = this.fragment(`part x ::> ${name};`, 'ReferenceSubsetting', `${name} as a name`)
      if (existing === undefined) {
        this.insertPart(node, 'ReferenceSubsetting', fragment, ' ')
        return
      }
      // Keeps the way it was written (`perform x`, `::>`, `references`).
      const keep = existing.children.findIndex((child) => !isSysmlToken(child))
      const from = fragment.children.findIndex((child) => !isSysmlToken(child))
      existing.children.splice(keep, existing.children.length - keep, ...fragment.children.slice(from))
      this.adopt(existing)
    })
  }

  /**
   * Adds a member, written as SysML v2 text (`satisfy R by x;`) or described, to an element's body,
   * or at the top of the file for no owner. It is indented like its siblings, or 4 spaces deeper
   * than its owner. An owner written with `;` gets a body.
   */
  addMember(owner: SysmlEditTarget | undefined, member: string | SysmlMemberDescription, place: SysmlPlace = {}): SysmlEditTarget {
    const container = owner === undefined ? this.root : this.body(this.node(owner))
    const text = typeof member === 'string' ? member : writeSysmlMember(member)
    let tree: SysmlNode
    try {
      tree = parseSysmlTree(text.replace(/\r\n|\r/g, '\n'))
    } catch (error) {
      if (error instanceof SysmlSyntaxError) throw new SysmlEditError(`The member does not read: ${error.message} In: ${text}`)
      throw error
    }
    const elements = tree.children.filter(isElement)
    if (elements.length !== 1) throw new SysmlEditError(`A member is one element, not ${elements.length}: ${text}`)
    const chunk = trimWhitespace(tree.children)
    this.insertChunk(owner === undefined ? undefined : this.node(owner), container, chunk, '', place)
    return { node: elements[0]! }
  }

  /**
   * Writes a member anew in its place, as SysML v2 text (`connect (a, b, c);`): what it says goes,
   * the notes and the space around it stay, and it stays the target it was, for the edits after.
   */
  replaceMember(target: SysmlEditTarget, member: string): void {
    const node = this.node(target)
    let tree: SysmlNode
    try {
      tree = parseSysmlTree(member.replace(/\r\n|\r/g, '\n'))
    } catch (error) {
      if (error instanceof SysmlSyntaxError) throw new SysmlEditError(`The member does not read: ${error.message} In: ${member}`)
      throw error
    }
    const elements = tree.children.filter(isElement)
    if (elements.length !== 1) throw new SysmlEditError(`A member is one element, not ${elements.length}: ${member}`)
    const fresh = elements[0]!
    node.kind = fresh.kind
    // Its lines after the first, a body's, indented from where it stands, in the text's line ends.
    node.children.splice(0, node.children.length, ...reindent(fresh.children, '', this.lineIndent(node), this.eol))
    this.adopt(node)
  }

  /**
   * Writes a member's header anew, as the header of a statement written as SysML v2 text
   * (`connection pipe connect a to b;`): its body stays, with its members as they are, the targets of
   * the edits after it, and its names found again as any (`keepNamesFound`).
   */
  replaceHeader(target: SysmlEditTarget, statement: string): void {
    const node = this.node(target)
    let tree: SysmlNode
    try {
      tree = parseSysmlTree(statement.replace(/\r\n|\r/g, '\n'))
    } catch (error) {
      if (error instanceof SysmlSyntaxError) throw new SysmlEditError(`The header does not read: ${error.message} In: ${statement}`)
      throw error
    }
    const fresh = tree.children.filter(isElement)[0]
    const [body, freshBody] = [bodyOf(node), fresh === undefined ? undefined : bodyOf(fresh)]
    if (fresh === undefined || body === undefined || freshBody === undefined) throw new SysmlEditError(`A header of one statement with a body: ${statement}`)
    this.guard(node, () => {
      node.kind = fresh.kind
      // The space before its body stays as it was; the fresh header's own goes.
      const trivia = (child: SysmlChild | undefined) => child !== undefined && isSysmlToken(child) && isTrivia(child)
      let from = node.children.indexOf(body)
      while (from > 0 && trivia(node.children[from - 1])) from--
      const header = fresh.children.slice(0, fresh.children.indexOf(freshBody))
      while (header.length > 0 && trivia(header.at(-1))) header.pop()
      const keep = node.children.slice(from)
      node.children.splice(0, node.children.length, ...header, ...keep)
      this.adopt(node)
    })
  }

  /** Takes a member out, with the notes on the lines right above it and after it on its line. Around it, no more blank lines than were on either side. */
  removeMember(target: SysmlEditTarget): void {
    this.cut(this.node(target))
  }

  /** Moves a member, with its notes, into another owner (undefined: the top of the file), indented anew. */
  moveMember(target: SysmlEditTarget, owner: SysmlEditTarget | undefined, place: SysmlPlace = {}): void {
    const node = this.node(target)
    const to = owner === undefined ? undefined : this.node(owner)
    for (let current: SysmlNode | undefined = to; current !== undefined; current = this.parents.get(current)) {
      if (current === node) throw new SysmlEditError('A member cannot move into itself.')
    }
    if (place.before !== undefined && this.node(place.before) === node) throw new SysmlEditError('A member cannot move before itself.')
    const from = this.lineIndent(node)
    const container = to === undefined ? this.root : this.body(to)
    const chunk = this.cut(node)
    this.insertChunk(to, container, chunk, from, place)
  }

  // --- the tree

  private copy(node: SysmlNode, parent: SysmlNode | undefined): SysmlNode {
    const out: SysmlNode = { kind: node.kind, children: [], offset: node.offset, end: node.end }
    if (node.element) out.element = true
    this.copies.set(node, out)
    if (parent !== undefined) this.parents.set(out, parent)
    for (const child of node.children) out.children.push(isSysmlToken(child) ? child : this.copy(child, out))
    return out
  }

  /** The node of a target in the editor's tree, which must still be in it. */
  private node(target: SysmlEditTarget): SysmlNode {
    const node = this.copies.get(target.node) ?? target.node
    for (let current = node; current !== this.root; ) {
      const parent = this.parents.get(current)
      if (parent === undefined || !parent.children.includes(current)) throw new SysmlEditError('The element is not in the text: it was taken out, or it belongs to another text.')
      current = parent
    }
    return node
  }

  /** The node of a definition or a usage: only they have a header of names, a multiplicity, modifiers and a value. */
  private declaration(target: SysmlEditTarget, what: string): SysmlNode {
    const node = this.node(target)
    const category = sysmlCategory(node.kind)
    if (category !== 'definition' && category !== 'usage') throw new SysmlEditError(`This ${node.kind} has no ${what}.`)
    return node
  }

  /** Sets the parent of every node under a node. */
  private adopt(node: SysmlNode): void {
    for (const child of node.children) {
      if (isSysmlToken(child)) continue
      this.parents.set(child, node)
      this.adopt(child)
    }
  }

  private insert(parent: SysmlNode, at: number, children: SysmlChild[]): void {
    parent.children.splice(at, 0, ...children)
    for (const child of children) {
      if (isSysmlToken(child)) continue
      this.parents.set(child, parent)
      this.adopt(child)
    }
  }

  private replace(parent: SysmlNode, old: SysmlNode, fresh: SysmlNode): void {
    parent.children[parent.children.indexOf(old)] = fresh
    this.parents.set(fresh, parent)
    this.adopt(fresh)
  }

  /** The node of a kind in a snippet of text, which the editor writes; throws `SysmlEditError` when the caller's part of it does not read. */
  private fragment(snippet: string, kind: string, what: string): SysmlNode {
    let tree: SysmlNode
    try {
      tree = parseSysmlTree(snippet)
    } catch (error) {
      if (error instanceof SysmlSyntaxError) throw new SysmlEditError(`${what} does not read: ${error.message}`)
      throw error
    }
    const found = findNode(tree, kind)
    if (found === undefined) throw new SysmlEditError(`${what} does not read as one.`)
    return found
  }

  /** Makes an edit of an element's header, and undoes it if the element no longer reads. */
  private guard(node: SysmlNode, edit: () => void): void {
    const before = [...node.children]
    const text = printSysml(node)
    edit()
    const after = printSysml(node)
    if (after === text || !reads(text) || reads(after)) return
    node.children.splice(0, node.children.length, ...before)
    throw new SysmlEditError(`The edit would leave the element unreadable: ${after}`)
  }

  // --- headers

  /** Puts a part of a header (`Typing`, `Multiplicity` …) where SysML v2 writes it, after what comes before it. */
  private insertPart(node: SysmlNode, kind: string, fragment: SysmlNode, space: string): void {
    const rank = RANK[kind]!
    const named = node.children.some((child) => !isSysmlToken(child) && child.kind === 'Identification')
    let head = !named
    let next = node.children.length
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i]!
      if (isSysmlToken(child) || RANK[child.kind] === undefined) continue
      let childRank = RANK[child.kind]!
      // Without a name, the first relationship is where the header starts: `:>> mass : Real`.
      if (head && childRank >= 1 && childRank <= 5) {
        childRank = 0
        head = false
      }
      if (childRank > rank) {
        next = i
        break
      }
    }
    const anchor = lastSignificant(node.children, next)
    const parts: SysmlChild[] = space === '' ? [fragment] : [ws(space), fragment]
    this.insert(node, anchor + 1, parts)
  }

  /** Takes a part of a header out, with the whitespace before it. */
  private removePart(node: SysmlNode, part: SysmlNode): void {
    const at = node.children.indexOf(part)
    const from = isWhitespace(node.children[at - 1]) ? at - 1 : at
    node.children.splice(from, at - from + 1)
  }

  private setPrefix(target: SysmlEditTarget, group: string[], value: string | undefined): void {
    const node = this.declaration(target, `'${group.join("', '")}'`)
    let end = 0
    let found = -1
    for (; end < node.children.length; end++) {
      const child = node.children[end]!
      if (isSysmlToken(child)) {
        if (isTrivia(child)) continue
        if (child.kind === 'keyword' && PREFIX_RANK[child.text] !== undefined) {
          if (group.includes(child.text)) found = end
          continue
        }
      }
      break
    }
    if (found >= 0 && (node.children[found] as SysmlToken).text === value) return
    this.guard(node, () => {
      if (found >= 0) {
        if (value !== undefined) node.children[found] = keyword(value)
        else node.children.splice(found, isWhitespace(node.children[found + 1]) ? 2 : 1)
        return
      }
      if (value === undefined) return
      const rank = PREFIX_RANK[value]!
      let at = end
      for (let i = 0; i < end; i++) {
        const child = node.children[i]!
        if (isSysmlToken(child) && child.kind === 'keyword' && PREFIX_RANK[child.text]! > rank) {
          at = i
          break
        }
      }
      // Before the element's own keyword: past the trivia before it, which the element does not have.
      this.insert(node, at, [keyword(value), ws(' ')])
    })
  }

  // --- members

  /** The body of an element, made `{ }` from `;` so that it takes members. */
  private body(node: SysmlNode): SysmlNode {
    const body = bodyOf(node)
    if (body === undefined) throw new SysmlEditError(`This ${node.kind} has no body to take members.`)
    return body
  }

  /** The indentation of the line an element starts on. */
  private lineIndent(node: SysmlNode): string {
    const line = this.lineBefore(node)
    return /^[ \t]*/.exec(line)![0]
  }

  /** The text of the line an element starts on, up to the element. */
  private lineBefore(node: SysmlNode): string {
    const parts: string[] = []
    let found = false
    const walk = (current: SysmlNode): boolean => {
      for (const child of current.children) {
        if (child === node) return true
        if (isSysmlToken(child)) parts.push(child.text)
        else if (walk(child)) return true
      }
      return false
    }
    found = walk(this.root)
    if (!found) return ''
    const before = parts.join('')
    const lineStart = Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r')) + 1
    return before.slice(lineStart)
  }

  private atLineStart(node: SysmlNode): boolean {
    return /^[ \t]*$/.test(this.lineBefore(node))
  }

  /** Puts members (with their notes and the whitespace between them) into a body or the top of the file. */
  private insertChunk(owner: SysmlNode | undefined, container: SysmlNode, chunk: SysmlChild[], from: string, place: SysmlPlace): void {
    const eol = this.eol
    const children = container.children
    const before = place.before === undefined ? undefined : this.node(place.before)
    if (before !== undefined && this.parents.get(before) !== container) throw new SysmlEditError('The member to go before is not a member of that owner.')
    const members = children.filter(isElement)
    const result = children.find((child) => !isSysmlToken(child) && child.kind === 'ResultExpression') as SysmlNode | undefined
    const like = place.indentAs === undefined ? undefined : this.node(place.indentAs)
    const sibling = like ?? before ?? result ?? members[members.length - 1]
    const ownerIndent = owner === undefined ? '' : this.lineIndent(owner)
    const unit = ownerIndent.includes('\t') ? '\t' : '    '
    const indent = sibling !== undefined && this.atLineStart(sibling) ? this.lineIndent(sibling) : owner === undefined ? '' : ownerIndent + unit
    const moved = reindent(chunk, from, indent, eol)
    const multiline = moved.some((child) => breaks(printSysml(child)) > 0)

    // `part def A;` becomes `part def A {` … `}`.
    if (container !== this.root && children.length === 1 && isSymbol(children[0], ';')) {
      children.splice(0, 1)
      this.insert(container, 0, [{ kind: 'symbol', text: '{', offset: 0 }, ws(eol + indent), ...moved, ws(eol + ownerIndent), { kind: 'symbol', text: '}', offset: 0 }])
      const at = owner!.children.indexOf(container)
      if (!isWhitespace(owner!.children[at - 1])) this.insert(owner!, at, [ws(' ')])
      return
    }

    const goesBefore = before ?? result
    if (goesBefore !== undefined) {
      const start = this.attachedStart(container, goesBefore)
      const lineStart = this.atLineStart(goesBefore)
      if (like !== undefined && lineStart) {
        // Its own line indented as `indentAs`; the member after it keeps its own.
        this.insert(container, start, [...moved, ws(eol + this.lineIndent(goesBefore))])
        const space = container.children[start - 1]
        if (isWhitespace(space) && breaks(space.text) > 0) container.children[start - 1] = ws(space.text.slice(0, lastBreakEnd(space.text)) + indent)
        return
      }
      this.insert(container, start, [...moved, ws(lineStart ? eol + indent : ' ')])
      return
    }

    const close = container === this.root ? children.length : children.length - 1
    let last = close - 1
    while (last >= 0 && isWhitespace(children[last])) last--
    const after = children[last + 1]
    const lastChild = children[last]
    if (lastChild === undefined) {
      // An empty text.
      children.splice(0, close, ...[])
      this.insert(container, 0, [...moved, ws(eol)])
      return
    }
    if (isSymbol(lastChild, '{')) {
      // An empty body: the member on a line of its own, the `}` on the next.
      const closing = isWhitespace(after) && breaks(after.text) > 0 ? [] : [ws(eol + ownerIndent)]
      if (isWhitespace(after) && closing.length > 0) children.splice(last + 1, 1)
      this.insert(container, last + 1, [ws(eol + indent), ...moved, ...closing])
      return
    }
    let separator = eol + indent
    if (isElement(lastChild)) {
      const start = this.attachedStart(container, lastChild)
      const space = children[start - 1]
      if (!this.atLineStart(lastChild) && !multiline) separator = ' '
      // Its blank lines, not the spaces that end a line: those belong to the line before (`{` and tabs).
      else if (isWhitespace(space) && breaks(space.text) > 0) separator = space.text.slice(0, lastBreakEnd(space.text)).replace(/[ \t]+(?=\r|\n)/g, '') + indent
      else if (container === this.root) separator = eol + eol
    } else if (isSysmlToken(lastChild) && lastChild.kind === 'note') {
      // A note on a line of its own stays with what it was about, not with the new member: a blank line between.
      const space = children[last - 1]
      if (last === 0 || (isWhitespace(space) && breaks(space.text) > 0)) separator = eol + eol + indent
    }
    this.insert(container, last + 1, [ws(separator), ...moved])
  }

  /** Where a member starts with the notes and bare comments on the lines right above it. */
  private attachedStart(container: SysmlNode, node: SysmlNode): number {
    const children = container.children
    let start = children.indexOf(node)
    for (;;) {
      const space = children[start - 1]
      const above = children[start - 2]
      if (!isWhitespace(space) || breaks(space.text) !== 1 || above === undefined) break
      const isNote = isSysmlToken(above) && above.kind === 'note'
      const isBareComment = isElement(above) && above.kind === 'Comment' && isSysmlToken(above.children[0]!) && (above.children[0] as SysmlToken).kind === 'comment'
      if (!isNote && !isBareComment) break
      const lineStart = start - 2 === 0 ? container === this.root : isWhitespace(children[start - 3]) && breaks((children[start - 3] as SysmlToken).text) > 0
      if (!lineStart) break
      start -= 2
    }
    return start
  }

  /** Takes a member out of its owner, with its notes, and gives back what was taken. */
  private cut(node: SysmlNode): SysmlChild[] {
    const container = this.parents.get(node)!
    if (container !== this.root && container.kind !== 'Body') throw new SysmlEditError(`This ${node.kind} is written inside its owner's syntax and cannot be taken out on its own.`)
    const children = container.children
    const start = this.attachedStart(container, node)
    let end = children.indexOf(node)
    // A note after it on its line is about it.
    const next = children[end + 1]
    if (isLineNote(next)) end += 1
    else if (isWhitespace(next) && breaks(next.text) === 0 && isLineNote(children[end + 2])) end += 2
    const chunk = children.slice(start, end + 1)
    const before = children[start - 1]
    const after = children[end + 1]
    const atRoot = container === this.root
    const breakBefore = isWhitespace(before) ? breaks(before.text) > 0 : before === undefined && atRoot
    const breakAfter = isWhitespace(after) ? breaks(after.text) > 0 : after === undefined && atRoot
    if (!breakAfter) {
      // Something follows on its line: the whitespace after it goes with it.
      children.splice(start, end - start + 1 + (isWhitespace(after) ? 1 : 0))
    } else if (!breakBefore) {
      children.splice(start - (isWhitespace(before) ? 1 : 0), end - start + 1 + (isWhitespace(before) ? 1 : 0))
    } else {
      // Its own lines go: the line end before them stays, and the indentation after them.
      const head = isWhitespace(before) ? before.text.slice(0, lastBreakEnd(before.text)) : ''
      const tail = isWhitespace(after) ? after.text.slice(firstBreakEnd(after.text)) : ''
      const beforeEdge = (isWhitespace(before) ? children[start - 2] : before) === undefined || isSymbol(isWhitespace(before) ? children[start - 2] : before, '{')
      const afterNext = isWhitespace(after) ? children[end + 2] : after
      const afterEdge = afterNext === undefined || isSymbol(afterNext, '}')
      const countBefore = isWhitespace(before) ? breaks(before.text) : 0
      const countAfter = isWhitespace(after) ? breaks(after.text) : 0
      const most = beforeEdge && afterEdge ? Math.min(countBefore, countAfter) : beforeEdge ? countBefore : afterEdge ? countAfter : Math.max(countBefore, countAfter)
      let merged = head + tail
      if (breaks(merged) > most) {
        const lead = merged.slice(0, merged.search(/\r|\n/))
        const indent = merged.slice(lastBreakEnd(merged))
        merged = lead + this.eol.repeat(most) + indent
      }
      const from = isWhitespace(before) ? start - 1 : start
      const to = isWhitespace(after) ? end + 1 : end
      children.splice(from, to - from + 1, ...(merged === '' ? [] : [ws(merged)]))
    }
    this.collapse(container)
    return chunk
  }

  /** A body left with nothing but whitespace becomes `;` again, as `part def A;` was before a member was added: it says the same. */
  private collapse(container: SysmlNode): void {
    if (container === this.root || container.kind !== 'Body') return
    const children = container.children
    if (!isSymbol(children[0], '{') || !isSymbol(children[children.length - 1], '}') || !children.slice(1, -1).every(isWhitespace)) return
    children.splice(0, children.length, { kind: 'symbol', text: ';', offset: 0 })
    const owner = this.parents.get(container)
    const at = owner === undefined ? -1 : owner.children.indexOf(container)
    if (owner !== undefined && at > 0 && isWhitespace(owner.children[at - 1])) owner.children.splice(at - 1, 1)
  }
}

/** For each node of a tree, the offset of its first token that is no trivia, counting the tokens as printed. */
export function firstTokenOffsets(root: SysmlNode): Map<SysmlNode, number> {
  const offsets = new Map<SysmlNode, number>()
  let offset = 0
  const open: SysmlNode[] = []
  const walk = (node: SysmlNode) => {
    open.push(node)
    for (const child of node.children) {
      if (isSysmlToken(child)) {
        if (!isTrivia(child)) {
          for (const waiting of open) offsets.set(waiting, offset)
          open.length = 0
        }
        offset += child.text.length
      } else walk(child)
    }
    const at = open.indexOf(node)
    if (at >= 0) open.splice(at, 1)
  }
  walk(root)
  return offsets
}

/** The body of an element, if it has one: its last child of kind `Body`. */
function bodyOf(node: SysmlNode): SysmlNode | undefined {
  const last = [...node.children].reverse().find((child) => !(isSysmlToken(child) && isTrivia(child)))
  return last !== undefined && !isSysmlToken(last) && last.kind === 'Body' ? last : undefined
}

/** Whether a node's own tokens (not its parts') have a keyword: `action` in `perform action p`. */
function hasKeyword(node: SysmlNode, text: string): boolean {
  return node.children.some((child) => isSysmlToken(child) && child.kind === 'keyword' && child.text === text)
}

function findNode(node: SysmlNode, kind: string): SysmlNode | undefined {
  for (const child of node.children) {
    if (isSysmlToken(child)) continue
    if (child.kind === kind) return child
    const found = findNode(child, kind)
    if (found !== undefined) return found
  }
  return undefined
}

/** The steps of a feature chain written as an expression (`a.b.c` is `(a.b).c`): each `QualifiedName`, the first one's too. */
function expressionSteps(node: SysmlNode): SysmlNode[] {
  const parts = node.children.filter((child): child is SysmlNode => !isSysmlToken(child))
  if (node.kind === 'QualifiedName') return [node]
  if (node.kind === 'FeatureReferenceExpression') return parts[0] === undefined ? [] : expressionSteps(parts[0])
  if (node.kind !== 'FeatureChainExpression' || parts.length !== 2) return []
  return [...expressionSteps(parts[0]!), parts[1]!]
}

/** The names of a relationship part as written: `A`, `~P`, `a.b`. */
function referenceTexts(part: SysmlNode): string[] {
  return part.children.filter((child): child is SysmlNode => !isSysmlToken(child)).map((child) => printSysml(child).trim())
}

function lastSignificant(children: SysmlChild[], before: number): number {
  for (let i = before - 1; i >= 0; i--) {
    const child = children[i]!
    if (!(isSysmlToken(child) && isTrivia(child))) return i
  }
  return -1
}

function trimWhitespace(children: SysmlChild[]): SysmlChild[] {
  let start = 0
  let end = children.length
  while (start < end && isWhitespace(children[start])) start++
  while (end > start && isWhitespace(children[end - 1])) end--
  return children.slice(start, end)
}

function lastBreakEnd(text: string): number {
  let end = 0
  for (const match of text.matchAll(BREAK)) end = match.index + match[0].length
  return end
}

function firstBreakEnd(text: string): number {
  const match = /\r\n|\r|\n/.exec(text)
  return match === null ? 0 : match.index + match[0].length
}

/** Moves members from one indentation to another: after each line end, `from` gives way to `to`; line ends become the text's own. */
function reindent(chunk: SysmlChild[], from: string, to: string, eol: string): SysmlChild[] {
  const move = (text: string): string =>
    text.replace(/(\r\n|\r|\n)([ \t]*)/g, (_, end: string, indent: string, offset: number, whole: string) => {
      const next = whole[offset + end.length + indent.length]
      // A blank line stays blank.
      if (next === '\n' || next === '\r') return eol
      return eol + to + (indent.startsWith(from) ? indent.slice(from.length) : indent)
    })
  const token = (child: SysmlToken): SysmlToken => {
    if (child.kind !== 'whitespace' && child.kind !== 'comment' && child.kind !== 'note') return child
    const text = move(child.text)
    return text === child.text ? child : { ...child, text }
  }
  // The nodes stay the same objects, so a moved element keeps its handle; only tokens are new.
  const inPlace = (child: SysmlChild): SysmlChild => {
    if (isSysmlToken(child)) return token(child)
    for (let i = 0; i < child.children.length; i++) child.children[i] = inPlace(child.children[i]!)
    return child
  }
  return chunk.map(inPlace)
}

function reads(text: string): boolean {
  try {
    parseSysmlTree(text)
    return true
  } catch (error) {
    if (error instanceof SysmlSyntaxError) return false
    throw error
  }
}
