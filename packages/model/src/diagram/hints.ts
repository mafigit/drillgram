import { C4_RULES } from './c4Hints'
import { UML_RULES } from '../uml/hints'
import { OCL_RULES } from '../uml/oclRuntime'
import { SYSML_RULES } from '../sysml/hints'
import type { HintSettings, ModelObject, Workspace } from './workspace'

// Hints (#24): like MagicDraw's model validation, but light. A rule set belongs to a shape
// library (C4; UML's well-formedness, `uml/hints.ts`; OCL's constraints, `uml/oclHints.ts`; SysML's, `sysml/hints.ts`) and checks only the
// boxes of that library and the lines between two of them, so a plain box never gets a hint.
// It is on while the workspace uses its shapes, and the workspace can switch it off. A hint never
// refuses an edit: it says what breaks a rule, and why, and can be ignored where it is.

/** How much a hint matters: something missing (`info`), or something that stands where it should not (`warning`). */
export type HintSeverity = 'info' | 'warning'

/** What a hint is about: a box of the model, or a connection. */
export interface HintElement {
  kind: 'object' | 'connection'
  id: string
}

/** What a rule says about one element. */
export interface Hint {
  /** The rule set it comes from (`c4`). */
  ruleSet: string
  /** The rule, unique among all rule sets (`c4.technology`). */
  rule: string
  severity: HintSeverity
  element: HintElement
  /** The view it is about, when it is about a place (an element standing where it should not). */
  view?: string
  /** What is wrong and why, in a sentence. */
  message: string
}

/** A hint as a rule gives it; the engine adds its rule set. */
export type RuleHint = Omit<Hint, 'ruleSet'>

/** A rule: a pure function from the workspace to what it finds. */
export type HintRule = (ws: Workspace) => readonly RuleHint[]

/** The rules of one notation, for the shapes of its library. */
export interface RuleSet {
  /** Kept in the workspace's settings when switched off: never change it. */
  id: string
  /** As the editor says it: "C4". */
  name: string
  /** Whether a box is one of the library's shapes, where its rules apply. The set is on while the workspace has one. */
  owns: (object: ModelObject, ws: Workspace) => boolean
  /** Whether the workspace uses the set, when that is more than having a box it owns (OCL: a constraint). */
  inUse?: (ws: Workspace) => boolean
  rules: readonly HintRule[]
}

const registry = new Map<string, RuleSet>()

/** Register the rule set of a notation; one of the same id is replaced, in its place. */
export function registerRuleSet(set: RuleSet): void {
  registry.set(set.id, set)
}

/** Every rule set there is, C4's first, then UML's, OCL's and SysML's. */
export function ruleSets(): RuleSet[] {
  return [...registry.values()]
}

registerRuleSet(C4_RULES)
registerRuleSet(UML_RULES)
registerRuleSet(OCL_RULES)
registerRuleSet(SYSML_RULES)
export { C4_RULES, UML_RULES, OCL_RULES, SYSML_RULES }

const uses = (ws: Workspace, set: RuleSet) => (set.inUse ? set.inUse(ws) : ws.model.objects.some((object) => set.owns(object, ws)))

/** The rule sets the workspace uses, and whether each is on there. */
export function ruleSetsOf(ws: Workspace, sets: readonly RuleSet[] = ruleSets()): { id: string; name: string; on: boolean }[] {
  const off = new Set(ws.hints?.off ?? [])
  return sets.filter((set) => uses(ws, set)).map((set) => ({ id: set.id, name: set.name, on: !off.has(set.id) }))
}

/** How a hint is named when it is ignored: its rule, its element and, for a hint about a place, the view. */
export function hintKey(hint: Pick<Hint, 'rule' | 'element' | 'view'>): string {
  return `${hint.rule}:${hint.element.kind}:${hint.element.id}${hint.view === undefined ? '' : `@${hint.view}`}`
}

/** The element a key of `hintKey` names. */
function keyElement(key: string): HintElement | undefined {
  const found = /^[^:]+:(object|connection):([^@]+)/.exec(key)
  return found ? { kind: found[1] as HintElement['kind'], id: found[2]! } : undefined
}

/**
 * Every hint of the workspace: of the rule sets it uses and has not switched off, each about a
 * shape of its own library, without the ones ignored. Pure; in the order of the rule sets and
 * their rules.
 */
export function checkWorkspace(ws: Workspace, sets: readonly RuleSet[] = ruleSets()): Hint[] {
  const off = new Set(ws.hints?.off ?? [])
  const ignored = new Set(ws.hints?.ignored ?? [])
  const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
  const connections = new Map(ws.model.connections.map((c) => [c.id, c]))
  return sets.flatMap((set) => {
    if (off.has(set.id) || !uses(ws, set)) return []
    const owned = (id: string) => {
      const object = objects.get(id)
      return object !== undefined && set.owns(object, ws)
    }
    const own = ({ kind, id }: HintElement) => {
      if (kind === 'object') return owned(id)
      const connection = connections.get(id)
      return connection !== undefined && owned(connection.from) && owned(connection.to)
    }
    return set.rules
      .flatMap((rule) => rule(ws))
      .filter((hint) => own(hint.element) && !ignored.has(hintKey(hint)))
      .map(({ rule, severity, element, view, message }): Hint => ({ ruleSet: set.id, rule, severity, element, ...(view !== undefined && { view }), message }))
  })
}

/** The hints about a view: about what stands on it (a card, a connection drawn there), and those about the view itself. */
export function hintsOnView(ws: Workspace, hints: readonly Hint[], viewId: string): Hint[] {
  const view = ws.views.find((v) => v.id === viewId)
  if (!view) return []
  const lines = new Set(view.connections)
  return hints.filter((hint) => {
    if (hint.view !== undefined) return hint.view === viewId
    return hint.element.kind === 'object' ? Object.hasOwn(view.positions, hint.element.id) : lines.has(hint.element.id)
  })
}

/** The workspace with these settings of hints; none left, none kept. */
function withSettings(ws: Workspace, settings: HintSettings): Workspace {
  const off = settings.off ?? []
  const ignored = settings.ignored ?? []
  const { hints: _old, ...rest } = ws
  if (off.length === 0 && ignored.length === 0) return rest
  return { ...rest, hints: { ...(off.length > 0 && { off }), ...(ignored.length > 0 && { ignored }) } }
}

/** Switch a rule set on or off for the workspace. */
export function switchRuleSet(ws: Workspace, ruleSet: string, on: boolean): Workspace {
  const off = ws.hints?.off ?? []
  if (off.includes(ruleSet) !== on) return ws
  return withSettings(ws, { ...ws.hints, off: on ? off.filter((id) => id !== ruleSet) : [...off, ruleSet] })
}

/** Ignore a hint, by its `hintKey`: where it is, for good. */
export function ignoreHint(ws: Workspace, key: string): Workspace {
  const ignored = ws.hints?.ignored ?? []
  if (key.trim() === '' || ignored.includes(key)) return ws
  return withSettings(ws, { ...ws.hints, ignored: [...ignored, key] })
}

/**
 * The settings of hints after any other change: the ones it had, which a change of the model
 * does not touch, without the hints ignored on an element that is gone.
 */
export function keptHintSettings(before: Workspace, after: Workspace): Workspace {
  const settings = Object.hasOwn(after, 'hints') ? after.hints : before.hints
  if (settings === undefined) return after
  const there = (element: HintElement | undefined) =>
    element === undefined ||
    (element.kind === 'object' ? after.model.objects.some((o) => o.id === element.id) : after.model.connections.some((c) => c.id === element.id))
  const ignored = settings.ignored?.filter((key) => there(keyElement(key)))
  const kept = ignored?.length === settings.ignored?.length ? settings : { ...settings, ignored }
  return after.hints === kept ? after : withSettings(after, kept)
}

/** What an ignored hint was about, for the change log: `"API"`, `the connection "Web" to "API"`. */
export function ignoredHintSubject(ws: Workspace, key: string): string {
  const element = keyElement(key)
  const name = (id: string) => `"${ws.model.objects.find((o) => o.id === id)?.name ?? id}"`
  if (element?.kind === 'object') return name(element.id)
  const connection = element && ws.model.connections.find((c) => c.id === element.id)
  return connection ? `the connection ${name(connection.from)} to ${name(connection.to)}` : (element?.id ?? key)
}

/** A rule set's name, by its id. */
export function ruleSetName(id: string): string {
  return registry.get(id)?.name ?? id
}
