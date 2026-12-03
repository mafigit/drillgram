import type { HintRule, RuleHint } from '../diagram/hints'
import type { Workspace } from '../diagram/workspace'
import { specializes } from './profile'
import { box, called, line, lineCalled, listed, names, umlOf } from './hintParts'
import type { UmlObject } from './hintParts'

// The hints of a component diagram and a composite structure (UML 8/15, J109; issue #42), in UML's
// rule set (hints.ts, `UML_RULES`): where a port stands, what the interfaces a box names are, what
// a connector joins. Said, never refused. UML 2.5.1, chapter 11.

/** Whether a box of this metaclass may own ports: a class or a kind of one (a component, a node); UML's EncapsulatedClassifier. */
const ownsPorts = (metaclass: string) => specializes(metaclass, 'Class')

/**
 * A port in no box, or on a box that owns no ports (UML 2.5.1, 11: Port `encapsulated_owner`,
 * "All Ports are owned by an EncapsulatedClassifier"): an interface, an actor, a use case. A port
 * drawn on a part is the port of the part's type, as UML shows it. A port on a box with no
 * UML data is on C4's box, which UML says nothing of.
 */
function portOwner(ws: Workspace): RuleHint[] {
  const byId = new Map(ws.model.objects.map((o) => [o.id, o]))
  return umlOf(ws).objects.flatMap((port): RuleHint[] => {
    if (port.uml.metaclass !== 'Port') return []
    if (port.parent === undefined) {
      return [{
        rule: 'uml.port-owner',
        severity: 'info',
        element: box(port.id),
        message: `${called(port)} stands in no box: UML gives a port to the class, component or node it belongs to`,
      }]
    }
    const owner = byId.get(port.parent)
    if (owner?.uml === undefined || owner.uml.metaclass === 'Property' || ownsPorts(owner.uml.metaclass)) return []
    return [{
      rule: 'uml.port-owner',
      severity: 'warning',
      element: box(port.id),
      message: `${called(port)} is on ${called(owner as UmlObject)}: UML gives ports to classes, components and nodes, and shows them on parts`,
    }]
  })
}

/**
 * An interface provided or required by its name, when the box of that name is no interface (UML
 * 2.5.1, 11: what a component, a class or a port provides and requires are Interfaces). A name no box
 * has is an interface by its name alone (J109), and one interface of that name settles it.
 */
function providedInterface(ws: Workspace): RuleHint[] {
  const { objects } = umlOf(ws)
  return objects.flatMap((o) =>
    (['provided', 'required'] as const).flatMap((side) =>
      (o.uml[side] ?? []).flatMap((name): RuleHint[] => {
        const named = objects.filter((other) => other.name === name)
        if (named.length === 0 || named.some((other) => other.uml.metaclass === 'Interface')) return []
        return [{
          rule: 'uml.provided-interface',
          severity: 'warning',
          element: box(o.id),
          message: `${called(o)} ${side === 'provided' ? 'provides' : 'requires'} '${name}', which is ${called(named[0]!)}, no interface: UML provides and requires interfaces only`,
        }]
      }),
    ),
  )
}

/** Whether a box may be the end of a connector: a part or a port, or a class or component drawn for its part (UML 2.5.1, 11: the notation of components). */
const connectable = (end: UmlObject) => end.uml.metaclass === 'Port' || end.uml.metaclass === 'Property' || ownsPorts(end.uml.metaclass)

/**
 * A connector with an end that is no part or port (UML 2.5.1, 11: a ConnectorEnd's role is a
 * ConnectableElement): an actor, a use case, an interface, an object. Two components wired
 * directly are the parts they stand for, as the component diagram of UML 2.5.1 draws them.
 */
function connectorEnd(ws: Workspace): RuleHint[] {
  return umlOf(ws).lines.flatMap(({ line: l, from, to }): RuleHint[] => {
    if (l.uml.metaclass !== 'Connector') return []
    const stray = [from, to].filter((end) => !connectable(end))
    if (stray.length === 0) return []
    const which = stray.length === 1 ? 'which is no part or port' : 'which are no parts or ports'
    return [{
      rule: 'uml.connector-end',
      severity: 'warning',
      element: line(l.id),
      message: `${lineCalled(l, from, to)} ends at ${listed(stray.map(called))}, ${which}: UML's connector joins parts and ports, or the components that stand for them`,
    }]
  })
}

/**
 * An assembly whose end that requires names no interface its end that provides names (UML 2.5.1,
 * 11: an assembly connector joins a required interface to the provided one). From what
 * requires to what provides, as Drillgram draws it; with none said on an end, nothing is known.
 */
function assemblyInterfaces(ws: Workspace): RuleHint[] {
  return umlOf(ws).lines.flatMap(({ line: l, from, to }): RuleHint[] => {
    if (l.uml.metaclass !== 'Connector' || l.uml.kind !== 'assembly') return []
    const [required, provided] = [from.uml.required ?? [], to.uml.provided ?? []]
    if (required.length === 0 || provided.length === 0 || required.some((name) => provided.includes(name))) return []
    return [{
      rule: 'uml.assembly-interfaces',
      severity: 'warning',
      element: line(l.id),
      message: `${lineCalled(l, from, to)} is an assembly of '${from.name}', which requires ${names(required)}, and '${to.name}', which provides ${names(provided)}: UML's assembly joins an interface required to the same interface provided`,
    }]
  })
}

/**
 * A delegation that crosses no border (UML 2.5.1, 11, ConnectorKind `delegation`: it joins a
 * port of a box to the parts inside it that do the work): neither end is a port of a box that the
 * other end stands in, as a part of it or a port of such a part. Either way round.
 */
function delegationBorder(ws: Workspace): RuleHint[] {
  const byId = new Map(ws.model.objects.map((o) => [o.id, o]))
  /** Whether `outer` is a port of a box that `inner` stands in, or is a port of a part of. */
  const crosses = (outer: UmlObject, inner: UmlObject) => {
    if (outer.uml.metaclass !== 'Port' || outer.parent === undefined) return false
    const home = inner.uml.metaclass === 'Port' && inner.parent !== undefined ? [inner.parent, byId.get(inner.parent)?.parent] : [inner.parent]
    return home.includes(outer.parent)
  }
  return umlOf(ws).lines.flatMap(({ line: l, from, to }): RuleHint[] => {
    if (l.uml.metaclass !== 'Connector' || l.uml.kind !== 'delegation' || crosses(from, to) || crosses(to, from)) return []
    return [{
      rule: 'uml.delegation-border',
      severity: 'warning',
      element: line(l.id),
      message: `${lineCalled(l, from, to)} is a delegation that crosses no border: UML's delegation joins a port of a box to a part or port inside that box`,
    }]
  })
}

/** The rules of ports and connectors, in UML's rule set. */
export const STRUCTURE_RULES: readonly HintRule[] = [portOwner, providedInterface, connectorEnd, assemblyInterfaces, delegationBorder]
