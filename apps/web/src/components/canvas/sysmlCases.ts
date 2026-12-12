import type { CaseConnectionMetaclass, CaseMetaclass, OccurrenceMetaclass } from '@drillgram/model'

// What the app says of SysML v2's cases and occurrences (SysML 7/10): the library's and the form's
// names, what each is for, the name of the include in the form of a line and in the key, an actor's
// stick figure. The tables of sysmlForm.ts and export/key.ts take these in.

/** The library's and the form's names. */
export const CASE_LABEL: Readonly<Record<CaseMetaclass | OccurrenceMetaclass, string>> = {
  UseCaseDefinition: 'Use case def',
  UseCaseUsage: 'Use case',
  ActorUsage: 'Actor',
  AnalysisCaseDefinition: 'Analysis def',
  AnalysisCaseUsage: 'Analysis',
  VerificationCaseDefinition: 'Verification def',
  VerificationCaseUsage: 'Verification',
  OccurrenceDefinition: 'Occurrence def',
  OccurrenceUsage: 'Occurrence',
}

/** What each is for, in one line. */
export const CASE_ABOUT: Readonly<Record<CaseMetaclass | OccurrenceMetaclass, string>> = {
  UseCaseDefinition: 'A goal its subject meets for who uses it: its subject, its objective, who takes part inside it',
  UseCaseUsage: 'A use case of its owner, typed by a use case def; one use case includes another',
  ActorUsage: 'Who or what takes part in a case from outside: a stick figure in its case',
  AnalysisCaseDefinition: 'A kind of analysis: its subject, its objective, the result it returns',
  AnalysisCaseUsage: 'An analysis of its owner, typed by an analysis def',
  VerificationCaseDefinition: 'A kind of test: its objective verifies requirements',
  VerificationCaseUsage: 'A test of its owner, typed by a verification def; it verifies requirements',
  OccurrenceDefinition: 'A kind of thing that happens in time: its parts are the lifelines of its sequence',
  OccurrenceUsage: 'Something that happens in time, a lifeline of a sequence view',
}

/** The library "SysML" offers them after the requirements, in this order. */
export const CASE_LIBRARY = ['UseCaseDefinition', 'UseCaseUsage', 'ActorUsage', 'AnalysisCaseDefinition', 'AnalysisCaseUsage', 'VerificationCaseDefinition', 'VerificationCaseUsage', 'OccurrenceDefinition', 'OccurrenceUsage'] as const satisfies readonly (CaseMetaclass | OccurrenceMetaclass)[]

/** The name the form of a line gives the include. */
export const CASE_RELATIONSHIP_LABEL: Readonly<Record<CaseConnectionMetaclass, string>> = { Include: 'Include' }

/** What the key says it is, with the keyword on its line. */
export const CASE_RELATIONSHIP_WORDS: Readonly<Record<CaseConnectionMetaclass, string>> = { Include: 'Include «include»: to the use case it includes' }

/**
 * The frame around a case that has a subject (SysML 7/10, #99), as UML draws the frame of a use
 * case's subject: the card is the frame, square, the subject's name in its top left corner, the case
 * drawn inside it. In pixels, for the canvas (`.object-card.has-subject` in main.css), its measure
 * and the SVG alike: the room over the case for the name, and around it.
 */
export const SUBJECT_FRAME = { head: 22, pad: 8, nameX: 8, nameY: 11 } as const

/** A stick figure, as an actor is drawn over its name (SysML 7/10): its parts in a box of 24 by 32, for the canvas and the SVG alike. */
export const STICK_FIGURE = {
  width: 24,
  height: 32,
  head: { cx: 12, cy: 6, r: 5 },
  d: 'M12 11V22M3 15H21M12 22L5 31M12 22L19 31',
} as const
