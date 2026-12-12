// SysML v2 as a typed layer on the box model, based on OMG SysML 2.0: see model.ts and docs/agents/sysml.md.
export * from './model'
export * from './interconnection'
export * from './features'
export * from './plain'
export * from './library'
export { sysmlEndRule, sysmlMultiplicityProblem } from './hints'
export type { SysmlEndRule } from './hints'
export { installSysmlText, sysmlFormat } from './format'
export { sysmlDiagramOfView } from './view'
export * from './behaviour'
export {
  REQUIREMENT_CONNECTION_METACLASSES,
  isRequirementMetaclass,
  isSysmlRequirement,
  parseSysmlConstraint,
  printSysmlConstraint,
  sysmlLineKeyword,
  tidySysmlConstraint,
} from './requirements'
export type { RequirementConnectionMetaclass, SysmlConstraint } from './requirements'
export { sysmlRequirements } from './requirementGrid'
export type { SysmlRequirementRow } from './requirementGrid'
