// UML 9/15 (J110): the object diagram on the box model. An object is a box with the metaclass
// InstanceSpecification: the class it is an instance of (`UmlElement.classifier`, by its name, as
// the type of an attribute is named), and its slots (`UmlElement.slots`), each the name of an
// attribute of that class (`feature`) and its value as written (`value`: `42`, `"Ann"`, `true`).
// It is titled `name : Class`, underlined. A link is a connection with the metaclass Link, typed
// by the association it is an instance of (`UmlConnection.association`, by that association's
// name: its label), with ends as an association's. Nothing here checks that the class or the
// attribute exist: that is for the hints, and for OCL (UML 10/15), which reads the objects through
// `instanceSpecifications` (instanceSpecifications.ts).

/** What a box of an object diagram can be in UML. */
export const UML_INSTANCES = ['InstanceSpecification'] as const
export type UmlInstance = (typeof UML_INSTANCES)[number]

/** What a connection between two objects can be in UML: a link. */
export const UML_LINKS = ['Link'] as const
export type UmlLink = (typeof UML_LINKS)[number]

/** A slot of an object: an attribute of its class, filled in. */
export interface UmlSlot {
  /** The name of the attribute of the object's class it fills: `total`. */
  feature: string
  /** Its value as written, a literal of the attribute's type: `42`, `"Ann"`, `true`, `null`. None: not given. */
  value?: string
}

export function isInstance(metaclass: unknown): metaclass is UmlInstance {
  return typeof metaclass === 'string' && (UML_INSTANCES as readonly string[]).includes(metaclass)
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const said = (value: unknown) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value)
const text = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\s*[\r\n]+\s*/g, ' ').trim()
  return trimmed === '' ? undefined : trimmed
}

/** What is wrong with a slot, in words; nothing when it is well formed. */
export function slotProblem(slot: unknown): string | undefined {
  if (!isObject(slot)) return 'a slot is no slot'
  if (!said(slot.feature)) return 'a slot has no feature'
  if (slot.value !== undefined && typeof slot.value !== 'string') return `the slot ${String(slot.feature)} has a value that is no text`
  if (slot.value !== undefined && !said(slot.value)) return `the slot ${String(slot.feature)} has an empty value`
  return undefined
}

/** A slot as the model keeps it: trimmed, a value only when one is said; none without a feature. */
export function tidySlot(value: unknown): UmlSlot | undefined {
  if (!isObject(value)) return undefined
  const feature = text(value.feature)
  if (feature === undefined) return undefined
  const given = text(value.value)
  return given === undefined ? { feature } : { feature, value: given }
}

/** A slot from what UML writes for it, `total = 42`; `undefined` for what names no feature. */
export function parseSlot(line: string): UmlSlot | undefined {
  const at = line.indexOf('=')
  return tidySlot(at < 0 ? { feature: line } : { feature: line.slice(0, at), value: line.slice(at + 1) })
}

/** A slot as UML writes it: `total = 42`, or its feature alone when it has no value. */
export function printSlot(slot: UmlSlot): string {
  return slot.value === undefined ? slot.feature : `${slot.feature} = ${slot.value}`
}

/** An object's title as UML writes it, underlined: `order1 : Order`; any other box's name. */
export function instanceTitle(box: { name: string; uml?: { metaclass: string; classifier?: string } }): string {
  return isInstance(box.uml?.metaclass) && box.uml.classifier !== undefined ? `${box.name} : ${box.uml.classifier}` : box.name
}

/** What a slot's value is read as: a number, a truth, a text, `null`. */
export type SlotValue = number | boolean | string | null

const INTEGER = /^[+-]?\d+$/
const REAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/

/**
 * A value as the type of its attribute reads it (UML's primitive types): an Integer or a Real a
 * number, an UnlimitedNatural a number or `*` (Infinity), a Boolean `true` or `false`, a String
 * its text without its quotes; `null` is null for any type. Any other type (a class, an
 * enumeration, none) gives the value as written. `undefined`: no value, or one that is no literal
 * of its type (`4.5` of an Integer).
 */
export function slotValue(value: string | undefined, type: string | undefined): SlotValue | undefined {
  if (value === undefined) return undefined
  if (value === 'null') return null
  switch (type) {
    case 'Integer':
      return INTEGER.test(value) ? Number(value) : undefined
    case 'Real':
      return REAL.test(value) ? Number(value) : undefined
    case 'UnlimitedNatural':
      return value === '*' ? Infinity : /^\d+$/.test(value) ? Number(value) : undefined
    case 'Boolean':
      return value === 'true' ? true : value === 'false' ? false : undefined
    case 'String': {
      const quoted = /^"(.*)"$/s.exec(value) ?? /^'(.*)'$/s.exec(value)
      return quoted ? quoted[1]! : value
    }
    default:
      return value
  }
}
