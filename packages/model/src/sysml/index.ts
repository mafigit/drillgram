// SysML v2 as a typed layer on the box model, based on OMG SysML 2.0: see model.ts and docs/agents/sysml.md.
export * from './model'
export { isSysmlFileName, sysmlFileOrder } from './files'
export * from './interconnection'
export * from './nesting'
export * from './features'
export * from './plain'
export * from './library'
export { sysmlEndRule, sysmlMultiplicityProblem } from './hints'
export type { SysmlEndRule } from './hints'
export { installSysmlText, sysmlFormat } from './format'
export { sysmlDiagramOfView } from './view'
export { asWritten, inheritedChangeProblem, inheritedFrom, isInherited, ownEnd } from './inherited'
export * from './behaviour'
export { ALLOCATION_LINES, allocationLabel, isAllocationLine } from './allocation'
export { SYSML_VIEW_METACLASSES, canMoveSysmlView, changedSysmlView, moveSysmlView, setSysmlView, sysmlViewMetaclassProblem, sysmlViewNotation, sysmlViewProblem, sysmlViewWritten, tidySysmlView, withSysmlViewData } from './views'
export type { SysmlDiagramView, SysmlUndecided, SysmlView, SysmlViewChange, SysmlViewFiltered, SysmlViewMetaclass } from './views'
export type { AllocationLine, SysmlAllocationParts } from './allocation'
export {
  REQUIREMENT_CONNECTION_METACLASSES,
  isRequirementMetaclass,
  isSysmlRequirement,
  isSysmlRequirementKind,
  parseSysmlConstraint,
  printSysmlConstraint,
  printSysmlFrame,
  printSysmlRequirementRow,
  sysmlLineKeyword,
  tidySysmlConstraint,
} from './requirements'
export type { RequirementConnectionMetaclass, SysmlConstraint, SysmlFrame, SysmlStakeholderRow } from './requirements'
export { sysmlRequirements } from './requirementGrid'
export { CASE_CONNECTION_METACLASSES, isSysmlCase, isUseCase, isVerificationCase } from './cases'
export type { CaseConnectionMetaclass, CaseMetaclass } from './cases'
export type { OccurrenceMetaclass } from './occurrences'
export { SYSML_SEQUENCE, parseSysmlMessage, printSysmlMessage, sysmlEventMarks, sysmlLifelineEvents, sysmlLifelineEventsOf, sysmlSequencesOf } from './sequence'
export type { SysmlEventMark, SysmlMessageEvents, SysmlMessageText } from './sequence'
export type { SysmlRequirementRow } from './requirementGrid'
