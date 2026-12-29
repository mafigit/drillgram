import { isStickyNote, plantumlWrites, viewTitle } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { exportedAs } from '../export/fileName'
import type { ExportFormat } from '../export/fileName'
import { usesSysml } from '../lib/sysmlInUse'
import { usesUml } from '../lib/umlInUse'

// What "Export" offers on the open view (J5): the diagram as a picture or as text, the diagrams for the viewer
// (J80), all of them as Markdown for a language model (J135), each with the name of its file and what is said
// when it is not made. The core says the same (`session_editor`, packages/core/src/session/export_menu.rs), for
// the native apps.

/** A format "Export" offers. */
export interface ExportOffered {
  format: ExportFormat
  label: string
  hint: string
  /** The name of the file. */
  file: string
  /** What is said when the file could not be made; why, or `again`, comes behind it. */
  failed: string
  /**
   * The file says how the lines run, not only what they join: it waits until they are laid. What is said when
   * another diagram was opened meanwhile, and none is made.
   */
  lost?: string
}

export interface ExportMenu {
  says: string
  /** A card is shown: without one there is nothing to export. */
  ready: boolean
  formats: ExportOffered[]
  /** Behind `failed` where a writer does not say why. */
  again: string
}

const FORMATS: { format: ExportFormat; label: string; hint: string; flowHint?: string; drawn?: true }[] = [
  { format: 'png', label: 'PNG', hint: 'Picture, twice the size', drawn: true },
  { format: 'svg', label: 'SVG', hint: 'Drawing, sharp at any size', drawn: true },
  { format: 'mermaid', label: 'Mermaid', hint: 'C4 as text, for Markdown', flowHint: 'Sequence, for Markdown' },
  { format: 'd2', label: 'D2', hint: 'Diagram as code', flowHint: 'Sequence as code' },
  { format: 'plantuml', label: 'PlantUML', hint: 'UML as text' },
  { format: 'viewer', label: 'Viewer', hint: 'Read-only, in a page of your own' },
  { format: 'xmi', label: 'XMI', hint: 'UML model, for UML tools', drawn: true },
  { format: 'sysml', label: 'SysML v2', hint: 'SysML model as text' },
  { format: 'llm', label: 'LLM', hint: 'All of it as Markdown, for AI' },
]

/** What the reader leaves out of every view: boxes by their tags (`hiddenOf`), sticky notes (J69). */
interface LeftOut {
  hidden?: ReadonlySet<string>
  notesHidden?: boolean
}

/**
 * What "Export" offers on a view of a workspace, which is named so: PlantUML only for a view in a UML notation it
 * is written for (issue #41); XMI where the workspace uses UML (J117) and SysML v2 where it uses SysML (J142);
 * none of the three on a flow (J13), whose text is a sequence diagram (issue #36).
 */
export function exportMenu(ws: Workspace, viewId: string, name = viewTitle(ws, viewId), { hidden, notesHidden = false }: LeftOut = {}): ExportMenu {
  const view = ws.views.find((v) => v.id === viewId)!
  const flow = view.flow !== undefined
  const only: Partial<Record<ExportFormat, boolean>> = { plantuml: !flow && plantumlWrites(view.notation), xmi: !flow && usesUml(ws), sysml: !flow && usesSysml(ws) }
  const title = viewTitle(ws, viewId)
  return {
    says: 'Export',
    ready: ws.model.objects.some((o) => Object.hasOwn(view.positions, o.id) && !(notesHidden && isStickyNote(o)) && !hidden?.has(o.id)),
    formats: FORMATS.filter(({ format }) => only[format] ?? true).map(({ format, label, hint, flowHint, drawn }) => ({
      format,
      label,
      hint: (flow && flowHint) || hint,
      file: exportedAs(format, name, title),
      failed: `The ${label} file could not be made.`,
      ...(drawn && { lost: `The ${label} file was not made: another diagram was opened while the lines of this one were being laid. Export it again.` }),
    })),
    again: 'Try again.',
  }
}
