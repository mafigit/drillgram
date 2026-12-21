import type { DrawioRead } from '@drillgram/model'
import { readDrawio } from '@drillgram/model/drawio'
import { said } from './answer'
import type { ReadAnswer } from './answer'

/** A draw.io diagram's first page read (J182). */
export function answerDrawio(text: string): ReadAnswer<DrawioRead> {
  try {
    return { read: readDrawio(text) }
  } catch (error) {
    return { error: said(error) }
  }
}
