import type { SysmlFile, SysmlRead } from '@drillgram/model/sysml-text'
import { SysmlSyntaxError, readSysmlDiagram, readSysmlFiles, sysmlProblemText } from '@drillgram/model/sysml-text'
import { said } from './answer'
import type { ReadAnswer } from './answer'

/**
 * SysML v2 text read (J141), or a folder's files as one model (J150), with the other texts of the
 * workspace, where its views' filters find names too (#103). Where it does not read: "Line 3,
 * column 19: …"; what a format refuses says so.
 */
export function answerSysml(text: string | readonly SysmlFile[], context: readonly string[] = []): ReadAnswer<SysmlRead> {
  try {
    return { read: typeof text === 'string' ? readSysmlDiagram(text, { context: [...context] }) : readSysmlFiles([...text], { context: [...context] }) }
  } catch (error) {
    return sysmlError(error)
  }
}

/** An error of the SysML worker in words, as it posts it. */
export function sysmlError(error: unknown): { error: string; format?: true } {
  const format = error instanceof Error && error.name === 'DiagramFormatError'
  return { error: error instanceof SysmlSyntaxError ? sysmlProblemText(error) : said(error), ...(format && { format: true as const }) }
}
