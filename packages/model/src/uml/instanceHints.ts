import type { HintRule, RuleHint } from '../diagram/hints'
import type { Workspace } from '../diagram/workspace'
import { specializes, stereotypeFor } from './profile'
import { slotValue, printSlot } from './instance'
import { classifierAttributes } from './instanceSpecifications'
import { ancestry, box, called, generalsOf, line, lineCalled, listed, umlOf } from './hintParts'
import type { UmlObject } from './hintParts'

// The hints of an object diagram and a deployment diagram (UML 9/15, J110; issue #42), in UML's
// rule set (hints.ts, `UML_RULES`): an object of a classifier there is, its slots, its links; a
// «device» on a node. Said, never refused. An object names its classifier, a slot its attribute, a
// link its association by their names (instance.ts): here is where those names are checked.

/** What an object's classifier's name means: the classifier of that name; else what else has it; else nothing. */
function classifierNamed(objects: readonly UmlObject[], name: string): { classifier?: UmlObject; other?: UmlObject } {
  const named = objects.filter((o) => o.name === name)
  const classifier = named.find((o) => specializes(o.uml.metaclass, 'Classifier'))
  return classifier ? { classifier } : named[0] ? { other: named[0] } : {}
}

const isObject = (o: UmlObject) => o.uml.metaclass === 'InstanceSpecification'

/**
 * An object of a classifier the workspace does not have (UML 2.5.1, 9: an InstanceSpecification's
 * classifier is a Classifier): none of that name (info, something missing), or a box of that name
 * that is no classifier (a package). An object of no classifier is UML's too.
 */
function instanceClassifier(ws: Workspace): RuleHint[] {
  const { objects } = umlOf(ws)
  return objects.filter(isObject).flatMap((o): RuleHint[] => {
    const name = o.uml.classifier
    if (name === undefined) return []
    const { classifier, other } = classifierNamed(objects, name)
    if (classifier) return []
    return [{
      rule: 'uml.instance-classifier',
      severity: other ? 'warning' : 'info',
      element: box(o.id),
      message: other
        ? `${called(o)} is of '${name}', which is ${called(other)}, no classifier: UML's object is an instance of a classifier`
        : `${called(o)} is of '${name}', which the workspace has no classifier of: UML's object is an instance of a classifier`,
    }]
  })
}

/** Each object with the classifier it is of, when there is one, and that classifier's attributes. */
function typedObjects(ws: Workspace) {
  const { objects } = umlOf(ws)
  return objects.filter(isObject).flatMap((o) => {
    const classifier = o.uml.classifier === undefined ? undefined : classifierNamed(objects, o.uml.classifier).classifier
    return classifier ? [{ o, classifier, attributes: classifierAttributes(ws.model, classifier.id) }] : []
  })
}

/**
 * A slot of an attribute the object's classifier has not, its own or one it specializes (UML 2.5.1,
 * 9: InstanceSpecification `defining_feature`); an attribute filled in two slots
 * (`structural_feature`). An object of a classifier the workspace does not have is
 * `uml.instance-classifier`'s.
 */
function slotFeature(ws: Workspace): RuleHint[] {
  return typedObjects(ws).flatMap(({ o, classifier, attributes }) => {
    const slots = o.uml.slots ?? []
    const unknown = slots.filter((slot) => !attributes.some((a) => a.name === slot.feature)).map((slot): RuleHint => ({
      rule: 'uml.slot-feature',
      severity: 'warning',
      element: box(o.id),
      message: `${called(o)} has a slot '${slot.feature}', which ${called(classifier)} has no attribute of: UML fills a slot for an attribute of the object's classifier`,
    }))
    const counts = new Map<string, number>()
    for (const slot of slots) counts.set(slot.feature, (counts.get(slot.feature) ?? 0) + 1)
    const twice = [...counts].filter(([, count]) => count > 1).map(([feature, count]): RuleHint => ({
      rule: 'uml.slot-feature',
      severity: 'warning',
      element: box(o.id),
      message: `${called(o)} has ${count} slots '${feature}': UML fills an attribute in one slot`,
    }))
    return [...unknown, ...twice]
  })
}

/**
 * A slot's value that is no literal of its attribute's type (UML 2.5.1, 9: a slot's values
 * are of its feature's type): `4.5` of an Integer, `yes` of a Boolean. UML's primitive types only
 * (`slotValue`); any value of another type is as written, `null` of any.
 */
function slotValueOfType(ws: Workspace): RuleHint[] {
  return typedObjects(ws).flatMap(({ o, attributes }) =>
    (o.uml.slots ?? []).flatMap((slot): RuleHint[] => {
      const type = attributes.find((a) => a.name === slot.feature)?.type
      if (slot.value === undefined || type === undefined || slotValue(slot.value, type) !== undefined) return []
      return [{
        rule: 'uml.slot-value',
        severity: 'warning',
        element: box(o.id),
        message: `${called(o)} has '${printSlot(slot)}', which is no ${type}, the type of '${slot.feature}': UML wants a value of the attribute's type`,
      }]
    }),
  )
}

/** A link with an end that is no object (UML 2.5.1, 9 and 11: a link is an instance specification of an association, its ends objects). */
function linkEnd(ws: Workspace): RuleHint[] {
  return umlOf(ws).lines.flatMap(({ line: l, from, to }): RuleHint[] => {
    if (l.uml.metaclass !== 'Link') return []
    const stray = [from, to].filter((end) => !isObject(end))
    if (stray.length === 0) return []
    return [{
      rule: 'uml.link-end',
      severity: 'warning',
      element: line(l.id),
      message: `${lineCalled(l, from, to)} ends at ${listed(stray.map(called))}, ${stray.length === 1 ? 'which is no object' : 'which are no objects'}: UML's link joins objects`,
    }]
  })
}

/**
 * A link between objects that is of no association, of one the workspace does not have, or of one
 * that does not join the objects' classes, or classes they specialize (UML 2.5.1, 9 and 11: a link is
 * an instance of an association, its ends instances of the association's ends' types). The
 * association is named by its label, as the link keeps it.
 */
function linkAssociation(ws: Workspace): RuleHint[] {
  const { objects, lines } = umlOf(ws)
  const general = generalsOf(lines)
  const classOf = (o: UmlObject) => (o.uml.classifier === undefined ? undefined : classifierNamed(objects, o.uml.classifier).classifier)
  return lines.flatMap(({ line: l, from, to }): RuleHint[] => {
    if (l.uml.metaclass !== 'Link' || !isObject(from) || !isObject(to)) return []
    const called_ = lineCalled(l, from, to)
    const hint = (severity: RuleHint['severity'], message: string): RuleHint[] => [{ rule: 'uml.link-association', severity, element: line(l.id), message }]
    const name = l.uml.association
    if (name === undefined) return hint('info', `${called_} names no association: UML's link is an instance of an association`)
    const associations = lines.filter(({ line: a }) => a.uml.metaclass === 'Association' && a.label === name)
    if (associations.length === 0) return hint('warning', `${called_} is of '${name}', which the workspace has no association of: UML's link is an instance of an association`)
    const [a, b] = [classOf(from), classOf(to)]
    if (!a || !b) return []
    const [up, down] = [ancestry(general, a.id), ancestry(general, b.id)]
    const joins = associations.some(({ line: c }) => (up.has(c.from) && down.has(c.to)) || (up.has(c.to) && down.has(c.from)))
    return joins
      ? []
      : hint('warning', `${called_} is of '${name}', which does not join '${a.name}' and '${b.name}', the classes of its objects: UML's link joins objects of the classes its association joins`)
  })
}

/**
 * «device» on what is no node (UML 2.5.1, 19, Device: a Node of physical hardware, drawn
 * as a node with «device»; an execution environment is a node of software beside it). Drillgram
 * has no metaclass Device: a node with the stereotype «device» is one, as an import reads it. A
 * stereotype «device» a profile of the workspace defines is that profile's to judge.
 */
function device(ws: Workspace): RuleHint[] {
  return umlOf(ws).objects.flatMap((o): RuleHint[] => {
    if (!(o.uml.stereotypes ?? []).includes('device') || o.uml.metaclass === 'Node' || stereotypeFor(ws, o.id, 'device')) return []
    return [{
      rule: 'uml.device',
      severity: 'warning',
      element: box(o.id),
      message: `${called(o)} has «device»: UML's device is a node of hardware, so «device» goes on a node only`,
    }]
  })
}

/** The rules of objects, slots, links and devices, in UML's rule set. */
export const INSTANCE_RULES: readonly HintRule[] = [instanceClassifier, slotFeature, slotValueOfType, linkEnd, linkAssociation, device]
