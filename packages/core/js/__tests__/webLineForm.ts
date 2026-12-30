// The form of a line as the web's LineForm.vue and DiagramEditor.vue hold it, without a page: what the line says
// (`lineSaysNow`), what it asks (`lineFormMenu`), what a kind picked in it changes at once (`lineKindPicked`,
// `lineSysmlKindPicked`) and what it saves (`lineSaved`). `flat` is the same by the ids of its fields, as the
// core's `form` has it.
import { effectiveNotation } from '@drillgram/model'
import type { Connection, SysmlConnectionMetaclass, Workspace, WorkspaceEvent } from '@drillgram/model'
import { SYSML_RELATIONSHIP_LABEL } from '../../../../apps/web/src/components/canvas/sysmlForm'
import { RELATIONSHIP_LABEL, hasEnds, relationshipKindOf } from '../../../../apps/web/src/components/canvas/umlForm'
import type { EndsForm, RelationshipKind } from '../../../../apps/web/src/components/canvas/umlForm'
import { isSysmlNotation } from '../../../../apps/web/src/lib/sysmlInUse'
import { isUmlNotation } from '../../../../apps/web/src/lib/umlInUse'
import { lineFormMenu, lineKindPicked, lineSaved, lineSaysNow, lineSysmlKindPicked } from '../../../../apps/web/src/session/lineFormMenu'
import type { LineSaid } from '../../../../apps/web/src/session/lineFormMenu'

/** The kinds whose form the core knows: a class diagram's (J89). */
export const KNOWN_KINDS: readonly string[] = ['Association', 'Aggregation', 'Composition', 'Generalization', 'Realization', 'Dependency']

/** What the core has no fields for yet, by its name; none for a line it knows. */
export function unknownKind({ uml, sysml }: Pick<Connection, 'uml' | 'sysml'>): string | undefined {
  if (sysml) return SYSML_RELATIONSHIP_LABEL[sysml.metaclass]
  const kind = relationshipKindOf(uml)
  return kind === '' || KNOWN_KINDS.includes(kind) ? undefined : RELATIONSHIP_LABEL[kind]
}

const ENDS = {
  'uml.source.multiplicity': 'sourceMultiplicity',
  'uml.source.role': 'sourceRole',
  'uml.source.navigable': 'sourceNavigable',
  'uml.target.multiplicity': 'targetMultiplicity',
  'uml.target.role': 'targetRole',
  'uml.target.navigable': 'targetNavigable',
} as const satisfies Record<string, keyof EndsForm>

export class WebLineForm {
  readonly said: LineSaid
  private readonly umlView: boolean
  private readonly sysmlView: boolean
  private readonly shown: { umlShown: boolean; sysmlShown: boolean }
  /** What was asked once stays in the form while the line is another kind. */
  private ends = false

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
  }

  /** What `lineForm` answers. */
  answer() {
    const { fields, open } = lineFormMenu({
      kind: this.kind,
      sysmlKind: this.line.sysml?.metaclass ?? '',
      technology: this.said.technology,
      ...this.shown,
      modelled: this.umlView || this.sysmlView,
      styled: this.line.colour !== undefined || this.line.line !== undefined,
    })
    return { form: this.flat(), fields, open }
  }

  flat(): Record<string, unknown> {
    return {
      label: this.said.label,
      technology: this.said.technology,
      ...(this.shown.umlShown && { 'uml.kind': this.kind }),
      ...(this.ends && Object.fromEntries(Object.entries(ENDS).map(([id, key]) => [id, this.said.ends[key]]))),
      ...(this.shown.sysmlShown && { 'sysml.kind': this.line.sysml?.metaclass ?? '' }),
    }
  }

  /** A field typed into. */
  put(id: string, value: string) {
    if (id in ENDS) Object.assign(this.said.ends, { [ENDS[id as keyof typeof ENDS]]: value })
    else Object.assign(this.said, { [id]: value })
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
