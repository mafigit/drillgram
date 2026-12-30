// The form of a box as the web's AddObjectForm.vue holds it, without a page: what the box says
// (`boxDetailsOf`, `boxFormOf`), what it asks (`boxFormMenu`), what a pick changes in the other fields and
// what it saves (`boxSaid`). `flat` is the same by the ids of its fields, as the core's `form` has it.
import * as ocl from '@drillgram/model/ocl'
import { effectiveNotation, kindDetails, linkedFrom, namedInteractions } from '@drillgram/model'
import type { ElementKind, ModelObject, ObjectDetails, Workspace } from '@drillgram/model'
import { isSysmlNotation } from '../../../../apps/web/src/lib/sysmlInUse'
import { isUmlNotation } from '../../../../apps/web/src/lib/umlInUse'
import { boxDetailsOf, boxFormOf, boxSaid } from '../../../../apps/web/src/components/canvas/boxForm'
import type { BoxFormDetails } from '../../../../apps/web/src/components/canvas/boxForm'
import { codeOf, codeTechnology } from '../../../../apps/web/src/components/canvas/codeLanguages'
import type { Shape } from '../../../../apps/web/src/components/canvas/kinds'
import { boxFormMenu, classesOffered, codePicked, inheritedOf, missingOf, rowsToType, slotsToFill, stereotypesOffered, sysmlMade, tagOf, tagTyped, tagValue, tagsAsked, umlMade } from '../../../../apps/web/src/session/boxFormMenu'
import type { BoxFormAsked } from '../../../../apps/web/src/session/boxFormMenu'
import { addConstraintEvent, addPortEvent } from '../../../../apps/web/src/session/boxes'
import type { ConstraintOn } from '../../../../apps/web/src/session/boxes'

const UML_PARTS = ['isAbstract', 'kind', 'stereotypes', 'applied', 'literals', 'classifier', 'slots', 'attributes', 'operations', 'type', 'multiplicity', 'interaction', 'provided', 'required', 'specification'] as const
/** In the order the form asks for them. */
const SYSML_PARTS = [
  'isAbstract', 'isParallel', 'type', 'multiplicity', 'direction', 'isParameter', 'attributes', 'ports', 'subject', 'require', 'assume', 'stakeholders', 'concerns', 'frames',
  'expression', 'parameters', 'entry', 'do', 'exit', 'payload', 'via', 'receiver', 'performs', 'objective', 'shortName', 'doc',
] as const

export class WebBoxForm {
  readonly kind: ElementKind
  name: string
  details: BoxFormDetails
  private code: BoxFormAsked['code']
  /** What was asked once stays in the form when the box is made something else, a table's rows, and is there again. */
  private readonly held = new Set<string>()
  private readonly before: ModelObject | undefined
  private readonly shown: Pick<BoxFormAsked, 'umlShown' | 'sysmlShown' | 'sysmlWas' | 'classes' | 'interactions' | 'stereotypes' | 'linked' | 'inherited'>

  constructor(ws: Workspace, view: string, of: ModelObject | Pick<Shape, 'kind' | 'technology' | 'shape' | 'uml' | 'pseudostate' | 'sysml' | 'pin'>, private readonly adds?: BoxFormAsked['adds']) {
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
      stereotypes: stereotypesOffered(ws, this.before?.id ?? { inside: ws.views.find(({ id }) => id === view)?.scope }),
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
    const { fields } = this.asks()
    for (const field of fields) this.held.add(field.id)
    const taggedValues = tagsAsked(this.details.uml, fields)
    if (taggedValues) this.details.uml.taggedValues = taggedValues
  }

  /** An object's class was picked just now, or it was made an object, or its form opened (J110). */
  private fillSlots() {
    this.details.uml.slots = slotsToFill(this.details.uml, this.shown.classes, this.before?.uml?.classifier)
  }

  private asked(): BoxFormAsked {
    return { kind: this.kind, edit: this.before !== undefined, details: this.details, code: this.code, ocl, adds: this.adds, ...this.shown }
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
      ...Object.fromEntries([...this.held].flatMap((id) => (tagOf({ id }) ? [[id, tagValue(uml, ...tagOf({ id })!)]] : []))),
      ...(this.shown.sysmlShown && { 'sysml.metaclass': sysml.metaclass }),
      ...Object.fromEntries(SYSML_PARTS.filter((part) => this.held.has(`sysml.${part}`)).map((part) => [`sysml.${part}`, sysml[part]])),
    }
  }

  /** A field typed into or picked in. */
  put(id: string, value: unknown) {
    if (id === 'name') this.name = value as string
    else if (id === 'language') this.code = codePicked({ ...this.code, language: value as string })
    else if (id === 'construct') this.code = { ...this.code, construct: value as string }
    else if (tagOf({ id })) this.details.uml = { ...this.details.uml, taggedValues: tagTyped(this.details.uml, ...tagOf({ id })!, value as string) }
    else if (id.startsWith('uml.')) this.details.uml = { ...this.details.uml, [id.slice('uml.'.length)]: value }
    else if (id.startsWith('sysml.')) this.details.sysml = { ...this.details.sysml, [id.slice('sysml.'.length)]: value }
    else Object.assign(this.details, { [id]: value })
    this.settle(id === 'uml.metaclass', id === 'sysml.metaclass')
    if (id === 'uml.metaclass' || id === 'uml.classifier') this.fillSlots()
  }

  missing() {
    return missingOf(this.asked(), this.name)
  }

  /** What is saved: of a new box as `commitAdding` of DiagramEditor.vue says it. */
  said(): ObjectDetails {
    const said = boxSaid(this.details, this.before)
    return this.before ? said : { ...said, uml: said.uml ?? undefined, sysml: said.sysml ?? undefined }
  }

  /** What is saved of a form "Add port" on a box opened. */
  port(view: string, object: string) {
    return addPortEvent(view, object, this.name, this.said())
  }

  /** What is saved of one "Add constraint" on a box or a line opened. */
  constraint(view: string, on: ConstraintOn) {
    return addConstraintEvent(view, on, this.name, this.details.uml.specification)
  }
}
