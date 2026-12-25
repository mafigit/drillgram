// The formats of other tools, read and written: what an import and an export need, and Compare with Docker Compose (J100).
// A chunk of its own, asked for through formatsArriving.ts: nothing the page loads first may import this, nor what is in it
// (src/__tests__/first-load.spec.ts).

export {
  composeDrift,
  drawioOfPng,
  isDrawioText,
  isExcalidrawText,
  isPlantUmlText,
  isPngBytes,
  miroPastedDiagram,
  miroPdfRead,
  readMiroBoard,
  textReportText,
  workspaceAsMarkdown,
} from '@drillgram/model'
export { textOf } from '../export/text'
export * from '../session/imports'
export { isSysmlText, loadD2Reader, readDiagramText } from './pastedKind'
