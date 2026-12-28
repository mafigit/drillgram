import { effectiveNotation, isPort, kindChangeProblem } from '@drillgram/model'
import type { BoxKind, BoxShape, ElementKind, ModelObject, PseudostateKind, SysmlMetaclass, UmlMetaclass, ViewNotation, Workspace } from '@drillgram/model'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES, iconLibraries, isKindOf, isModellingLibrary, kindLibraries, searchShapes } from '../components/canvas/kinds'
import { CODE_STARTS } from '../components/canvas/boxForm'
import type { FoundShape, Shape, ShapeLibrary } from '../components/canvas/kinds'

// What "Add shape" and "Change kind…" offer on the open view: the libraries in their order, which
// one is open first and which have a tab, what a search finds, and what a new box starts as or a box
// becomes. The core says the same (`session_editor`, packages/core/src/session/shape_menus.rs), for
// the native apps.

/** An icon of the app's library, of which the clouds' libraries are made (J76). */
export interface LibraryIcon {
  name: string
  title: string
  set: string
  licence: string
}

/** The libraries as "Add shape" shows them: UML's and SysML's last, after the clouds': C4 and free drawing come first (J117, J140). */
export function shapeLibraries(icons: Iterable<LibraryIcon>): ShapeLibrary[] {
  return [
    ...SHAPE_LIBRARIES.filter((library) => !isModellingLibrary(library.name)),
    ...iconLibraries(icons),
    ...SHAPE_LIBRARIES.filter((library) => isModellingLibrary(library.name)),
  ].filter((library) => library.shapes.length > 0)
}

/** What a reader picked in "Add shape" before, as their browser or app keeps it, and what since it is open. */
export interface TabsPicked {
  /** The library picked last; without it the first of `recent`. */
  last?: string
  /** The libraries picked, the latest first. */
  recent?: readonly string[]
  /** Those picked since "Add shape" was opened. */
  here?: readonly string[]
}

/** So many of the libraries picked last stay on the tabs. */
export const RECENT_TABS = 3
/** Seventeen libraries made six rows of tabs: these two always have one. */
const ALWAYS = ['Basic', 'C4']

/**
 * The library "Add shape" shows, and those with a tab; the others wait under "More libraries".
 * On a view drawn in a notation it opens on that notation's; else, and once another was picked, on
 * the one picked last. UML's and SysML's have no tab on a C4 view (J117, J140) nor open there, unless
 * picked since it was opened; free drawing, in no notation, keeps them.
 */
export function shapeTabs(libraries: readonly ShapeLibrary[], notation: ViewNotation | undefined, { recent = [], here = [], last = recent[0] }: TabsPicked = {}): { first: string; tabs: string[] } {
  const inUse = (name: string) => !isModellingLibrary(name) || notation !== 'c4' || here.includes(name)
  const own = notation && NOTATION_LIBRARY[notation]
  const wanted = here.length === 0 && own !== undefined ? own : last !== undefined && inUse(last) ? last : undefined
  const first = (libraries.find((library) => library.name === wanted) ?? libraries[0])?.name ?? ''
  const kept = [...new Set(recent)].slice(0, RECENT_TABS).filter(inUse)
  const near = new Set([...ALWAYS, first, ...kept, ...(own !== undefined ? [own] : [])])
  return { first, tabs: libraries.filter((library) => near.has(library.name)).map((library) => library.name) }
}

/**
 * What the button that adds a shape is called. A shape found of a cloud's library (J76) says its
 * library: the clouds share names with each other and with ours (Azure's "Table" beside the Basic table).
 */
export const addsShape = (shape: Shape & { library?: string }): string =>
  shape.shape === 'icon' && shape.icon && shape.library !== undefined ? `Add ${shape.label} (${shape.library})` : `Add ${shape.label}`

/** What a new box of a shape starts with, in the words of the tool `add_box`. */
export interface NewBox {
  kind: ElementKind
  technology?: string
  shape?: BoxShape
  icons?: string[]
  uml?: { metaclass: UmlMetaclass; kind?: PseudostateKind; applied?: true }
  sysml?: { metaclass: SysmlMetaclass; direction?: 'in' | 'out'; isParameter?: true }
}

/** The box a shape makes when nothing but its name is typed in its form. */
export function newBox({ kind, technology, shape, icon, uml, pseudostate, sysml, pin }: Shape): NewBox {
  const starts = technology ?? (kind === 'code' ? CODE_STARTS : undefined)
  return {
    kind,
    ...(starts !== undefined && { technology: starts }),
    ...(shape && { shape }),
    // Only an icon node keeps the icon it was picked with: a code shape's icon is its language's,
    // which the card takes from what the code is in (and changes with it).
    ...(shape === 'icon' && icon !== undefined && { icons: [icon] }),
    // A new profile is applied to the workspace: its stereotypes are offered on every box (UML 15/15).
    ...(uml && { uml: { metaclass: uml, ...(pseudostate && { kind: pseudostate }), ...(uml === 'Profile' && { applied: true as const }) } }),
    // A pin of the library "SysML action" (#103): a parameter of its action, in or out.
    ...(sysml && { sysml: { metaclass: sysml, ...(pin && { direction: pin, isParameter: true as const }) } }),
  }
}

/** A shape as "Add shape" offers it: what its button is called, and the box it makes. */
export type OfferedShape = Shape & { says: string; add: NewBox }

export interface ShapeMenu {
  /** Every library in order, each with its shapes. */
  libraries: { name: string; about: string; shapes: OfferedShape[] }[]
  /** The one shown first. */
  first: string
  /** Those with a tab, in order. */
  tabs: string[]
  /** What the list, the search field, the button to the other libraries (where there are any) and a search that finds nothing are called. */
  words: { title: string; search: string; more: string; none: string }
}

export const SHAPE_WORDS: ShapeMenu['words'] = { title: 'Shapes', search: 'Search shapes', more: 'More libraries', none: 'No shape found.' }

/** What "Add shape" offers on a view. Every shape goes on every diagram: the view's notation says only which library comes first. */
export function shapeMenu(ws: Workspace, viewId: string, icons: Iterable<LibraryIcon>, picked: TabsPicked = {}): ShapeMenu {
  const libraries = shapeLibraries(icons)
  return {
    libraries: libraries.map(({ name, about, shapes }) => ({ name, about, shapes: shapes.map((shape) => ({ ...shape, says: addsShape(shape), add: newBox(shape) })) })),
    ...shapeTabs(libraries, effectiveNotation(ws, viewId), picked),
    words: SHAPE_WORDS,
  }
}

/** What the search of "Add shape" finds, in every library, in the order it shows them: Enter takes the first. */
export function shapesFound(icons: Iterable<LibraryIcon>, query: string): (FoundShape & { says: string; add: NewBox })[] {
  return searchShapes(shapeLibraries(icons), query).map((shape) => ({ ...shape, says: addsShape(shape), add: newBox(shape) }))
}

/** What a box is changed to by a shape of "Change kind…", as its change says it. */
export function kindOfShape({ kind, shape, uml, pseudostate, sysml, technology, icon }: Shape): BoxKind {
  return {
    kind,
    ...(shape !== undefined && { shape }),
    ...(uml !== undefined && { uml }),
    ...(pseudostate !== undefined && { pseudostate }),
    ...(sysml !== undefined && { sysml }),
    ...(technology !== undefined && { technology }),
    ...(shape === 'icon' && icon !== undefined && { icon }),
  }
}

/** The same in the words of the tool `change_box_kind`. */
export interface ChangedTo {
  kind: ElementKind
  shape?: BoxShape
  uml?: { metaclass: UmlMetaclass; kind?: PseudostateKind }
  sysml?: { metaclass: SysmlMetaclass }
  technology?: string
  icon?: string
}

export function changedTo(made: Shape): ChangedTo {
  const { kind, shape, uml, pseudostate, sysml, technology, icon } = kindOfShape(made)
  return {
    kind,
    ...(shape !== undefined && { shape }),
    ...(uml !== undefined && { uml: { metaclass: uml, ...(pseudostate !== undefined && { kind: pseudostate }) } }),
    ...(sysml !== undefined && { sysml: { metaclass: sysml } }),
    ...(technology !== undefined && { technology }),
    ...(icon !== undefined && { icon }),
  }
}

/** "Change kind…" is offered (#58, J122): not for a sticky note nor a port. */
export const kindChanges = (box: Pick<ModelObject, 'shape' | 'uml' | 'sysml'>): boolean => box.shape !== 'stickyNote' && !isPort(box)

/** A kind "Change kind…" offers. */
export type OfferedKind = Shape & {
  /** What it is called, read out and matched: its name and its library ("Container (C4)"). */
  says: string
  /** What the box is now: marked, and picks nothing. */
  now: boolean
  /** Why the box cannot become it, in a sentence: said when it is picked. */
  problem?: string
  /** What it becomes, in the words of the tool `change_box_kind`. */
  to: ChangedTo
}

export interface KindMenu {
  title: string
  says: string
  /** The kinds, grouped by library as "Add shape" shows them. */
  groups: { name: string; shapes: OfferedKind[] }[]
  words: { search: string; list: string; now: string; none: string }
}

export const KIND_WORDS: KindMenu['words'] = { search: 'Find a kind', list: 'Kinds', now: 'Now', none: 'No kind found.' }

/**
 * What "Change kind…" shows for a box on a view (#58, J122): the libraries the workspace uses
 * (`kindLibraries`), a cloud's only when an icon is on a box, since its library is the large icon
 * library. A box kept as drawn (J181) is no kind of ours yet: nothing is what it is now.
 */
export function kindMenu(ws: Workspace, viewId: string, box: ModelObject, icons: () => Iterable<LibraryIcon>): KindMenu | undefined {
  if (!kindChanges(box)) return undefined
  const clouds = ws.model.objects.some((o) => o.shape === 'icon') ? iconLibraries(icons()) : []
  const libraries = kindLibraries(ws, effectiveNotation(ws, viewId), [...SHAPE_LIBRARIES, ...clouds])
  return {
    title: box.svg ? `Convert "${box.name}" to a Drillgram shape` : `Change the kind of "${box.name}"`,
    says: box.svg
      ? 'Pick the shape it is. It keeps its name, place and lines, and is drawn as that shape from then on; undo takes it back to the drawing.'
      : 'Pick what it is. It keeps its name, parts and lines; what the new kind cannot carry goes, and undo takes it back.',
    groups: libraries.map((library) => ({
      name: library.name,
      shapes: library.shapes.map((shape) => {
        const now = box.svg === undefined && isKindOf(box, shape)
        const problem = now ? undefined : kindChangeProblem(ws, box.id, kindOfShape(shape))
        return { ...shape, says: `${shape.label} (${library.name})`, now, ...(problem !== undefined && { problem }), to: changedTo(shape) }
      }),
    })),
    words: KIND_WORDS,
  }
}
