import type { ElementKind } from './model'
import type { RuleHint, RuleSet } from './hints'
import { effectiveNotation, isDeploymentNode, isInfrastructureNode, viewTitle } from './workspace'
import type { ModelObject, View, Workspace } from './workspace'

// C4's rules as hints (#24): what docs/agents/c4.md says every diagram needs, and its open gaps 3
// and 4. C4 is a shape library of the editor, not its rules: these say what is missing, they
// never refuse anything, and they look at C4's shapes only.

/** The kinds of the C4 library. */
const C4_KINDS: ReadonlySet<ElementKind> = new Set(['person', 'softwareSystem', 'container', 'component', 'infrastructureNode', 'deploymentNode'])

/** Each kind as the site names it (c4.md: "Use the site's names in the UI"). */
const NAME: Partial<Record<ElementKind, string>> = {
  person: 'Person',
  softwareSystem: 'Software System',
  container: 'Container',
  component: 'Component',
  infrastructureNode: 'Infrastructure Node',
  deploymentNode: 'Deployment Node',
}

const isC4 = (object: ModelObject | undefined): object is ModelObject => object !== undefined && C4_KINDS.has(object.kind)
const blank = (text: string | undefined) => (text ?? '').trim() === ''
const called = (object: ModelObject) => `${NAME[object.kind]} '${object.name}'`
const box = (id: string) => ({ kind: 'object', id }) as const
const line = (id: string) => ({ kind: 'connection', id }) as const

/** An object and the boxes it stands in, nearest first. */
function chain(objects: ReadonlyMap<string, ModelObject>, id: string): ModelObject[] {
  const found: ModelObject[] = []
  const seen = new Set<string>()
  for (let at = objects.get(id); at && !seen.has(at.id); at = at.parent === undefined ? undefined : objects.get(at.parent)) {
    seen.add(at.id)
    found.push(at)
  }
  return found
}

/**
 * Whether a view is where C4 draws deployment: an added view of a box or the Overview (J51, the
 * "Deployment" view of an environment), or the view inside a deployment or infrastructure node
 * (J83). A first view ("Structure") and a flow (J13) are none.
 */
export function isDeploymentView(ws: Workspace, view: View): boolean {
  if (view.flow) return false
  if (view.name !== undefined) return true
  const scope = ws.model.objects.find((o) => o.id === view.scope)
  return isDeploymentNode(scope) || isInfrastructureNode(scope)
}

/** 1. Every relationship says what it is for (c4.md, open gap 3). */
function relationshipLabel(ws: Workspace): RuleHint[] {
  const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
  return ws.model.connections.flatMap((c): RuleHint[] => {
    const [from, to] = [objects.get(c.from), objects.get(c.to)]
    if (!isC4(from) || !isC4(to) || !blank(c.label)) return []
    return [{
      rule: 'c4.relationship-label',
      severity: 'info',
      element: line(c.id),
      message: `Relationship '${from.name}' to '${to.name}' has no label: C4 asks every relationship to say what it is for`,
    }]
  })
}

/** 2. A relationship between containers says its technology or protocol. */
function relationshipTechnology(ws: Workspace): RuleHint[] {
  const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
  return ws.model.connections.flatMap((c): RuleHint[] => {
    const [from, to] = [objects.get(c.from), objects.get(c.to)]
    if (from?.kind !== 'container' || to?.kind !== 'container' || !blank(c.technology)) return []
    return [{
      rule: 'c4.relationship-technology',
      severity: 'info',
      element: line(c.id),
      message: `Relationship '${from.name}' to '${to.name}' has no technology: C4 asks for the protocol between containers`,
    }]
  })
}

/** 3. Every container and component says its technology. */
function technology(ws: Workspace): RuleHint[] {
  return ws.model.objects.flatMap((o): RuleHint[] => {
    if ((o.kind !== 'container' && o.kind !== 'component') || !blank(o.technology)) return []
    const kind = o.kind === 'container' ? 'container' : 'component'
    return [{ rule: 'c4.technology', severity: 'info', element: box(o.id), message: `${called(o)} has no technology: C4 asks for one on every ${kind}` }]
  })
}

/** 4. Every element has a short description. */
function description(ws: Workspace): RuleHint[] {
  return ws.model.objects.flatMap((o): RuleHint[] => {
    if (!isC4(o) || !blank(o.description)) return []
    return [{ rule: 'c4.description', severity: 'info', element: box(o.id), message: `${called(o)} has no description: C4 asks every element for a short one` }]
  })
}

/** 5. Infrastructure and deployment nodes stand on deployment views only. */
function deploymentOnly(ws: Workspace): RuleHint[] {
  return ws.model.objects.flatMap((o): RuleHint[] => {
    if (!isInfrastructureNode(o) && !isDeploymentNode(o)) return []
    return ws.views.flatMap((view): RuleHint[] => {
      if (!Object.hasOwn(view.positions, o.id) || isDeploymentView(ws, view)) return []
      return [{
        rule: 'c4.deployment-only',
        severity: 'warning',
        element: box(o.id),
        view: view.id,
        message: `${called(o)} stands on '${viewTitle(ws, view.id)}', which is no deployment view: C4 draws it on deployment diagrams only`,
      }]
    })
  })
}

/** 6. A container is a part of a software system, a component a part of a container. */
function outside(ws: Workspace): RuleHint[] {
  const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
  return ws.model.objects.flatMap((o): RuleHint[] => {
    const holder = o.kind === 'container' ? 'softwareSystem' : o.kind === 'component' ? 'container' : undefined
    if (holder === undefined || chain(objects, o.id).slice(1).some((above) => above.kind === holder)) return []
    const [kind, of] = o.kind === 'container' ? ['container', 'Software System'] : ['component', 'Container']
    return [{
      rule: 'c4.outside',
      severity: 'warning',
      element: box(o.id),
      message: `${called(o)} stands in no ${of}: C4 makes every ${kind} a part of one`,
    }]
  })
}

/**
 * 7. "Directly connected" (c4.md, open gap 4): a person or software system on a Container or
 * Component diagram (the first view inside a software system or a container) is connected to
 * something on it: a card there, a part of the opened box, or the box itself (a line to the frame).
 */
function directlyConnected(ws: Workspace): RuleHint[] {
  const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
  return ws.views.flatMap((view): RuleHint[] => {
    const scope = objects.get(view.scope ?? '')
    if (view.name !== undefined || view.flow || (scope?.kind !== 'softwareSystem' && scope?.kind !== 'container')) return []
    const diagram = scope.kind === 'softwareSystem' ? 'Container' : 'Component'
    /** Where an end of a connection stands on this view: its card, the frame, or nowhere. */
    const at = (id: string) => {
      for (const o of chain(objects, id)) {
        if (o.id === scope.id) return scope.id
        if (Object.hasOwn(view.positions, o.id)) return o.id
      }
      return undefined
    }
    return Object.keys(view.positions).flatMap((id): RuleHint[] => {
      const card = objects.get(id)
      if ((card?.kind !== 'person' && card?.kind !== 'softwareSystem') || chain(objects, id).some((o) => o.id === scope.id)) return []
      const connected = ws.model.connections.some((c) => {
        const [from, to] = [at(c.from), at(c.to)]
        return (from === id && to !== undefined && to !== id) || (to === id && from !== undefined && from !== id)
      })
      if (connected) return []
      return [{
        rule: 'c4.directly-connected',
        severity: 'warning',
        element: box(id),
        view: view.id,
        message: `${called(card)} is connected to nothing on '${viewTitle(ws, view.id)}': a ${diagram} diagram shows only the people and software systems directly connected to it`,
      }]
    })
  })
}

const inC4 = new WeakMap<Workspace, ReadonlySet<string>>()
/** The boxes on a view drawn in C4, its own notation or one taken on (J128): "Any shapes" is free drawing. */
function shownInC4(ws: Workspace): ReadonlySet<string> {
  let shown = inC4.get(ws)
  if (!shown) {
    shown = new Set(ws.views.filter((view) => effectiveNotation(ws, view.id) === 'c4').flatMap((view) => Object.keys(view.positions)))
    inC4.set(ws, shown)
  }
  return shown
}

/** C4's rule set: on while a view drawn in C4 shows one of C4's shapes. */
export const C4_RULES: RuleSet = {
  id: 'c4',
  name: 'C4',
  owns: (object, ws) => C4_KINDS.has(object.kind) && shownInC4(ws).has(object.id),
  rules: [relationshipLabel, relationshipTechnology, technology, description, deploymentOnly, outside, directlyConnected],
}
