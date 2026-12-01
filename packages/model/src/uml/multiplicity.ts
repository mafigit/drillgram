// A multiplicity as UML writes it (UML 2.5.1, 7.5.4): a lower bound and an upper one, `*` for
// unlimited. `1` is one exactly, `*` any number, `0..1` at most one, `1..*` at least one. The model
// keeps the text as written (`tidyMultiplicity`): one that does not parse, or makes no sense
// (`5..2`), is kept too, for a hint to point out.

export interface Multiplicity {
  lower: number
  upper: number | '*'
}

const NUMBER = /^\d{1,9}$/

/**
 * The bounds of a multiplicity written as text: `1`, `*`, `0..1`, `1..*`, with or without the
 * brackets and spaces around them. A lower bound is a number; `5..2` parses (it makes no sense,
 * which is for a hint). `undefined` for anything else.
 */
export function parseMultiplicity(text: string): Multiplicity | undefined {
  const bare = text.trim().replace(/^\[\s*(.*?)\s*\]$/, '$1')
  const parts = bare.split('..').map((part) => part.trim())
  if (parts.length === 1) {
    const [only] = parts as [string]
    if (only === '*') return { lower: 0, upper: '*' }
    return NUMBER.test(only) ? { lower: Number(only), upper: Number(only) } : undefined
  }
  if (parts.length !== 2) return undefined
  const [lower, upper] = parts as [string, string]
  if (!NUMBER.test(lower) || !(upper === '*' || NUMBER.test(upper))) return undefined
  return { lower: Number(lower), upper: upper === '*' ? '*' : Number(upper) }
}

/** A multiplicity as UML writes it, in its shortest form: `*` for `0..*`, `1` for `1..1`. */
export function printMultiplicity({ lower, upper }: Multiplicity): string {
  if (upper === '*') return lower === 0 ? '*' : `${lower}..*`
  return lower === upper ? String(lower) : `${lower}..${upper}`
}

/** Whether a multiplicity makes sense: its lower bound not above its upper one, the upper one not 0. */
export function sensibleMultiplicity({ lower, upper }: Multiplicity): boolean {
  return upper === '*' || (upper >= lower && upper > 0)
}
