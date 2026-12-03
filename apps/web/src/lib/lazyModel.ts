// The parts of the model the page loads when it needs them, not before a workspace opens (J72):
// OCL's parser and evaluator (`@drillgram/model/ocl`, on Chevrotain, UML 10/15) and the reading of
// XMI (`@drillgram/model/xmi-read`, on fast-xml-parser, #37). Each is loaded once; loading it puts
// it in place for the model (the hints' rules, `xmiFormat.parse`). The workers import them as
// written: the hints' worker the first, the import's worker the second.

let ocl: Promise<typeof import('@drillgram/model/ocl')> | undefined
let xmi: Promise<typeof import('@drillgram/model/xmi-read')> | undefined

/** OCL's parser and evaluator, in place for the model's hints once this has answered. */
export function loadOcl(): Promise<typeof import('@drillgram/model/ocl')> {
  ocl ??= import('@drillgram/model/ocl')
  return ocl
}

/** The reader of XMI, in place for `xmiFormat.parse` once this has answered. */
export function loadXmiReader(): Promise<typeof import('@drillgram/model/xmi-read')> {
  xmi ??= import('@drillgram/model/xmi-read')
  return xmi
}
