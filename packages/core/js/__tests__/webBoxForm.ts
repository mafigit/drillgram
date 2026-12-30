// The form of a box as the web's AddObjectForm.vue holds it, without a page: what the box says
// (`boxDetailsOf`, `boxFormOf`), what it asks (`boxFormMenu`), what a pick changes in the other fields and
// what it saves (`boxSaid`). `flat` is the same by the ids of its fields, as the core's `form` has it.
import { effectiveNotation, kindDetails, linkedFrom } from '@drillgram/model'
import type { ElementKind, ModelObject, ObjectDetails, Workspace } from '@drillgram/model'
import { isSysmlNotation } from '../../../../apps/web/src/lib/sysmlInUse'
import { isUmlNotation } from '../../../../apps/web/src/lib/umlInUse'
import { boxDetailsOf, boxFormOf, boxSaid } from '../../../../apps/web/src/components/canvas/boxForm'
import type { BoxFormDetails } from '../../../../apps/web/src/components/canvas/boxForm'
import { codeOf, codeTechnology } from '../../../../apps/web/src/components/canvas/codeLanguages'
import { UML_METACLASS_GROUPS } from '../../../../apps/web/src/components/canvas/kinds'
import type { Shape } from '../../../../apps/web/src/components/canvas/kinds'
import { SYSML_LABEL } from '../../../../apps/web/src/components/canvas/sysmlForm'
import { boxFormMenu, codePicked, nameProblem, rowsToType, umlMade } from '../../../../apps/web/src/session/boxFormMenu'
import type { BoxFormAsked } from '../../../../apps/web/src/session/boxFormMenu'

/** What the form calls a kind of UML or SysML: both have a DecisionNode, by other names. */
export const nameOfKind = (language: 'uml' | 'sysml', metaclass: string): string =>
  (language === 'sysml' ? (SYSML_LABEL as Partial<Record<string, string>>)[metaclass] : UML_METACLASS_GROUPS.flatMap((group) => group.metaclasses).find((one) => one.metaclass === metaclass)?.label) ?? metaclass

const UML_PARTS = ['isAbstract', 'stereotypes', 'literals', 'attributes', 'operations', 'provided', 'required'] as const

/** The kinds of UML whose form the core knows: a class diagram's (J89). */
export const isKnown = (uml: string | undefined): boolean => uml === undefined || ['Class', 'Interface', 'Enumeration', 'DataType'].includes(uml)

export class WebBoxForm {
  readonly kind: ElementKind
  name: string
  details: BoxFormDetails
  private code: BoxFormAsked['code']
  /** What was asked once stays in the form when the box is made something else, a table's rows, and is there again. */
  private readonly held = new Set<string>()
  private readonly before: ModelObject | undefined
  private readonly shown: Pick<BoxFormAsked, 'umlShown' | 'sysmlShown' | 'sysmlWas' | 'linked'>

  constructor(ws: Workspace, view: string, of: ModelObject | Pick<Shape, 'kind' | 'technology' | 'shape' | 'uml'>) {
    this.before = 'id' in of ? of : undefined
    this.kind = of.kind
    this.name = this.before?.name ?? ''
    this.details = this.before ? boxDetailsOf(this.before) : boxFormOf(of as Shape)
    this.code = codeOf(this.details.technology)
    const drawnIn = effectiveNotation(ws, view)
    const { uml, sysml } = this.details
    this.shown = {
      umlShown: isUmlNotation(drawnIn) || uml.metaclass !== '',
      sysmlShown: isSysmlNotation(drawnIn) || sysml.metaclass !== '',
      sysmlWas: sysml.metaclass,
      linked: linkedFrom(this.before),
    }
    this.settle(this.before === undefined)
  }

  /** `picked`: what it is in UML was picked just now, or it starts as that (the watch of AddObjectForm.vue). */
  private settle(picked = false) {
    Object.assign(this.details, umlMade(this.kind, this.details, picked))
    if (kindDetails(this.kind).language) this.details.technology = codeTechnology(this.code.language, this.code.construct)
    this.details.columns = rowsToType(this.kind, this.details)
    for (const field of this.asks().fields) this.held.add(field.id)
  }

  private asked(): BoxFormAsked {
    return { kind: this.kind, edit: this.before !== undefined, details: this.details, code: this.code, ...this.shown }
  }

  asks() {
    return boxFormMenu(this.asked())
  }

  /** What `boxForm` answers. */
  answer() {
    const { title, fields, linked, open } = this.asks()
    return { title, form: this.flat(), fields, ...(linked && { linked }), open }
  }

  flat(): Record<string, unknown> {
    const { description, technology, instances, external, shape, columns, uml, sysml } = this.details
    const takes = kindDetails(this.kind)
    return {
      name: this.name,
      description,
      ...(takes.language && this.code),
      ...(takes.technology && { technology }),
      ...(takes.instances && { instances }),
      ...(takes.external && { external }),
      ...(takes.shape && { shape }),
      ...(this.held.has('columns') && { columns }),
      ...(this.shown.umlShown && { 'uml.metaclass': uml.metaclass }),
      ...Object.fromEntries(UML_PARTS.filter((part) => this.held.has(`uml.${part}`)).map((part) => [`uml.${part}`, uml[part] ?? ''])),
      ...(this.shown.sysmlShown && { 'sysml.metaclass': sysml.metaclass }),
    }
  }

  /** A field typed into or picked in. */
  put(id: string, value: unknown) {
    if (id === 'name') this.name = value as string
    else if (id === 'language') this.code = codePicked({ ...this.code, language: value as string })
    else if (id === 'construct') this.code = { ...this.code, construct: value as string }
    else if (id.startsWith('uml.')) this.details.uml = { ...this.details.uml, [id.slice('uml.'.length)]: value }
    else Object.assign(this.details, { [id]: value })
    this.settle(id === 'uml.metaclass')
  }

  missing(): string | undefined {
    return nameProblem(this.asked(), this.name)
  }

  /** What is saved: of a new box as `commitAdding` of DiagramEditor.vue says it. */
  said(): ObjectDetails {
    const said = boxSaid(this.details, this.before)
    return this.before ? said : { ...said, uml: said.uml ?? undefined, sysml: said.sysml ?? undefined }
  }
}
