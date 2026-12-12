import type { RequirementConnectionMetaclass } from '@drillgram/model'

// What the app says of SysML v2's requirements and constraints (SysML 5/10): the library's and the
// form's names, what each is for, the names of their lines in the form of a line and in the key.
// The tables of sysmlForm.ts and export/key.ts take these in.

/** The library's and the form's names. */
export const REQUIREMENT_LABEL = {
  RequirementDefinition: 'Requirement def',
  RequirementUsage: 'Requirement',
  ConstraintDefinition: 'Constraint def',
  ConstraintUsage: 'Constraint',
  ConcernDefinition: 'Concern def',
  ConcernUsage: 'Concern',
  ViewpointDefinition: 'Viewpoint def',
  ViewpointUsage: 'Viewpoint',
} as const

/** What each is for, in one line. */
export const REQUIREMENT_ABOUT = {
  RequirementDefinition: 'A kind of requirement: its id, its text, its subject and the constraints it requires',
  RequirementUsage: 'A requirement with its id and text; requirements nest in requirements',
  ConstraintDefinition: 'A kind of condition: a Boolean expression, { mass <= 2000 }',
  ConstraintUsage: 'A condition of its owner, typed by a constraint def',
  ConcernDefinition: 'A kind of concern: what its stakeholders care about',
  ConcernUsage: 'A concern of some stakeholders, typed by a concern def',
  ViewpointDefinition: 'A kind of viewpoint: its stakeholders and the concerns it frames',
  ViewpointUsage: 'What a view must show: its stakeholders and the concerns it frames',
} as const

/** The library "SysML" offers them after the general view's shapes, in this order. */
export const REQUIREMENT_LIBRARY = ['RequirementDefinition', 'RequirementUsage', 'ConstraintDefinition', 'ConstraintUsage', 'ConcernDefinition', 'ConcernUsage', 'ViewpointDefinition', 'ViewpointUsage'] as const

/** The names the form of a line gives each. */
export const REQUIREMENT_RELATIONSHIP_LABEL: Readonly<Record<RequirementConnectionMetaclass, string>> = {
  Satisfy: 'Satisfy',
  Verify: 'Verify',
  Derivation: 'Derivation',
  Refinement: 'Refinement',
  Require: 'Require',
  Assume: 'Assume',
}

/** What the key says each is, with the keyword on its line. */
export const REQUIREMENT_RELATIONSHIP_WORDS: Readonly<Record<RequirementConnectionMetaclass, string>> = {
  Satisfy: 'Satisfy «satisfy»: to the requirement it satisfies',
  Verify: 'Verify «verify»: to the requirement it verifies',
  Derivation: 'Derivation «derivation»: from the derived requirement to the original',
  Refinement: 'Refinement «refinement»: to what it refines',
  Require: 'Require «require»: to the requirement it requires',
  Assume: 'Assume «assume»: to the requirement it assumes',
}
