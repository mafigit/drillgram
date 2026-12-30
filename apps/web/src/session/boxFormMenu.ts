import { BOX_SHAPES, kindDetails } from '@drillgram/model'
import type { ElementKind } from '@drillgram/model'
import type { BoxFormDetails } from '../components/canvas/boxForm'
import { CODE_LANGUAGES, OTHER_LANGUAGE } from '../components/canvas/codeLanguages'
import type { ColumnRow } from '../components/canvas/columns'
import { KIND_LABEL, UML_METACLASS_GROUPS } from '../components/canvas/kinds'
import { BASIC_SHAPES, NETWORK_SHAPES, SHAPE_ABOUT } from '../components/canvas/shapes'
import { SYSML_LABEL, sysmlFormGroups } from '../components/canvas/sysmlForm'

// What the form of a box asks (J127): its title, its fields in their order, each with its words and what
// it offers, and what a pick in one changes in the others. AddObjectForm.vue shows it; what a kind of UML or
// SysML asks beside them it still knows itself. The core says the same (`session_editor`,
// packages/core/src/session/forms/), for the native apps.

export interface FormChoice {
  value: string
  label: string
  group?: string
}

/** One field of a form. */
export interface FormField {
  id: string
  as: 'text' | 'markdown' | 'check' | 'choice' | 'columns'
  label: string
  /** What an empty field shows. */
  hint?: string
  /** What it is for, where its label is too short to say it. */
  title?: string
  /** The most characters it takes. */
  max?: number
  choices?: readonly FormChoice[]
  /** The part of the form it waits in, folded until it is opened. */
  under?: string
  /** Another value makes another form: its fields are asked for again. */
  asks?: 'form'
}

export interface BoxFormAsked {
  kind: ElementKind
  /** Of a box that is there, not of a new one. */
  edit?: boolean
  details: BoxFormDetails
  /** Code's language and what it is there, as picked: together its technology. */
  code: { language: string; construct: string }
  /** The workspaces it is gathered from (J99), by name. */
  linked?: string
  /** UML is in use where it stands, or it is UML already (J117); SysML so (J140). */
  umlShown?: boolean
  sysmlShown?: boolean
  /** What it was in SysML when the form opened. */
  sysmlWas?: BoxFormDetails['sysml']['metaclass']
}

export interface BoxFormMenu {
  title: string
  fields: FormField[]
  /** What is another workspace's (J99): why, and the fields shown and not changed. */
  linked?: { says: string; fixed: string[] }
  /** The parts of the form that are open at the start, or once a pick makes them appear. */
  open: string[]
}

/** How it looks and what it is in UML wait there (J127): a Tab from the title goes on to what it does. */
const STYLE = 'Style'

const inGroup = (group: string, shapes: typeof BASIC_SHAPES): FormChoice[] => shapes.map((shape) => ({ value: shape, label: SHAPE_ABOUT[shape].label, group }))
const SHAPE_CHOICES: readonly FormChoice[] = [
  { value: '', label: 'Rectangle' },
  ...inGroup('Basic', BASIC_SHAPES),
  ...inGroup('Flowchart', BOX_SHAPES.filter((shape) => !BASIC_SHAPES.includes(shape) && !NETWORK_SHAPES.includes(shape))),
  ...inGroup('Network', NETWORK_SHAPES),
]
const UML_CHOICES: readonly FormChoice[] = [
  { value: '', label: 'UML kind: none' },
  ...UML_METACLASS_GROUPS.flatMap(({ library, metaclasses }) => metaclasses.map(({ metaclass, label }) => ({ value: metaclass, label, group: library }))),
]
const named = (values: readonly string[]): FormChoice[] => values.map((value) => ({ value, label: value }))
const LANGUAGE_CHOICES: readonly FormChoice[] = named([...CODE_LANGUAGES.map((language) => language.name), OTHER_LANGUAGE])

const sysmlChoices = (was: BoxFormDetails['sysml']['metaclass']): FormChoice[] => [
  { value: '', label: 'None' },
  ...sysmlFormGroups(was).flatMap(({ label: group, metaclasses }) => metaclasses.map((metaclass) => ({ value: metaclass, label: SYSML_LABEL[metaclass], group }))),
]

const constructsOf = (language: string): readonly string[] => CODE_LANGUAGES.find(({ name }) => name === language)?.constructs ?? []

/** A sticky note is its text alone (J69). A constraint or a class drawn as one is what it is in UML or SysML. */
const isNote = ({ shape, uml, sysml }: BoxFormDetails) => shape === 'stickyNote' && uml.metaclass === '' && sysml.metaclass === ''
const isConstraint = ({ uml }: BoxFormDetails) => uml.metaclass === 'Constraint'
const isTable = (kind: ElementKind, { shape }: BoxFormDetails) => kindDetails(kind).shape && shape === 'table'

function describes({ details, linked }: BoxFormAsked, isCode: boolean): FormField[] {
  if (isConstraint(details) || (linked && !details.description)) return []
  if (isNote(details)) return [{ id: 'description', as: 'markdown', label: 'Note', hint: 'What to remember. Markdown works; Ctrl or Cmd with Enter adds it.' }]
  return [{ id: 'description', as: 'markdown', label: 'Description', hint: isCode ? 'Fields, then --- on a line of its own, then methods. Markdown works.' : 'What it does. Markdown works.' }]
}

function says({ language }: BoxFormAsked['code']): FormField[] {
  const constructs = constructsOf(language)
  const construct = { id: 'construct', label: 'What it is' }
  return [
    { id: 'language', as: 'choice', label: 'Language', choices: LANGUAGE_CHOICES, asks: 'form' },
    constructs.length > 0 ? { ...construct, as: 'choice', choices: named(constructs) } : { ...construct, as: 'text', hint: 'e.g. Zig struct' },
  ]
}

/** What the form of a box asks, as it stands. */
export function boxFormMenu(asked: BoxFormAsked): BoxFormMenu {
  const { kind, edit, details, code, linked, umlShown, sysmlShown, sysmlWas = '' } = asked
  const { shape, uml, sysml } = details
  const takes = kindDetails(kind)
  const note = isNote(details)
  // A SysML box says what it is in SysML, "Edit part def", not "Edit box" (J176).
  const what = note ? 'sticky note' : (sysml.metaclass ? SYSML_LABEL[sysml.metaclass] : KIND_LABEL[kind]).toLowerCase()
  const look: FormField[] = [
    ...(takes.shape && !note && !uml.metaclass && !sysml.metaclass ? [{ id: 'shape', as: 'choice', label: 'Shape', choices: SHAPE_CHOICES, under: STYLE, asks: 'form' } as const] : []),
    // Most boxes are no UML element.
    ...(!note && umlShown ? [{ id: 'uml.metaclass', as: 'choice', label: 'UML', title: 'What it is in UML', choices: UML_CHOICES, under: STYLE, asks: 'form' } as const] : []),
  ]
  const fields: FormField[] = [
    // "Title", not "Name": iOS Safari offers a contact for any field called "Name".
    ...(note ? [] : [{ id: 'name', as: 'text', label: 'Title' } as const]),
    // First after its title (J176): it decides the fields under it.
    ...(!note && sysmlShown ? [{ id: 'sysml.metaclass', as: 'choice', label: 'SysML kind', title: 'What it is in SysML v2', choices: sysmlChoices(sysmlWas), asks: 'form' } as const] : []),
    ...describes(asked, takes.language),
    ...(isTable(kind, details) ? [{ id: 'columns', as: 'columns', label: 'Columns' } as const] : []),
    ...(takes.language ? says(code) : []),
    ...(takes.technology ? [{ id: 'technology', as: 'text', label: 'Technology', hint: 'e.g. Vue 3 or PostgreSQL' } as const] : []),
    // C4's instance count of a deployment node: "1..10" is drawn "x1..10" (J84).
    ...(takes.instances ? [{ id: 'instances', as: 'text', label: 'Instances', hint: 'x1..10', title: 'How many instances it runs, e.g. 1..10', max: 20 } as const] : []),
    ...(takes.external ? [{ id: 'external', as: 'check', label: 'External: not ours' } as const] : []),
    ...look,
  ]
  return {
    title: `${edit ? 'Edit' : 'New'} ${what}`,
    fields,
    ...(linked !== undefined && {
      linked: { says: `From ${linked}: change its name and description there. "Update from sources" on the Overview brings them here.`, fixed: ['name', 'description', 'external'] },
    }),
    // Open where a look was picked.
    open: shape !== '' || uml.metaclass !== '' ? [STYLE] : [],
  }
}

/** Another language has other things: its most usual one, unless it has the same word. */
export function codePicked({ language, construct }: BoxFormAsked['code']): BoxFormAsked['code'] {
  const constructs = constructsOf(language)
  return { language, construct: constructs.length > 0 && !constructs.includes(construct) ? constructs[0]! : construct }
}

/** The rows of a table's columns: there is always one to type into. */
export function rowsToType(kind: ElementKind, details: BoxFormDetails): ColumnRow[] {
  return isTable(kind, details) && details.columns.length === 0 ? [{ name: '', type: '', key: '' }] : details.columns
}

/** What is said at the title of a new box without a name; a note and a constraint go by their text. */
export function nameProblem({ edit, details, linked }: BoxFormAsked, name: string): string | undefined {
  return !edit && !isNote(details) && !isConstraint(details) && linked === undefined && name.trim() === '' ? 'Give it a name.' : undefined
}
