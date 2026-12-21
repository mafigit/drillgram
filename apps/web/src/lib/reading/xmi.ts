import { DiagramFormatError } from '@drillgram/model'
import type { XmiRead } from '@drillgram/model'
// The reader is an entry of the model of its own: the page opens without it (J72).
import { readXmiDiagram } from '@drillgram/model/xmi-read'
import { said } from './answer'
import type { ReadAnswer } from './answer'

/** XMI read (#37, J114); where it does not read, the line it stops at. `interaction`: the file's interaction, for an open sequence diagram. */
export function answerXmi(text: string, interaction: boolean): ReadAnswer<XmiRead> {
  try {
    return { read: readXmiDiagram(text, { interaction }) }
  } catch (error) {
    const line = error instanceof DiagramFormatError && error.line !== undefined ? `Line ${error.line}: ` : ''
    return { error: `${line}${said(error)}` }
  }
}
