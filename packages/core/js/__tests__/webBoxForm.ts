// The form of a box as the web's AddObjectForm.vue holds it, without a page: what the box says
// (`boxDetailsOf`, `boxFormOf`), what it asks (`boxFormMenu`), what a pick changes in the other fields and
// what it saves (`boxSaid`). `flat` is the same by the ids of its fields, as the core's `form` has it.
import { effectiveNotation, kindDetails, linkedFrom, namedInteractions } from '@drillgram/model'
import type { ElementKind, ModelObject, ObjectDetails, Workspace } from '@drillgram/model'
import { isSysmlNotation } from '../../../../apps/web/src/lib/sysmlInUse'
import { isUmlNotation } from '../../../../apps/web/src/lib/umlInUse'
import { boxDetailsOf, boxFormOf, boxSaid } from '../../../../apps/web/src/components/canvas/boxForm'
import type { BoxFormDetails } from '../../../../apps/web/src/components/canvas/boxForm'
import { codeOf, codeTechnology } from '../../../../apps/web/src/components/canvas/codeLanguages'
import { UML_METACLASS_GROUPS } from '../../../../apps/web/src/components/canvas/kinds'
import type { Shape } from '../../../../apps/web/src/components/canvas/kinds'
import { boxFormMenu, classesOffered, codePicked, inheritedOf, nameProblem, rowsToType, slotsToFill, sysmlMade, umlMade } from '../../../../apps/web/src/session/boxFormMenu'
import type { BoxFormAsked } from '../../../../apps/web/src/session/boxFormMenu'

/** What the form calls a kind of UML. */
export const nameOfKind = (metaclass: string): string => UML_METACLASS_GROUPS.flatMap((group) => group.metaclasses).find((one) => one.metaclass === metaclass)?.label ?? metaclass

const UML_PARTS = ['isAbstract', 'kind', 'stereotypes', 'applied', 'literals', 'classifier', 'slots', 'attributes', 'operations', 'type', 'multiplicity', 'interaction', 'provided', 'required'] as const
/** In the order the form asks for them. */
const SYSML_PARTS = [
  'isAbstract', 'isParallel', 'type', 'multiplicity', 'direction', 'isParameter', 'attributes', 'ports', 'subject', 'require', 'assume', 'stakeholders', 'concerns', 'frames',
  'expression', 'parameters', 'entry', 'do', 'exit', 'payload', 'via', 'receiver', 'performs', 'objective', 'shortName', 'doc',
] as const

/** The kinds of UML whose form the core knows: all but an OCL constraint (J113). */
export const isKnown = (uml: string | undefined): boolean => uml !== 'Constraint'

export class WebBoxForm {
  readonly kind: ElementKind
  name: string
  details: BoxFormDetails
  private code: BoxFormAsked['code']
  /** What was asked once stays in the form when the box is made something else, a table's rows, and is there again. */
  private readonly held = new Set<string>()
  private readonly before: ModelObject | undefined
  private readonly shown: Pick<BoxFormAsked, 'umlShown' | 'sysmlShown' | 'sysmlWas' | 'classes' | 'interactions' | 'linked' | 'inherited'>

  constructor(ws: Workspace, view: string, of: ModelObject | Pick<Shape, 'kind' | 'technology' | 'shape' | 'uml' | 'pseudostate' | 'sysml' | 'pin'>) {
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
      classes: classesOffered(ws),
      interactions: namedInteractions(ws),
      linked: linkedFrom(this.before),
      inherited: this.before && inheritedOf(ws, this.before.id),
    }
    this.settle(this.before === undefined, this.before === undefined)
    this.fillSlots()
  }

  /** What it is in UML or in SysML was picked just now, or it starts as that (the watches of AddObjectForm.vue). */
  private settle(umlPicked = false, sysmlPicked = false) {
    Object.assign(this.details, sysmlMade(this.kind, this.details, sysmlPicked))
    Object.assign(this.details, umlMade(this.kind, this.details, umlPicked))
    if (kindDetails(this.kind).language) this.details.technology = codeTechnology(this.code.language, this.code.construct)
    this.details.columns = rowsToType(this.kind, this.details)
    for (const field of this.asks().fields) this.held.add(field.id)
  }

  /** An object's class was picked just now, or it was made an object, or its form opened (J110). */
  private fillSlots() {
    this.details.uml.slots = slotsToFill(this.details.uml, this.shown.classes, this.before?.uml?.classifier)
  }

  private asked(): BoxFormAsked {
    return { kind: this.kind, edit: this.before !== undefined, details: this.details, code: this.code, ...this.shown }
  }

  asks() {
    return boxFormMenu(this.asked())
  }

  /** What `boxForm` answers. */
  answer() {
    const { title, fields, linked, inherited, open } = this.asks()
    return { title, form: this.flat(), fields, ...(linked && { linked }), ...(inherited && { inherited }), open }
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
      ...Object.fromEntries(SYSML_PARTS.filter((part) => this.held.has(`sysml.${part}`)).map((part) => [`sysml.${part}`, sysml[part]])),
    }
  }

  /** A field typed into or picked in. */
  put(id: string, value: unknown) {
    if (id === 'name') this.name = value as string
    else if (id === 'language') this.code = codePicked({ ...this.code, language: value as string })
    else if (id === 'construct') this.code = { ...this.code, construct: value as string }
    else if (id.startsWith('uml.')) this.details.uml = { ...this.details.uml, [id.slice('uml.'.length)]: value }
    else if (id.startsWith('sysml.')) this.details.sysml = { ...this.details.sysml, [id.slice('sysml.'.length)]: value }
    else Object.assign(this.details, { [id]: value })
    this.settle(id === 'uml.metaclass', id === 'sysml.metaclass')
    if (id === 'uml.metaclass' || id === 'uml.classifier') this.fillSlots()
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
