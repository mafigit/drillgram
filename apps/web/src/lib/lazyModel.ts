import { OCL_RULES, checkWorkspace } from '@drillgram/model'
import type { Hint, Workspace } from '@drillgram/model'

// The parts of the model loaded when they are needed, not before a workspace opens (J72): OCL's
// parser and evaluator (`@drillgram/model/ocl`, on Chevrotain, UML 10/15) and the reading of XMI
// (`@drillgram/model/xmi-read`, on fast-xml-parser, #37). Each is loaded once; loading it puts it
// in place for the model (the hints' rules, `xmiFormat.parse`). The hints' worker loads OCL as the
// page does, for a workspace with a constraint (`checkHints`); the import's worker imports the
// reader as written.

let ocl: Promise<typeof import('@drillgram/model/ocl')> | undefined
let xmi: Promise<typeof import('@drillgram/model/xmi-read')> | undefined

/** OCL's parser and evaluator, in place for the model's hints once this has answered. */
export function loadOcl(): Promise<typeof import('@drillgram/model/ocl')> {
  ocl ??= import('@drillgram/model/ocl')
  return ocl
}

/** The hints of a workspace (J87): with OCL's, its parser and evaluator loaded first, for one that has a constraint. */
export async function checkHints(workspace: Workspace): Promise<Hint[]> {
  if (OCL_RULES.inUse?.(workspace)) await loadOcl()
  return checkWorkspace(workspace)
}

/** The reader of XMI, in place for `xmiFormat.parse` once this has answered. */
export function loadXmiReader(): Promise<typeof import('@drillgram/model/xmi-read')> {
  xmi ??= import('@drillgram/model/xmi-read')
  return xmi
}
