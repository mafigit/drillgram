import { sysmlEndRule } from './hints'
import { isSysmlRequirementKind } from './requirements'
import type { HintRule } from '../diagram/hints'

// SysML's hints about requirements (SysML 5/10), with the hook the hints left for this slice
// (`sysmlEndRule`): a satisfy or a verify ends at a requirement, a derivation runs between two.
// Said, never refused.

const isRequirement = (object: { sysml: { metaclass: string } }) => isSysmlRequirementKind(object.sysml.metaclass)

/** A satisfy or a verify that ends at no requirement: "Satisfy 'engine' to 'vehicle' ends at Part 'vehicle', which is no requirement: …". */
const satisfyOrVerifyEnd: HintRule = (ws) => [
  ...sysmlEndRule({ rule: 'sysml.requirement-end', metaclasses: ['Satisfy'], end: 'to', accepts: isRequirement, wanted: 'requirement', why: "SysML's satisfy ends at a requirement" })(ws),
  ...sysmlEndRule({ rule: 'sysml.requirement-end', metaclasses: ['Verify'], end: 'to', accepts: isRequirement, wanted: 'requirement', why: "SysML's verify ends at a requirement" })(ws),
]

/** A derivation that starts or ends at no requirement. */
const derivationEnd: HintRule = sysmlEndRule({
  rule: 'sysml.requirement-end',
  metaclasses: ['Derivation'],
  end: 'both',
  accepts: isRequirement,
  wanted: 'requirement',
  why: 'SysML derives a requirement from a requirement',
})

/** The rules of requirements, listed in `SYSML_RULES.rules`. */
export const REQUIREMENT_RULES: readonly HintRule[] = [satisfyOrVerifyEnd, derivationEnd]
