import type { SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'
import type { Relationship } from '../../diagram/model'

// Allocations read into lines (SysML 8/10, #100): what the import (`import.ts`) and the export's
// comparison (`exportAllocation.ts`) read alike.
//
// - `allocate a to b;`, `allocation x : T allocate a to b;` and one with nested allocations in its
//   body, `allocate a to b { allocate a.p to b.q; }`, is a line from a to b, with its name as the
//   label and its type as written, and a line for each nested one. An end that names a feature
//   past a box (`a.p.rate`, where `rate` is no box) runs to the innermost box of the chain and keeps
//   the chain as written. It stays text when an end is no box, when it is written with named ends
//   (`allocate (l ::> a, p ::> b)`), says more in its header (a short name, a multiplicity, a
//   value, a modifier) or holds anything but allocations that are lines.
// - `allocation def LogicalToPhysical { end logical : L; end physical : P; }` is a line from L to
//   P, the names of its ends kept, when its body is those two ends alone, each typed by a box; an
//   end may have no name (`end : L;`).

/**
 * The id of the box an element of the text is, as the reader knows it: undefined for no box. The
 * export's comparison gives the box's id now, or another text for a box gone.
 */
export type SysmlBoxOf = (element: SysmlTextElement) => string | undefined

/** Whether an element says nothing in its header but what a line of allocation keeps. */
function plainHeader(element: SysmlTextElement): boolean {
  const { modifiers } = element
  return (
    element.shortName === undefined &&
    element.visibility === undefined &&
    element.membership === undefined &&
    element.multiplicity === undefined &&
    element.value === undefined &&
    !element.afterThen &&
    !Object.entries(modifiers).some(([, value]) => value === true) &&
    modifiers.direction === undefined &&
    modifiers.portion === undefined
  )
}

/** The box an end runs to: the innermost box of its chain, and the chain as written when it goes on past that box. */
function endOf(document: SysmlTextDocument, reference: SysmlTextReference, boxOf: SysmlBoxOf): { box: string; chain?: string } | undefined {
  const steps = document.stepsTo(reference, (one) => boxOf(one) !== undefined)
  for (let at = steps.length - 1; at >= 0; at--) {
    const step = steps[at]
    const box = step === undefined ? undefined : boxOf(step)
    if (box === undefined) continue
    return at === steps.length - 1 ? { box } : { box, chain: reference.text }
  }
  return undefined
}

/** The lines an allocation usage draws: its own and those of the allocations nested in it; undefined when it is no line. */
function usageLines(element: SysmlTextElement, document: SysmlTextDocument, boxOf: SysmlBoxOf): Relationship[] | undefined {
  if (element.metaclass !== 'AllocationUsage' || !plainHeader(element)) return undefined
  // Named or n-ary ends: `allocate (l ::> a, p ::> b)`.
  if (/\ballocate\s*\(/.test(element.text)) return undefined
  const ends = element.references.filter((reference) => reference.role === 'end')
  const typing = element.references.filter((reference) => reference.role === 'typing')
  if (ends.length !== 2 || typing.length > 1 || ends.length + typing.length !== element.references.length || typing.some((reference) => reference.conjugated)) return undefined
  const [source, target] = ends.map((end) => endOf(document, end, boxOf))
  if (source === undefined || target === undefined) return undefined
  const nested: Relationship[] = []
  for (const member of element.members) {
    const lines = usageLines(member, document, boxOf)
    if (lines === undefined) return undefined
    nested.push(...lines)
  }
  const own: Relationship = {
    from: source.box,
    to: target.box,
    ...(element.name !== undefined && { label: element.name }),
    sysml: {
      metaclass: 'AllocationUsage',
      ...(source.chain !== undefined && { sourceChain: source.chain }),
      ...(target.chain !== undefined && { targetChain: target.chain }),
      ...(typing[0] !== undefined && { type: typing[0].text }),
    },
  }
  return [own, ...nested]
}

/** The line an allocation def draws between the types of its two ends; undefined when it is no line. */
function definitionLine(element: SysmlTextElement, document: SysmlTextDocument, boxOf: SysmlBoxOf): Relationship | undefined {
  if (element.metaclass !== 'AllocationDefinition' || !plainHeader(element) || element.name === undefined || element.references.length > 0 || element.members.length !== 2) return undefined
  const ends = element.members.map((end) => {
    const { modifiers } = end
    const plain =
      end.metaclass === 'ReferenceUsage' &&
      modifiers.isEnd &&
      end.shortName === undefined &&
      end.members.length === 0 &&
      end.multiplicity === undefined &&
      end.value === undefined &&
      end.visibility === undefined &&
      end.references.length === 1 &&
      end.references[0]!.role === 'typing' &&
      !end.references[0]!.conjugated &&
      !Object.entries(modifiers).some(([key, value]) => value === true && key !== 'isEnd') &&
      modifiers.direction === undefined
    if (!plain) return undefined
    const type = document.resolve(end.references[0]!)
    const box = type === undefined ? undefined : boxOf(type)
    return box === undefined ? undefined : { box, name: end.name }
  })
  const [source, target] = ends
  if (source === undefined || target === undefined) return undefined
  // An end of no name (`end : L;`) redefines Allocation's `source` or `target` by its place: the line names none.
  const sysml = { metaclass: 'AllocationDefinition' as const, ...(source.name !== undefined && { sourceEnd: source.name }), ...(target.name !== undefined && { targetEnd: target.name }) }
  return { from: source.box, to: target.box, label: element.name, sysml }
}

/**
 * The lines an allocation statement of the text draws, in the order of the text: an allocation
 * usage's and those nested in it, or an allocation def's. Undefined for what is no line: kept text.
 */
export function readAllocation(element: SysmlTextElement, document: SysmlTextDocument, boxOf: SysmlBoxOf): Relationship[] | undefined {
  if (element.metaclass === 'AllocationUsage') return usageLines(element, document, boxOf)
  const line = definitionLine(element, document, boxOf)
  return line === undefined ? undefined : [line]
}

/** Whether an element is a statement of allocation: an allocation usage or definition. */
export function isAllocationStatement(element: SysmlTextElement): boolean {
  return element.metaclass === 'AllocationUsage' || element.metaclass === 'AllocationDefinition'
}
