// The form of a line as the web's LineForm.vue and DiagramEditor.vue hold it, without a page: what the line says
// (`lineSaysNow`), what it asks (`lineFormMenu`), what a kind picked in it changes at once (`lineKindPicked`,
// `lineSysmlKindPicked`) and what it saves (`lineSaved`). `flat` is the same by the ids of its fields, as the
// core's `form` has it.
import { effectiveNotation } from '@drillgram/model'
import type { Connection, SysmlConnectionMetaclass, Workspace, WorkspaceEvent } from '@drillgram/model'
import { SYSML_LINE_FIELDS } from '../../../../apps/web/src/components/canvas/sysmlLineForm'
import type { SysmlFlowRow, SysmlLineField } from '../../../../apps/web/src/components/canvas/sysmlLineForm'
import { hasEnds, relationshipKindOf } from '../../../../apps/web/src/components/canvas/umlForm'
import type { EndsForm, RelationshipKind } from '../../../../apps/web/src/components/canvas/umlForm'
import { isSysmlNotation } from '../../../../apps/web/src/lib/sysmlInUse'
import { isUmlNotation } from '../../../../apps/web/src/lib/umlInUse'
import { lineAdds } from '../../../../apps/web/src/session/boxMenus'
import { lineFormMenu, lineKindPicked, lineSaved, lineSaysNow, lineSysmlKindPicked } from '../../../../apps/web/src/session/lineFormMenu'
import type { LineSaid } from '../../../../apps/web/src/session/lineFormMenu'

const ENDS = {
  'uml.source.multiplicity': 'sourceMultiplicity',
  'uml.source.role': 'sourceRole',
  'uml.source.navigable': 'sourceNavigable',
  'uml.target.multiplicity': 'targetMultiplicity',
  'uml.target.role': 'targetRole',
  'uml.target.navigable': 'targetNavigable',
} as const satisfies Record<string, keyof EndsForm>

/** What a transition says (a SysML one, a succession and a flow of an activity their part of it), and what else a kind of UML says. */
const PARTS = { trigger: 'trigger', guard: 'guard', effect: 'effect' } as const satisfies Record<string, keyof EndsForm>
const OWN = { 'uml.interrupting': 'interrupting', 'uml.extensionPoint': 'extensionPoint', 'uml.association': 'association' } as const satisfies Record<string, keyof EndsForm>
const IN_ENDS: Readonly<Record<string, keyof EndsForm>> = { ...ENDS, ...PARTS, ...OWN }

export class WebLineForm {
  readonly said: LineSaid
  private readonly umlView: boolean
  private readonly sysmlView: boolean
  private readonly shown: { umlShown: boolean; sysmlShown: boolean }
  /** What was asked once stays in the form while the line is another kind. */
  private ends = false
  private readonly held = new Set<string>()

  constructor(
    ws: Workspace,
    view: string,
    private line: Connection,
  ) {
    this.said = lineSaysNow(line)
    const drawnIn = effectiveNotation(ws, view)
    this.umlView = isUmlNotation(drawnIn)
    this.sysmlView = isSysmlNotation(drawnIn)
    const between = ws.model.objects.filter(({ id }) => id === line.from || id === line.to)
    this.shown = {
      umlShown: this.umlView || line.uml !== undefined || between.some(({ uml }) => uml !== undefined),
      sysmlShown: this.sysmlView || line.sysml !== undefined || between.some(({ sysml }) => sysml !== undefined),
    }
    this.settle()
  }

  private get kind(): RelationshipKind | '' {
    return relationshipKindOf(this.line.uml)
  }

  /** Its ends are in the form where the kind asks for them, and where the line says some that no field shows. */
  private settle() {
    this.ends ||= hasEnds(this.kind) || Object.values(ENDS).some((key) => this.said.ends[key] !== '')
    // So is each part of its own, and each of a SysML line's.
    for (const { id } of this.asks().fields) this.held.add(id)
    for (const [id, says] of Object.entries(this.parts())) if (says !== '' && says !== false && (!Array.isArray(says) || says.length > 0)) this.held.add(id)
  }

  /** What it says beside its label, its technology, its kinds and its ends, by the ids of its fields. */
  private parts(): Record<string, unknown> {
    const { ends, sysml } = this.said
    return {
      ...Object.fromEntries(Object.entries({ ...PARTS, ...OWN }).map(([id, key]) => [id, ends[key]])),
      ...Object.fromEntries(SYSML_LINE_FIELDS.map((part) => [`sysml.${part}`, sysml[part]])),
      'sysml.flows': sysml.flows,
    }
  }

  private asks() {
    return lineFormMenu({
      kind: this.kind,
      sysmlKind: this.line.sysml?.metaclass ?? '',
      technology: this.said.technology,
      ...this.shown,
      modelled: this.umlView || this.sysmlView,
      styled: this.line.colour !== undefined || this.line.line !== undefined,
    })
  }

  /** What `lineForm` answers. */
  answer(locked = false) {
    const { fields, open } = this.asks()
    return { form: this.flat(), fields, open, adds: lineAdds(this.line.id, { umlShown: this.shown.umlShown, locked }) }
  }

  flat(): Record<string, unknown> {
    const parts = Object.entries(this.parts()).filter(([id]) => this.held.has(id))
    const among = (of: (id: string) => boolean) => Object.fromEntries(parts.filter(([id]) => of(id)))
    return {
      label: this.said.label,
      technology: this.said.technology,
      ...among((id) => id in PARTS),
      ...(this.shown.umlShown && { 'uml.kind': this.kind }),
      ...(this.ends && Object.fromEntries(Object.entries(ENDS).map(([id, key]) => [id, this.said.ends[key]]))),
      ...among((id) => id in OWN),
      ...(this.shown.sysmlShown && { 'sysml.kind': this.line.sysml?.metaclass ?? '' }),
      ...among((id) => id.startsWith('sysml.')),
    }
  }

  /** A field typed into. */
  put(id: string, value: unknown) {
    if (id === 'sysml.flows') this.said.sysml.flows = structuredClone(value) as SysmlFlowRow[]
    else if (id.startsWith('sysml.')) this.said.sysml[id.slice('sysml.'.length) as SysmlLineField] = value as string
    else Object.assign(id in IN_ENDS ? this.said.ends : this.said, { [IN_ENDS[id] ?? id]: value })
  }

  /** A kind picked: what is saved at once. `applied` gives the line as it is then. */
  picked(id: 'uml.kind' | 'sysml.kind', value: string): WorkspaceEvent[] {
    const { ends, events } = id === 'uml.kind' ? lineKindPicked(this.line, this.said, value as RelationshipKind | '') : lineSysmlKindPicked(this.line, this.said, value as SysmlConnectionMetaclass | '')
    this.said.ends = ends
    return events
  }

  applied(line: Connection) {
    this.line = line
    this.settle()
  }

  saved(): WorkspaceEvent[] {
    return lineSaved(this.line, this.said)
  }
}
