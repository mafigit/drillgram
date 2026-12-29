import type { BoxShape, ModelObject, ObjectDetails } from '@drillgram/model'
import type { ColumnRow } from './columns'
import type { Shape } from './kinds'
import { emptySysmlForm, sysmlFormOf, sysmlOfForm } from './sysmlForm'
import type { SysmlForm } from './sysmlForm'
import { emptyUmlForm, umlFormOf, umlOfForm } from './umlForm'
import type { UmlForm } from './umlForm'

/** What the form of a box holds beside its name (AddObjectForm.vue). */
export interface BoxFormDetails {
  description: string
  technology: string
  instances: string
  external: boolean
  shape: BoxShape | ''
  columns: ColumnRow[]
  uml: UmlForm
  sysml: SysmlForm
}

/** What code starts as unless a language was picked: Go's most usual thing. Its form says which. */
export const CODE_STARTS = 'Go struct'

/** What the form starts with for a shape picked in "Add shape", or for a kind alone. */
export function boxFormOf({ kind, technology, shape, uml, pseudostate, sysml, pin }: Pick<Shape, 'kind' | 'technology' | 'uml' | 'pseudostate' | 'sysml' | 'pin'> & { shape?: BoxShape | '' }): BoxFormDetails {
  return {
    description: '',
    technology: technology || (kind === 'code' ? CODE_STARTS : ''),
    instances: '',
    external: false,
    shape: shape ?? '',
    columns: [],
    uml: emptyUmlForm(uml, pseudostate),
    // A pin of the library "SysML action" (#103): a parameter of its action, in or out.
    sysml: pin === undefined ? emptySysmlForm(sysml) : { ...emptySysmlForm(sysml), direction: pin, isParameter: true },
  }
}

/** What the form of a box that is there starts with: what the box says now. */
export function boxDetailsOf(object: ModelObject): BoxFormDetails {
  return {
    description: object.description ?? '',
    technology: object.technology ?? '',
    instances: object.instances ?? '',
    external: object.external === true,
    shape: object.shape ?? '',
    columns: (object.columns ?? []).map((column) => ({ name: column.name, type: column.type ?? '', key: column.key ?? '' })),
    uml: umlFormOf(object.uml),
    sysml: sysmlFormOf(object.sysml),
  }
}

/** What the form of a box saves; `before`: the box it was opened for, none for a new one. */
export function boxSaid(details: BoxFormDetails, before?: Pick<ModelObject, 'uml' | 'sysml'>): ObjectDetails {
  // A box that was no SysML and is none now says nothing of SysML: its edit leaves it alone.
  const sysml = details.sysml.metaclass === '' && before?.sysml === undefined ? undefined : sysmlOfForm(details.sysml, before?.sysml)
  return { ...details, uml: umlOfForm(details.uml, before?.uml), sysml }
}
