import { BOX_SHAPES, PSEUDOSTATE_KINDS, SYSML_DIRECTIONS, classifierAttributes, elementHas, extendsMetaclass, inheritedFrom, isClassifier, isStateVertex, kindDetails, parseSlot, profilesOf, stereotypesAvailable, sysmlElementHas, sysmlShape, umlShape } from '@drillgram/model'
import type { ElementKind, UmlStereotype, Workspace } from '@drillgram/model'
import type { BoxFormDetails } from '../components/canvas/boxForm'
import { CODE_LANGUAGES, OTHER_LANGUAGE } from '../components/canvas/codeLanguages'
import type { ColumnRow } from '../components/canvas/columns'
import { KIND_LABEL, UML_METACLASS_GROUPS } from '../components/canvas/kinds'
import { BASIC_SHAPES, NETWORK_SHAPES, SHAPE_ABOUT } from '../components/canvas/shapes'
import { SYSML_LABEL, sysmlFormGroups } from '../components/canvas/sysmlForm'
import { PSEUDOSTATE_LABEL, constraintProblem } from '../components/canvas/umlForm'
import type { OclParser } from '../components/canvas/umlForm'

// What the form of a box asks (J127): its title, its fields in their order, each with its words and what
// it offers, and what a pick in one changes in the others. AddObjectForm.vue shows it. The core says the same
// (`session_editor`, packages/core/src/session/forms/), for the native apps.

export interface FormChoice {
  value: string
  label: string
  group?: string
}

/** One field of a form. */
export interface FormField {
  id: string
  /** `lines`: a text over several lines, as it is; `entries`: a list of things that say what `parts` ask, a text each by its id. */
  as: 'text' | 'lines' | 'markdown' | 'check' | 'choice' | 'rows' | 'columns' | 'entries'
  label: string
  /** What an empty field shows. */
  hint?: string
  /** What it is for, where its label is too short to say it. */
  title?: string
  /** Of rows and entries, what one is called. */
  row?: string
  /** Of entries, what each is asked. What else an entry says stays in it as it is. */
  parts?: readonly FormField[]
  /** Of entries, the button that adds one, the `entry` it adds, and its part that gets the cursor. */
  adds?: { label: string; title: string; entry: Readonly<Record<string, string>>; focus: string }
  /** Of entries, the button that takes one away. */
  removes?: { label: string; title: string }
  /** The most characters it takes. */
  max?: number
  choices?: readonly FormChoice[]
  /** What is offered while a text is typed; any other is taken too. */
  suggests?: readonly string[]
  /** What a press puts into it beside typing: all it says then, and the button in words and for who does not see it. */
  offers?: readonly { value: string; label: string; title: string; says: string }[]
  /** The fields after one another that say the same stand together under its `label`; `says` is what they are together. */
  group?: { label: string; says: string }
  /** What is wrong with what it says now, to stand under it; it is saved all the same. */
  problem?: string
  /** The part of the form it waits in, folded until it is opened. */
  under?: string
  /** Another value makes another form, its fields are asked for again; `save`: and is saved at once. */
  asks?: 'form' | 'save'
}

export interface BoxFormAsked {
  kind: ElementKind
  /** Of a box that is there, not of a new one. */
  edit?: boolean
  /**
   * Opened by "Add port" on a box (J109) or "Add constraint" on a box or a line (J113, #42): a port's name and a
   * constraint's OCL are asked for whatever else the form is made.
   */
  adds?: 'port' | 'constraint'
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
  /** The classes of the workspace an object can be of (J110), and the interactions a node can stand for (J116). */
  classes?: readonly ClassOffered[]
  interactions?: readonly { id: string; name: string }[]
  /** The stereotypes of the workspace's profiles (J111), each with whether its profile is applied where the box is. */
  stereotypes?: readonly StereotypeOffered[]
  /** OCL's parser, once it is there (J72): it says where a constraint does not parse (J113). */
  ocl?: OclParser
  /** What it is a part's from its definition (J152): the part that has it, and the definition that says it. */
  inherited?: { usage: string; definition?: { id: string; name: string } }
}

/** A class with its attributes and those it inherits (J110): an object of it has a slot for each. */
export interface ClassOffered {
  name: string
  attributes: readonly string[]
}

/** A stereotype of a profile (UML 15/15): offered where the profile is applied, its tags asked for on any box that has it. */
export interface StereotypeOffered {
  stereotype: UmlStereotype
  available: boolean
}

export interface BoxFormMenu {
  title: string
  fields: FormField[]
  /** What is another workspace's (J99): why, and the fields shown and not changed. */
  linked?: { says: string; fixed: string[] }
  /** Nothing of it is changed here (J172): why, and what opens the `definition` that says it, by its id. */
  inherited?: { says: string; opens: string; definition?: string }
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

/** A use case diagram shows no compartments; a metaclass a stereotype extends (UML 15/15) is its name alone. */
const hasCompartments = ({ metaclass }: BoxFormDetails['uml']) => isClassifier(metaclass) && metaclass !== 'Actor' && metaclass !== 'UseCase' && metaclass !== 'Metaclass'

/** The value of a tag (J111), by its stereotype and its name: any text can be in both. */
const tagField = (stereotype: string, tag: string) => `uml.taggedValues${JSON.stringify([stereotype, tag])}`

/** The stereotype and the tag a field is for; none for any other field. */
export function tagOf({ id }: Pick<FormField, 'id'>): [stereotype: string, tag: string] | undefined {
  return id.startsWith('uml.taggedValues[') ? (JSON.parse(id.slice('uml.taggedValues'.length)) as [string, string]) : undefined
}

/**
 * The stereotypes of a box, by name with commas between them: those of a profile applied where it is that extend its
 * metaclass (UML 15/15) are offered to a press, and the tags of each it has are asked for, a field each.
 */
function stereotypesIn({ details: { uml }, stereotypes = [] }: BoxFormAsked): FormField[] {
  const has = uml.stereotypes.split(',').map((name) => name.trim()).filter(Boolean)
  const fits = (stereotype: UmlStereotype) => uml.metaclass !== '' && extendsMetaclass(stereotype, uml.metaclass)
  const offered = new Set(stereotypes.flatMap(({ stereotype, available }) => (available && fits(stereotype) && !has.includes(stereotype.name) ? [stereotype.name] : [])))
  const tags = [...new Set(has)].flatMap((name) => {
    const named = stereotypes.map(({ stereotype }) => stereotype).filter((stereotype) => stereotype.name === name)
    return ((named.find(fits) ?? named[0])?.tags ?? []).map((tag): FormField => {
      const [hint, title] = [tag.defaultValue ?? tag.type, [tag.type, tag.defaultValue !== undefined && `default ${tag.defaultValue}`].filter(Boolean).join(', ')]
      return { id: tagField(name, tag.name), as: 'text', label: tag.name, ...(hint && { hint }), ...(title && { title }), group: { label: `«${name}»`, says: `Tagged values of «${name}»` } }
    })
  })
  return [
    {
      id: 'uml.stereotypes', as: 'text', label: 'Stereotypes', hint: 'Stereotypes, e.g. entity, remote',
      ...(offered.size > 0 && { offers: [...offered].map((name) => ({ value: [...has, name].join(', '), label: `«${name}»`, title: `Give it the stereotype «${name}»`, says: `Apply «${name}»` })) }),
      // Another stereotype has other tags.
      ...(stereotypes.length > 0 && { asks: 'form' as const }),
    },
    ...new Map(tags.map((tag) => [tag.id, tag])).values(),
  ]
}

/** A constraint is its OCL (J113); where that does not parse is a hint, not a refusal. */
function saysOcl({ details, adds, ocl }: BoxFormAsked): FormField[] {
  if (!isConstraint(details) && adds !== 'constraint') return []
  const problem = ocl && constraintProblem(details.uml.specification ?? '', ocl)
  return [{ id: 'uml.specification', as: 'lines', label: 'Constraint', hint: 'inv: self.age >= 0', ...(problem !== undefined && { problem }), asks: 'form' }]
}

/** What a kind of UML says beside its name (J89): any its stereotypes, a classifier its compartments, a row each as UML writes a feature. */
function saysInUml(asked: BoxFormAsked): FormField[] {
  const { details: { uml }, classes = [], interactions = [] } = asked
  if (uml.metaclass === '') return []
  return [
    ...stereotypesIn(asked),
    // A profile's (J111).
    ...(elementHas(uml.metaclass, 'applied') ? [{ id: 'uml.applied', as: 'check', label: 'Applied to the workspace' } as const] : []),
    ...(uml.metaclass === 'Enumeration' ? [{ id: 'uml.literals', as: 'rows', label: 'Literals', row: 'Literal', hint: 'RED' } as const] : []),
    // An object (J110): its class, one of the workspace's or any other, then its slots.
    ...(elementHas(uml.metaclass, 'slots')
      ? ([
          { id: 'uml.classifier', as: 'text', label: 'Instance of', hint: 'Instance of, e.g. Order', suggests: [...new Set(classes.map(({ name }) => name))], asks: 'form' },
          { id: 'uml.slots', as: 'rows', label: 'Slots', row: 'Slot', hint: 'total = 42' },
        ] as const)
      : []),
    ...(hasCompartments(uml)
      ? ([
          { id: 'uml.attributes', as: 'rows', label: 'Attributes', row: 'Attribute', hint: '-id: UUID [0..1]' },
          { id: 'uml.operations', as: 'rows', label: 'Operations', row: 'Operation', hint: '+place(items: Item [*]): Order' },
        ] as const)
      : []),
    // A port's or a part's type and multiplicity (J109).
    ...(elementHas(uml.metaclass, 'type')
      ? ([
          { id: 'uml.type', as: 'text', label: 'Type', hint: 'Type, e.g. Engine' },
          { id: 'uml.multiplicity', as: 'text', label: 'Multiplicity', hint: '1..*' },
        ] as const)
      : []),
    // The interaction a node of an interaction overview stands for (J116), by its id.
    ...(elementHas(uml.metaclass, 'interaction')
      ? [{ id: 'uml.interaction', as: 'choice', label: 'Interaction', choices: [{ value: '', label: 'A new one, made when it is opened' }, ...interactions.map(({ id, name }) => ({ value: id, label: name }))] } as const]
      : []),
    // The interfaces a component, a class or a port provides and requires, by name (J109).
    ...(elementHas(uml.metaclass, 'provided')
      ? ([
          { id: 'uml.provided', as: 'text', label: 'Provided interfaces', hint: 'Provided interfaces, e.g. IOrders' },
          { id: 'uml.required', as: 'text', label: 'Required interfaces', hint: 'Required interfaces, e.g. IPayments' },
        ] as const)
      : []),
  ]
}

const PSEUDOSTATE_CHOICES: readonly FormChoice[] = PSEUDOSTATE_KINDS.map((kind) => ({ value: kind, label: PSEUDOSTATE_LABEL[kind] }))
const DIRECTION_CHOICES: readonly FormChoice[] = [{ value: '', label: 'None' }, ...named(SYSML_DIRECTIONS)]

/** What a kind of SysML says beside its name (J140, J176), each its own parts: a feature or a constraint a row as SysML writes it. */
function saysInSysml({ sysml }: BoxFormDetails): FormField[] {
  const { metaclass } = sysml
  if (metaclass === '') return []
  type Part = Parameters<typeof sysmlElementHas>[1]
  // A field for a part the kind does not have would lose what is typed into it.
  const asks = (part: Part, field: Omit<FormField, 'id'>): FormField[] => (sysmlElementHas(metaclass, part) ? [{ id: `sysml.${part}`, ...field }] : [])
  const text = (part: Part, label: string, hint: string) => asks(part, { as: 'text', label, hint })
  const lines = (part: Part, label: string, hint: string) => asks(part, { as: 'lines', label, hint })
  const rows = (part: Part, label: string, row: string, hint: string) => asks(part, { as: 'rows', label, row, hint })
  return [
    ...text('type', 'Type', sysmlElementHas(metaclass, 'isConjugated') ? 'e.g. FuelPort or ~FuelPort' : 'e.g. Engine'),
    ...text('multiplicity', 'Multiplicity', '1..*'),
    ...asks('direction', { as: 'choice', label: 'Direction', choices: DIRECTION_CHOICES }),
    // A parameter of the action it stands in, drawn as a pin on its border (#103).
    ...asks('isParameter', { as: 'check', label: 'Parameter: a pin on its action' }),
    ...rows('attributes', 'attributes', 'Attribute', 'mass : Real'),
    ...rows('ports', 'ports', 'Port', 'in fuel : ~FuelPort'),
    // A requirement's subject and constraints, its stakeholders and concerns and those it frames, a constraint's expression (SysML 5/10).
    ...text('subject', 'Subject', 'e.g. v : Vehicle'),
    ...rows('require', 'require constraints', 'Require constraint', '{ v.mass <= 2000 }'),
    ...rows('assume', 'assume constraints', 'Assume constraint', '{ v.fuel > 0 }'),
    ...rows('stakeholders', 'stakeholders', 'Stakeholder', "se : 'Systems Engineer'"),
    ...rows('concerns', 'concerns', 'Concern', 'noise : Noise'),
    ...rows('frames', 'frames', 'Frame', 'A concern it frames, e.g. modularity'),
    ...lines('expression', 'Expression', 'e.g. mass <= 2000'),
    // Behaviour (SysML 6/10): an action's parameters, drawn as pins; a state's entry, do and exit; what a send or an accept says; what a perform performs.
    ...rows('parameters', 'parameters', 'Parameter', 'in fuel : Fuel'),
    ...text('entry', 'Entry action', 'e.g. action ignite'),
    ...text('do', 'Do action', 'e.g. action ignite'),
    ...text('exit', 'Exit action', 'e.g. action ignite'),
    ...text('payload', 'Payload', sysmlElementHas(metaclass, 'receiver') ? 'What it sends, e.g. Stop()' : 'What it accepts, e.g. sig : Signal'),
    ...text('via', 'Via', 'A port, e.g. p'),
    ...text('receiver', 'Receiver', 'e.g. driver'),
    ...text('performs', 'Performs', 'The action it performs, e.g. steer'),
    // A case's (SysML 7/10).
    ...lines('objective', 'Objective', 'What the case is for'),
    ...text('shortName', 'Short name', 'e.g. V1'),
    ...lines('doc', 'Doc', 'What it is, as its doc comment says'),
  ]
}

/** Beside its kind: whether it is abstract, and a state's whether its states run side by side. */
function besideItsKind({ sysml: { metaclass } }: BoxFormDetails): FormField[] {
  return [
    ...(sysmlElementHas(metaclass, 'isAbstract') ? [{ id: 'sysml.isAbstract', as: 'check', label: 'Abstract', title: 'SysML abstract' } as const] : []),
    ...(sysmlElementHas(metaclass, 'isParallel') ? [{ id: 'sysml.isParallel', as: 'check', label: 'Parallel', title: 'SysML parallel' } as const] : []),
  ]
}

function describes({ details, linked }: BoxFormAsked, isCode: boolean): FormField[] {
  if (isConstraint(details) || (linked && !details.description)) return []
  if (isNote(details)) return [{ id: 'description', as: 'markdown', label: 'Note', hint: 'What to remember. Markdown works; Ctrl or Cmd with Enter adds it.' }]
  return [{ id: 'description', as: 'markdown', label: 'Description', hint: isCode ? 'Fields, then --- on a line of its own, then methods. Markdown works.' : 'What it does. Markdown works.' }]
}

function says({ language }: BoxFormAsked['code']): FormField[] {
  const constructs = constructsOf(language)
  const [id, label] = ['construct', 'What it is']
  return [
    { id: 'language', as: 'choice', label: 'Language', choices: LANGUAGE_CHOICES, asks: 'form' },
    constructs.length > 0 ? { id, as: 'choice', label, choices: named(constructs) } : { id, as: 'text', label, hint: 'e.g. Zig struct' },
  ]
}

/** What the form of a box asks, as it stands. */
export function boxFormMenu(asked: BoxFormAsked): BoxFormMenu {
  const { kind, edit, adds, details, code, linked, umlShown, sysmlShown, sysmlWas = '', inherited } = asked
  const { shape, uml, sysml } = details
  const takes = kindDetails(kind)
  const note = isNote(details)
  // A SysML box says what it is in SysML, "Edit part def", not "Edit box" (J176).
  const what = note ? 'sticky note' : (sysml.metaclass ? SYSML_LABEL[sysml.metaclass] : KIND_LABEL[kind]).toLowerCase()
  const look: FormField[] = [
    ...(takes.shape && !note && !uml.metaclass && !sysml.metaclass ? [{ id: 'shape', as: 'choice', label: 'Shape', choices: SHAPE_CHOICES, under: STYLE, asks: 'form' } as const] : []),
    // Most boxes are no UML element.
    ...(!note && umlShown ? [{ id: 'uml.metaclass', as: 'choice', label: 'UML', title: 'What it is in UML', choices: UML_CHOICES, under: STYLE, asks: 'form' } as const] : []),
    // Which vertex of a state machine it is (J105).
    ...(!note && umlShown && elementHas(uml.metaclass, 'kind') ? [{ id: 'uml.kind', as: 'choice', label: 'Pseudostate kind', choices: PSEUDOSTATE_CHOICES, under: STYLE } as const] : []),
    ...(!note && umlShown && isClassifier(uml.metaclass) ? [{ id: 'uml.isAbstract', as: 'check', label: 'Abstract', under: STYLE } as const] : []),
  ]
  const fields: FormField[] = [
    // "Title", not "Name": iOS Safari offers a contact for any field called "Name".
    ...(note && !adds ? [] : [{ id: 'name', as: 'text', label: 'Title' } as const]),
    // First after its title (J176): it decides the fields under it.
    ...(!note && sysmlShown ? [{ id: 'sysml.metaclass', as: 'choice', label: 'SysML kind', title: 'What it is in SysML v2', choices: sysmlChoices(sysmlWas), asks: 'form' } as const, ...besideItsKind(details)] : []),
    ...saysOcl(asked),
    ...saysInUml(asked),
    ...saysInSysml(details),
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
    ...(inherited && {
      inherited: {
        says: `"${inherited.usage}" has this from its definition${inherited.definition?.name ? ` "${inherited.definition.name}"` : ''}: change it there.`,
        opens: `Open ${inherited.definition?.name || 'its definition'}`,
        ...(inherited.definition && { definition: inherited.definition.id }),
      },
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

/**
 * A box that is something in UML, `picked` just now or as its form opened: the rows of its compartments to type into,
 * and where it was picked its outline: none for a classifier, which is drawn as UML draws it, an oval for a use case
 * (UML 3/15), a 3D box for a node, a folder for a package and a profile (J110, J111). A vertex of a state machine (J105)
 * keeps the outline that says what it is, and a pseudostate is an initial one until another is picked.
 */
export function umlMade(kind: ElementKind, { shape, uml }: BoxFormDetails, picked: boolean): Pick<BoxFormDetails, 'shape' | 'uml'> {
  const { metaclass } = uml
  if (metaclass === '' || isStateVertex(metaclass)) {
    return { shape, uml: elementHas(metaclass, 'kind') && uml.kind === '' ? { ...uml, kind: 'initial' } : uml }
  }
  const outline = kindDetails(kind).shape ? ((metaclass === 'UseCase' ? 'circle' : umlShape({ metaclass })) ?? '') : ''
  const rows = (said: string[], has: boolean) => (has && said.length === 0 ? [''] : said)
  return {
    shape: picked ? outline : shape,
    uml: {
      ...uml,
      literals: rows(uml.literals, metaclass === 'Enumeration'),
      attributes: rows(uml.attributes, hasCompartments(uml)),
      operations: rows(uml.operations, hasCompartments(uml)),
      // A new profile is applied to the workspace: its stereotypes are offered on every box.
      ...(elementHas(metaclass, 'applied') && uml.applied === undefined && { applied: true }),
      // None picked is one of what its field offers.
      ...(elementHas(metaclass, 'interaction') && uml.interaction === undefined && { interaction: '' }),
    },
  }
}

/**
 * The slots of an object (J110) once its class is one of the workspace's, `classes`: each attribute of the class that
 * has none yet gets a row to fill in, `total = `. Those another class gave and nobody filled go again: of a class whose
 * name was typed on the way ("Order" of "OrderLine"), and of the one it `was` of as its form opened, whose empty slot is
 * written `total`. One with a value stays, and one no class gave. The same rows where there is nothing to change.
 */
export function slotsToFill({ metaclass, classifier, slots }: BoxFormDetails['uml'], classes: readonly ClassOffered[] = [], was = ''): string[] {
  if (!elementHas(metaclass, 'slots')) return slots
  const attributesOf = (of: string) => classes.find(({ name }) => name === of.trim())?.attributes ?? []
  const own = attributesOf(classifier)
  const said = slots.filter((line) => {
    const slot = parseSlot(line)
    if (!slot || slot.value !== undefined || own.includes(slot.feature)) return true
    return !(line.includes('=') ? classes.some(({ attributes }) => attributes.includes(slot.feature)) : attributesOf(was).includes(slot.feature))
  })
  const filled = new Set(said.flatMap((line) => parseSlot(line)?.feature ?? []))
  // One of its general class's that it has itself too is one slot.
  const missing = [...new Set(own)].filter((attribute) => !filled.has(attribute))
  if (said.length === slots.length && missing.length === 0) return slots
  return [...said.filter((line) => line.trim() !== ''), ...missing.map((attribute) => `${attribute} = `)]
}

/**
 * The values of its tags with one for each of these fields, empty where it had none: as they come to be asked for. The
 * same where none is missing.
 */
export function tagsAsked({ taggedValues }: BoxFormDetails['uml'], fields: readonly FormField[]): BoxFormDetails['uml']['taggedValues'] {
  let values = taggedValues
  for (const field of fields) {
    const of = tagOf(field)
    if (of && tagValue({ taggedValues: values }, ...of) === undefined) values = tagTyped({ taggedValues: values }, ...of, '')
  }
  return values
}

const ownIn = <T>(of: Record<string, T> | undefined, name: string): T | undefined => (of && Object.hasOwn(of, name) ? of[name] : undefined)
export const tagValue = ({ taggedValues }: Pick<BoxFormDetails['uml'], 'taggedValues'>, stereotype: string, tag: string): string | undefined => ownIn(ownIn(taggedValues, stereotype), tag)
export const tagTyped = ({ taggedValues }: Pick<BoxFormDetails['uml'], 'taggedValues'>, stereotype: string, tag: string, value: string): Record<string, Record<string, string>> => ({
  ...taggedValues,
  [stereotype]: { ...ownIn(taggedValues, stereotype), [tag]: value },
})

/** The stereotypes of the workspace's profiles for the form of a box, by its id, or of a new one on a view `inside` a box. */
export function stereotypesOffered(ws: Workspace, where: string | { inside?: string }): StereotypeOffered[] {
  const available = new Set(stereotypesAvailable(ws, where).map(({ id }) => id))
  return profilesOf(ws).flatMap((profile) => profile.stereotypes).map((stereotype) => ({ stereotype, available: available.has(stereotype.id) }))
}

/** The classes of a workspace an object can be of (J110): each classifier but an actor and a use case, with its attributes and those it inherits. */
export const classesOffered = ({ model }: Workspace): ClassOffered[] =>
  model.objects.filter(({ uml }) => isClassifier(uml?.metaclass) && uml?.metaclass !== 'Actor' && uml?.metaclass !== 'UseCase').map(({ id, name }) => ({ name, attributes: classifierAttributes(model, id).map((attribute) => attribute.name) }))

/**
 * A box that is something in SysML, `picked` just now or as its form opened: its outline where it was picked, a folder for a
 * package, most none, as a definition and a usage are told apart by their corners; and the rows of its compartments to type into.
 */
export function sysmlMade(kind: ElementKind, { shape, sysml }: BoxFormDetails, picked: boolean): Pick<BoxFormDetails, 'shape' | 'sysml'> {
  const { metaclass } = sysml
  if (metaclass === '') return { shape, sysml }
  const rows = (part: 'attributes' | 'ports' | 'require' | 'parameters') => (sysmlElementHas(metaclass, part) && sysml[part].length === 0 ? [''] : sysml[part])
  return {
    shape: picked ? ((kindDetails(kind).shape && sysmlShape({ metaclass })) || '') : shape,
    sysml: { ...sysml, attributes: rows('attributes'), ports: rows('ports'), require: rows('require'), parameters: rows('parameters') },
  }
}

/** Where a box is from that a part has from its definition (J152, J172); none for a box of its own. */
export function inheritedOf(ws: Workspace, id: string): BoxFormAsked['inherited'] {
  const from = inheritedFrom(ws, id)
  return from && { usage: from.usage?.name ?? from.copy.name, ...(from.definition && { definition: { id: from.definition.id, name: from.definition.name } }) }
}

/**
 * Several lines pasted into the row `at` of a compartment: each a row, in place of that one where it is empty, else
 * after it. The rows then, and the one that gets the cursor, the last pasted. `null` for one line: the field takes it.
 */
export function rowsPasted({ text, at, rows }: { text: string; at: number; rows: readonly string[] }): { rows: string[]; focus: number } | null {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  if (lines.length < 2) return null
  const from = rows[at] === '' ? at : at + 1
  return { rows: [...rows.slice(0, from), ...lines, ...rows.slice(at + 1)], focus: from + lines.length - 1 }
}

/**
 * What a new box is still to say before it is added, by its field: a name, as only a note and a constraint go by their
 * text and a port never does, and the OCL of a constraint on a box or a line.
 */
export function missingOf({ edit, adds, details, linked }: BoxFormAsked, name: string): Record<string, string> | undefined {
  if (edit || linked !== undefined) return undefined
  const goesByText = adds !== 'port' && (isNote(details) || isConstraint(details))
  if (!goesByText && name.trim() === '') return { name: 'Give it a name.' }
  if (adds === 'constraint' && !details.uml.specification?.trim()) return { 'uml.specification': 'Give it its OCL.' }
  return undefined
}
