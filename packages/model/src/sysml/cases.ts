import type { SysmlFeature } from './model'

// Cases of SysML v2 (SysML 7/10), based on OMG SysML 2.0: use cases, analysis cases and
// verification cases, each a definition or a usage, and the actors of a case; their parts, their
// line (an include) and how the card says them. The lists and tables of `model.ts` take these in
// with one line each; nothing here imports a value of `model.ts`, so that either file may be read
// first. Our own code, from the specification's grammar and notation clauses.
//
// - A case keeps its subject (`subject vehicle : Vehicle`, the part requirements keep too) and its
//   objective: the doc of `objective { doc /* … */ }`, which the card shows in a compartment. A
//   verification case's objective verifies requirements: those are lines (`Verify`), not text. Its
//   subject is drawn as a frame around the case, named as SysML writes it (`vehicle : Vehicle`), as
//   UML draws the subject of its use cases (#99); a requirement's subject stays a compartment.
// - An actor (`actor driver : Driver`) is a part usage that its case owns as an actor: a box inside
//   its case, drawn as a stick figure. SysML's grammar calls it an `ActorUsage`; its metaclass is a
//   part usage's, which a box of ours says as `ActorUsage` to keep where it stands.
// - The concerns and frames of a case's objective (a requirement, where SysML 2.0 takes them) are rows
//   of the case, in the compartments a requirement has for them. A stakeholder is none: it is a
//   parameter, which an objective may not have before its subject.
// - An analysis case's result (`return economy : Real;`) stays text, kept on its box.

/** The definitions of cases, drawn with square corners. */
export const CASE_DEFINITIONS = ['UseCaseDefinition', 'AnalysisCaseDefinition', 'VerificationCaseDefinition'] as const
/** The usages of cases, and an actor; drawn with rounded corners. */
export const CASE_USAGES = ['UseCaseUsage', 'AnalysisCaseUsage', 'VerificationCaseUsage', 'ActorUsage'] as const
export type CaseMetaclass = (typeof CASE_DEFINITIONS)[number] | (typeof CASE_USAGES)[number]

const CASES: readonly unknown[] = ['UseCaseDefinition', 'UseCaseUsage', 'AnalysisCaseDefinition', 'AnalysisCaseUsage', 'VerificationCaseDefinition', 'VerificationCaseUsage']

/** Whether a box of this metaclass is a case (a use case, an analysis or a verification case), a definition or a usage; an actor is none. */
export const isSysmlCase = (metaclass: unknown): boolean => CASES.includes(metaclass)
/** Whether a box of this metaclass is a verification case: a verify from it is its objective's. */
export const isVerificationCase = (metaclass: unknown): boolean => metaclass === 'VerificationCaseDefinition' || metaclass === 'VerificationCaseUsage'
/** Whether a box of this metaclass is a use case: an include goes from one. */
export const isUseCase = (metaclass: unknown): boolean => metaclass === 'UseCaseDefinition' || metaclass === 'UseCaseUsage'

/** The keyword SysML v2 writes for each, in the text and in guillemets on the card. */
export const CASE_KEYWORD: Readonly<Record<CaseMetaclass, string>> = {
  UseCaseDefinition: 'use case def',
  UseCaseUsage: 'use case',
  AnalysisCaseDefinition: 'analysis def',
  AnalysisCaseUsage: 'analysis',
  VerificationCaseDefinition: 'verification def',
  VerificationCaseUsage: 'verification',
  ActorUsage: 'actor',
}

/** The parts of `SysmlElement` that cases bring (the subject is the requirements'). */
export interface SysmlCaseParts {
  /** Of a case: what it is for, the doc of its `objective`, as written, over lines if so. */
  objective?: string
}

// Its objective's concerns and frames too: SysML 2.0 takes them in a requirement's body, the objective's. Not
// stakeholders: a stakeholder is a parameter, and the pilot refuses one in an objective, whose subject must
// be its first ("Subject must be first parameter").
const CASE = ['isAbstract', 'shortName', 'doc', 'attributes', 'origin', 'unmapped', 'subject', 'objective', 'concerns', 'frames'] as const
const USED = ['type', 'multiplicity'] as const

/** The parts each keeps, for `SYSML_ELEMENT_PARTS`. An actor keeps what a part usage of no ports does, but `abstract`, which SysML does not write before `actor`. */
export const CASE_PARTS = {
  UseCaseDefinition: CASE,
  UseCaseUsage: [...CASE, ...USED],
  AnalysisCaseDefinition: CASE,
  AnalysisCaseUsage: [...CASE, ...USED],
  VerificationCaseDefinition: CASE,
  VerificationCaseUsage: [...CASE, ...USED],
  ActorUsage: ['shortName', 'type', 'multiplicity', 'doc', 'attributes', 'origin', 'unmapped'],
} as const

/** What a box says it has when it has one of these parts its metaclass has not, after "only a …". */
export const CASE_PART_SAID = { objective: 'has an objective' } as const

/** The line of cases: an include, from the use case that includes to the one included (`include use case`). */
export const CASE_CONNECTION_METACLASSES = ['Include'] as const
export type CaseConnectionMetaclass = (typeof CASE_CONNECTION_METACLASSES)[number]

/** Their parts, for `SYSML_CONNECTION_PARTS`: none. */
export const CASE_CONNECTION_PARTS: Readonly<Record<CaseConnectionMetaclass, readonly []>> = { Include: [] }

/** The keyword each says on its line, as the graphical notation writes `«include»`. */
export const CASE_LINE_KEYWORD: Readonly<Record<CaseConnectionMetaclass, string>> = { Include: '«include»' }

/** What is wrong with the form of the parts of cases on a box's SysML data; nothing when they are well formed. */
export function casePartsProblem(sysml: Record<string, unknown>): string | undefined {
  if (sysml.objective !== undefined && (typeof sysml.objective !== 'string' || sysml.objective.trim() === '')) return 'its objective is empty'
  return undefined
}

/** An objective as kept: trimmed, its lines kept; none when empty. */
export function tidySysmlObjective(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\r\n?/g, '\n').trim()
  return trimmed === '' ? undefined : trimmed
}

/**
 * The compartments a case shows besides its attributes: its objective, after them. Its subject is
 * no compartment: it is the frame around the case (`sysmlSubjectFrame` in features.ts), as UML draws
 * a use case's subject.
 */
export function caseCompartments(sysml: SysmlCaseParts & { metaclass: string }): { before: { name: string; rows: string[] }[]; after: { name: string; rows: string[] }[] } {
  if (!isSysmlCase(sysml.metaclass)) return { before: [], after: [] }
  return { before: [], after: sysml.objective !== undefined ? [{ name: 'objective', rows: [sysml.objective] }] : [] }
}

/** The subject of a case, which its frame says: none for what is no case, or a case of no subject. */
export function framedSubject(sysml: { metaclass: string; subject?: SysmlFeature }): SysmlFeature | undefined {
  return isSysmlCase(sysml.metaclass) ? sysml.subject : undefined
}
