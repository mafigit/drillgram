import { installXmiReader } from './diagram/xmi'
import { readXmiDiagram } from './uml/xmiRead'

// `@drillgram/model/xmi-read`: reading XMI (#37, on fast-xml-parser), apart from the model's index
// so that the page opens a workspace without it (J72). Importing it puts the reader in place for
// `xmiFormat.parse`: the import's worker does at its start, the page before it reads XMI itself
// (apps/web `lib/lazyModel.ts`), the model's tests in their setup.

export * from './uml/xmiDom'
export * from './uml/xmiRead'

installXmiReader((text) => readXmiDiagram(text).diagram)
