// `@drillgram/model/sysml-text`: SysML v2's textual notation, read into a lossless tree (SysML 2/10).
// Apart from the model's index, so the page opens a workspace without the parser; the import reads
// a file off the main thread.

export { KERML_KEYWORDS, lexSysml, SYSML_KEYWORDS } from './lexer'
export { SysmlSyntaxError, sysmlProblemText, lineColumn } from './errors'
export {
  childNodes,
  childTokens,
  commentBody,
  isSysmlToken,
  isTrivia,
  nameValue,
  printSysml,
  stringValue,
  sysmlSpan,
  sysmlTokens,
} from './cst'
export type { SysmlChild, SysmlNode, SysmlSpan, SysmlToken, SysmlTokenKind } from './cst'
export { parseSysmlTree } from './parser'
export type { SysmlLanguage } from './parser'
export { isElementNode, parseSysml, sysmlCategory, SysmlTextDocument, tryParseSysml } from './document'
export type {
  SysmlParseOptions,
  SysmlTextAnnotation,
  SysmlTextCategory,
  SysmlTextElement,
  SysmlTextImport,
  SysmlTextModifiers,
  SysmlTextMultiplicity,
  SysmlTextReference,
  SysmlTextReferenceRole,
  SysmlTextValue,
} from './document'

// Writing (SysML 3/10): edits on a parsed text, fresh text from a description, the layout annotation.
export { SysmlEditError, SysmlTextEditor } from './editor'
export type { SysmlDirection, SysmlEditRole, SysmlEditTarget, SysmlPlace } from './editor'
export {
  SYSML_WRITTEN_KEYWORDS,
  sysmlComment,
  sysmlHeader,
  sysmlMultiplicity,
  sysmlName,
  sysmlQualifiedName,
  sysmlStatement,
  sysmlString,
  writeSysml,
  writeSysmlMember,
} from './writer'
export type {
  SysmlElementDescription,
  SysmlMemberDescription,
  SysmlRelationshipDescription,
  SysmlTextMemberDescription,
  SysmlWriteOptions,
  SysmlWrittenMetaclass,
} from './writer'
export { readSysmlMembers } from './reader'
export {
  isSysmlLayoutPackage,
  readSysmlLayout,
  removeSysmlLayout,
  SYSML_LAYOUT_DEFINITION,
  SYSML_LAYOUT_PACKAGE,
  sysmlLayoutMember,
  sysmlLayoutText,
  writeSysmlLayout,
} from './layout'
export type { SysmlBoxPlace, SysmlViewLayout } from './layout'

// Reading into boxes (SysML 2/10): the import.
export { readSysmlDiagram, SYSML_SOURCE_ID } from './import'
export type { SysmlReadPlace, SysmlRead } from './import'
