// Occurrences of SysML v2 (SysML 7/10), based on OMG SysML 2.0: an occurrence definition and an
// occurrence usage, the owners and lifelines of a sequence view (`sequence.ts`) beside parts, which
// are occurrences too. The lists and tables of `model.ts` take these in with one line each; nothing
// here imports a value, so that either file may be read first. An event occurrence (`event
// occurrence turnKey;`) is no box: a message starts or ends at it on its lifeline, and it stays text.

/** The definition of occurrences, drawn with square corners. */
export const OCCURRENCE_DEFINITIONS = ['OccurrenceDefinition'] as const
/** The usage of occurrences, drawn with rounded corners. */
export const OCCURRENCE_USAGES = ['OccurrenceUsage'] as const
export type OccurrenceMetaclass = (typeof OCCURRENCE_DEFINITIONS)[number] | (typeof OCCURRENCE_USAGES)[number]

/** The keyword SysML v2 writes for each, in the text and in guillemets on the card. */
export const OCCURRENCE_KEYWORD: Readonly<Record<OccurrenceMetaclass, string>> = {
  OccurrenceDefinition: 'occurrence def',
  OccurrenceUsage: 'occurrence',
}

/** The parts each keeps, for `SYSML_ELEMENT_PARTS`: an item's. */
export const OCCURRENCE_PARTS = {
  OccurrenceDefinition: ['isAbstract', 'shortName', 'doc', 'attributes', 'origin', 'unmapped'],
  OccurrenceUsage: ['isAbstract', 'shortName', 'type', 'multiplicity', 'direction', 'doc', 'attributes', 'origin', 'unmapped'],
} as const
