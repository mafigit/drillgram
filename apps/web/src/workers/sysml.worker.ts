// SysML v2 text read and written off the main thread (SysML 2/10 and 3/10, J141, J142): a model of
// thousands of lines takes longer than a frame or two to read, every name resolved, and the export
// of an imported text reads it again to edit it. One request at a time, each answered. The parser
// is an entry of the model of its own: the page opens without it (J72).
import type { Diagram, SysmlViewChange, Workspace } from '@drillgram/model'
import type { SysmlFile } from '@drillgram/model/sysml-text'
import { sysmlFormat, sysmlViewChangeProblem, sysmlViewFiltered } from '@drillgram/model/sysml-text'
import { answerSysml, sysmlError } from '../lib/reading/sysml'

// A SysML view's filters edited (SysML 8/10): what they say of its boxes, from the texts the boxes came from.
type Request = { id: number; text: string; context?: string[] } | { id: number; files: SysmlFile[]; context?: string[] } | { id: number; write: Diagram } | { id: number; viewEdit: { workspace: Workspace; view: string; change: SysmlViewChange } }

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  try {
    if ('write' in data) postMessage({ id: data.id, text: sysmlFormat.serialize(data.write) })
    else if ('viewEdit' in data) {
      const { workspace, view, change } = data.viewEdit
      const problem = sysmlViewChangeProblem(change)
      const filtered = problem === undefined ? sysmlViewFiltered(workspace, view, change) : undefined
      postMessage({ id: data.id, viewEdit: { ...(problem !== undefined && { problem }), ...(filtered !== undefined && { filtered }) } })
    }
    // A folder's files, read as one model (J150), or a text, with the other texts of the workspace (#103).
    else postMessage({ id: data.id, ...answerSysml('files' in data ? data.files : data.text, data.context ?? []) })
  } catch (error) {
    // What cannot be written says so, as a format does.
    postMessage({ id: data.id, ...sysmlError(error) })
  }
})
