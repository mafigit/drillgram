import { installOclRuntime } from './uml/oclRuntime'
import { constraintHints, stereotypeHints } from './uml/oclHints'

// `@drillgram/model/ocl`: OCL's parser (on Chevrotain) and evaluator (UML 10/15), apart from the
// model's index so that the page opens a workspace without them (J72). Importing it puts them in
// place for the model's hints (uml/oclRuntime.ts): the hints' worker does at its start, the page
// before it checks a constraint (apps/web `lib/lazyModel.ts`), the model's tests in their setup.

export * from './uml/ocl'
export * from './uml/oclEvaluate'
export * from './uml/oclModel'
export * from './uml/oclCheck'
export * from './uml/oclHints'

installOclRuntime({ constraintHints, stereotypeHints })
