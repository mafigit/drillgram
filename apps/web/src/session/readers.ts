import type { DrawioRead, ExcalidrawRead, TextRead, XmiRead } from '@drillgram/model'
import type { SysmlFile, SysmlRead } from '@drillgram/model/sysml-text'
import { readOf } from '../lib/reading/answer'

// How a session reads another tool's file (#114). The page reads in its workers, so that it never
// stops (lib/*Import.ts); a session with no page reads in place. Both answer with the same words
// (lib/reading/), so an agent hears the same error either way. Each reader is loaded when it is
// first asked for: the page opens without them (J72).

export interface Readers {
  /** XMI (J114); `interaction`: the file's interaction, for an open sequence diagram. */
  xmi(text: string, interaction: boolean): Promise<XmiRead>
  plantUml(text: string): Promise<TextRead>
  excalidraw(text: string): Promise<ExcalidrawRead>
  drawio(text: string): Promise<DrawioRead>
  /** SysML v2 text, or a folder's files as one model, with the other texts of the workspace (#103). */
  sysml(text: string | readonly SysmlFile[], context: readonly string[]): Promise<SysmlRead>
}

/** The readers of a session with no page: each in place, on the thread that asks. */
export const inPlaceReaders: Readers = {
  xmi: async (text, interaction) => readOf((await import('../lib/reading/xmi')).answerXmi(text, interaction)),
  plantUml: async (text) => readOf((await import('../lib/reading/plantuml')).answerPlantUml(text)),
  excalidraw: async (text) => readOf((await import('../lib/reading/excalidraw')).answerExcalidraw(text)),
  drawio: async (text) => readOf((await import('../lib/reading/drawio')).answerDrawio(text)),
  sysml: async (text, context) => readOf((await import('../lib/reading/sysml')).answerSysml(text, context)),
}
