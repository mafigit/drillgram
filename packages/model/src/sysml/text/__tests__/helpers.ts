import { expect } from 'vitest'
import { isSysmlToken, parseSysml, SysmlSyntaxError, sysmlProblemText } from '../index'
import type { SysmlNode, SysmlTextDocument, SysmlTextElement } from '../index'

// What the tests of the SysML v2 parser share: every text they read must print back as it was.

/** Reads a text, and expects the tree to print it back byte for byte. */
export function read(text: string): SysmlTextDocument {
  let document: SysmlTextDocument
  try {
    document = parseSysml(text)
  } catch (error) {
    if (error instanceof SysmlSyntaxError) throw new Error(sysmlProblemText(error))
    throw error
  }
  expect(document.print()).toBe(text)
  return document
}

/** The error of a text that must not read. */
export function failure(text: string): SysmlSyntaxError {
  try {
    parseSysml(text)
  } catch (error) {
    if (error instanceof SysmlSyntaxError) return error
    throw error
  }
  throw new Error(`${text} was read`)
}

/** The element of a qualified name, which must be there. */
export function element(document: SysmlTextDocument, qualifiedName: string): SysmlTextElement {
  const found = document.find(qualifiedName)
  if (found === undefined) throw new Error(`no ${qualifiedName}`)
  return found
}

/** `metaclass name` of every element, in the order of the text, nested ones indented. */
export function outline(document: SysmlTextDocument): string[] {
  const depth = (element: SysmlTextElement): number => (element.owner === undefined ? 0 : depth(element.owner) + 1)
  return document.all().map((element) => `${'  '.repeat(depth(element))}${element.metaclass}${element.name === undefined ? '' : ` ${element.name}`}`)
}

/** The references of an element as `role text`. */
export function references(element: SysmlTextElement): string[] {
  return element.references.map((reference) => `${reference.role} ${reference.text}`)
}

/** Every node of a kind under a node, in the order of the text. */
export function nodes(root: SysmlNode, kind: string): SysmlNode[] {
  const found: SysmlNode[] = []
  const walk = (node: SysmlNode) => {
    if (node.kind === kind) found.push(node)
    for (const child of node.children) if (!isSysmlToken(child)) walk(child)
  }
  walk(root)
  return found
}

/**
 * An expression as a term: `(+ 1 (* 2 3))`, so a test sees how it groups. Names and literals are
 * themselves; other expressions are their kind and their parts.
 */
export function term(node: SysmlNode): string {
  const parts: string[] = []
  for (const child of node.children) {
    if (isSysmlToken(child)) {
      if (child.kind === 'whitespace' || child.kind === 'note') continue
      parts.push(child.text)
    } else parts.push(term(child))
  }
  switch (node.kind) {
    case 'LiteralExpression':
    case 'QualifiedName':
      return parts.join('')
    case 'FeatureReferenceExpression':
      return parts[0]!
    case 'OperatorExpression':
      if (parts.length === 2) return `(${parts[0]} ${parts[1]})`
      return `(${parts[1]} ${parts[0]} ${parts.slice(2).join(' ')})`
    case 'ClassificationExpression':
    case 'MetaclassificationExpression':
      if (parts.length === 2) return `(${parts[0]} ${parts[1]})`
      return `(${parts[1]} ${parts[0]} ${parts[2]})`
    default:
      return `(${node.kind.replace(/Expression$/, '')} ${parts.join(' ')})`
  }
}

/** The term of the value of `attribute x = …;`. */
export function valueTerm(expression: string): string {
  const document = read(`attribute x = ${expression};`)
  const value = document.elements[0]!.value
  if (value === undefined) throw new Error('no value')
  return term(value.expression)
}
