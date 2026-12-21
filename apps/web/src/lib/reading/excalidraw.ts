import type { ExcalidrawRead } from '@drillgram/model'
import { readExcalidraw } from '@drillgram/model/excalidraw'
import { said } from './answer'
import type { ReadAnswer } from './answer'

/** An Excalidraw drawing read (J180), or a copy from it. */
export function answerExcalidraw(text: string): ReadAnswer<ExcalidrawRead> {
  try {
    return { read: readExcalidraw(text) }
  } catch (error) {
    return { error: said(error) }
  }
}
