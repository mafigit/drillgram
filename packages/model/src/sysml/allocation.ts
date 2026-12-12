// SysML v2's allocations (issue "SysML 8/10"), based on OMG SysML 2.0: an allocation usage
// (`allocate logical to physical`, `allocation a : LogicalToPhysical allocate x.y to z;`) and an
// allocation definition (`allocation def LogicalToPhysical { end logical : L; end physical : P; }`),
// each a line with its keyword, «allocate» or «allocation def», between any boxes, on any view.
// The lists and tables of `model.ts` take what is here by one line each. Only types are imported
// from `model.ts`: it imports this file's values.
//
// - An allocation usage runs from what is allocated to what it is allocated to. Its name is the
//   line's label; it keeps its type as written (`type`) and an end that names a feature beyond the
//   innermost box of its chain as written (`sourceChain`, `targetChain`: `logical.sensing.rate`).
// - An allocation definition runs from the definition its first end is typed by to the one its
//   second end is typed by; its name is the line's label, the names of its ends are kept
//   (`sourceEnd`, `targetEnd`).
//
// Our own code, written from the specification's grammar and notation clauses (docs/agents/sysml.md).

/** The lines of allocation: a usage and a definition. */
export const ALLOCATION_LINES = ['AllocationUsage', 'AllocationDefinition'] as const
export type AllocationLine = (typeof ALLOCATION_LINES)[number]

/** What a line of allocation says beyond its metaclass. Its name is the line's label. */
export interface SysmlAllocationParts {
  /** Of a usage: its first end as written, where it goes on past the box the line runs from: `logical.sensing.rate`. */
  sourceChain?: string
  /** Of a usage: its second end as written, the same way. */
  targetChain?: string
  /** Of a usage: the allocation definition it is typed by, as written. */
  type?: string
  /** Of a definition: the name of its first end, `logical`. */
  sourceEnd?: string
  /** Of a definition: the name of its second end, `physical`. */
  targetEnd?: string
}

type Part = keyof SysmlAllocationParts

/** The parts each line keeps, rows of `SYSML_CONNECTION_PARTS`. */
export const ALLOCATION_CONNECTION_PARTS = {
  AllocationUsage: ['sourceChain', 'targetChain', 'type'],
  AllocationDefinition: ['sourceEnd', 'targetEnd'],
} as const satisfies Record<AllocationLine, readonly Part[]>

/** The keyword each says on its line, as the graphical notation writes it. */
export const ALLOCATION_LINE_KEYWORD: Readonly<Record<AllocationLine, string>> = {
  AllocationUsage: '«allocate»',
  AllocationDefinition: '«allocation def»',
}

export function isAllocationLine(metaclass: unknown): metaclass is AllocationLine {
  return metaclass === 'AllocationUsage' || metaclass === 'AllocationDefinition'
}

const PART_SAID: Readonly<Record<Part, [owner: string, said: string]>> = {
  sourceChain: ['an allocation', 'has a source chain'],
  targetChain: ['an allocation', 'has a target chain'],
  type: ['an allocation', 'has a type'],
  sourceEnd: ['an allocation definition', 'has a source end'],
  targetEnd: ['an allocation definition', 'has a target end'],
}

/** The parts only a line of allocation has: those another slice's lines may have too (a chain, a type) are theirs to check. */
const OWN_PARTS: readonly Part[] = ['sourceEnd', 'targetEnd']

const partsOf = (metaclass: unknown): readonly Part[] => (isAllocationLine(metaclass) ? ALLOCATION_CONNECTION_PARTS[metaclass] : [])
const said = (value: unknown) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value)

/**
 * What is wrong with the parts of a line of allocation, in words; nothing when they are well
 * formed. Only their form. On a line of another metaclass only the parts no other line has.
 */
export function allocationPartsProblem(sysml: Record<string, unknown>): string | undefined {
  const mine = isAllocationLine(sysml.metaclass)
  for (const part of Object.keys(PART_SAID) as Part[]) {
    if (sysml[part] === undefined || (!mine && !OWN_PARTS.includes(part))) continue
    if (!partsOf(sysml.metaclass).includes(part)) return `only ${PART_SAID[part][0]} ${PART_SAID[part][1]}`
    if (!said(sysml[part])) return `its ${part} is empty`
  }
  return undefined
}

/** A line's parts of allocation as the model keeps them: trimmed texts on one line, none empty, only those its metaclass has. */
export function tidyAllocationParts(value: Record<string, unknown>): SysmlAllocationParts {
  const kept: SysmlAllocationParts = {}
  for (const part of partsOf(value.metaclass)) {
    const given = value[part]
    if (typeof given !== 'string') continue
    const trimmed = given.replace(/\s*[\r\n]+\s*/g, ' ').trim()
    if (trimmed !== '') kept[part] = trimmed
  }
  return kept
}

/**
 * What an allocation usage says on its line after «allocate»: its name and the allocation def it is
 * typed by, `torque : LogicalToPhysical`, as an interconnection line says its type
 * (`interconnectionLabel`). Undefined for another line, and for one that says neither.
 */
export function allocationLabel(label: string | undefined, sysml: ({ metaclass: string } & SysmlAllocationParts) | undefined): string | undefined {
  if (sysml?.metaclass !== 'AllocationUsage') return undefined
  const words = [label, sysml.type !== undefined ? `: ${sysml.type}` : undefined].filter((word) => word !== undefined && word !== '')
  return words.length > 0 ? words.join(' ') : undefined
}
