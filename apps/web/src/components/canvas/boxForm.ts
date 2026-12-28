import type { BoxShape } from '@drillgram/model'
import type { ColumnRow } from './columns'
import type { Shape } from './kinds'
import { emptySysmlForm } from './sysmlForm'
import type { SysmlForm } from './sysmlForm'
import { emptyUmlForm } from './umlForm'
import type { UmlForm } from './umlForm'

/** What the form of a new box holds beside its name (AddObjectForm.vue). */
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
