// SysML v2 text read off the main thread (SysML 2/10, J140): a model of thousands of lines takes
// longer than a frame or two to read, every name resolved. One request at a time, each answered.
// The parser is an entry of the model of its own: the page opens without it (J72).
import { readSysmlDiagram, SysmlSyntaxError, sysmlProblemText } from '@drillgram/model/sysml-text'

addEventListener('message', ({ data }: MessageEvent<{ id: number; text: string }>) => {
  try {
    postMessage({ id: data.id, read: readSysmlDiagram(data.text) })
  } catch (error) {
    // Where it does not read: "Line 3, column 19: …".
    postMessage({ id: data.id, error: error instanceof SysmlSyntaxError ? sysmlProblemText(error) : error instanceof Error ? error.message : String(error) })
  }
})
