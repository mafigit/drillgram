import { factsOf, keyOf, thingOf } from './facts'
import type { Fact, Facts, Shot, Thing } from './facts'
import type { Lost } from './ids'

// Whether a change does the same after the first side's log as it did on its own side
// (bringTogether.ts): what it changed of what the workspace says there, against what it changes
// here. The core has the same in packages/core/src/together/effect.rs.

export type EffectReason =
  /** It changes something the first side deleted, or says something of it. */
  | 'deleted'
  /** It says an old value again and with it undoes what the first side changed: the form of a box. */
  | 'writesBack'
  /** It deletes something of the first side's, or that the first side changed. */
  | 'takesAlong'
  /** It does something else, or nothing, for another reason. */
  | 'otherEffect'

export interface EffectMisfit {
  reason: EffectReason
  /** The fact that differs, by its key: of a thing that is not here, that it is there. */
  about: string
  thing?: Thing
  field?: string
  /** What the first side has there, and what the second says. */
  first?: unknown
  second?: unknown
}

export interface Change {
  before: Shot
  after: Shot
}

/** Facts of a card that a view says itself wherever a change does not: where a new card goes, what makes room for it. */
const isPlace = (fact: Fact) => fact.view !== undefined && (fact.field === 'place' || fact.field === 'size')
/** What a view brings by itself for what is in the model: cards around its frame, lines between its cards. */
const BROUGHT = /^(around|connections)\n/
const AROUND = /^around\n/
const fieldOf = (fact: Fact) => (fact.field === '' ? {} : { field: fact.field.split('\n')[0]! })
const rawOf = (key: 'first' | 'second', fact: Fact | undefined) => (fact?.raw === undefined ? {} : { [key]: fact.raw })
/** The things there are, by origin. */
const thingsIn = ({ all }: Facts) => new Set([...all.values()].flatMap((fact) => (fact.field === '' && fact.view === undefined ? [fact.value] : [])))

/**
 * What does not fit of a change, the first thing found; nothing where it does the same. `lost` are
 * the things it names that are not here, `placed` the boxes it gives a place itself, by origin, and
 * `theirs` what the first side changed. What it writes over of that is no misfit (`Theirs`).
 */
export function misfitOf(own: Change, joint: Change, { lost, placed, theirs }: { lost: readonly Lost[]; placed: ReadonlySet<string>; theirs: Theirs }): EffectMisfit | undefined {
  const [was, is, had, has] = [own.before, own.after, joint.before, joint.after].map(factsOf) as [Facts, Facts, Facts, Facts]
  if (was === is && had === has) return undefined
  const [wasThings, hadThings, hasThings] = [was, had, has].map(thingsIn) as [Set<string>, Set<string>, Set<string>]
  // No change of the workspace reaches a comment: a thread whose card is deleted stays where it is.
  const comments = own.before.threads !== own.after.threads || joint.before.threads !== joint.after.threads
  const passes = (fact: Fact) => !comments && fact.about.kind === 'thread'
  const viewsOwn = (fact: Fact) => isPlace(fact) && !placed.has(fact.names[0]!)

  for (const [key, fact] of is.all) {
    const before = was.all.get(key)
    if (before?.value === fact.value || passes(fact)) continue
    const [there, now] = [had.all.get(key), has.all.get(key)]
    if (now?.value !== fact.value) {
      if (AROUND.test(fact.field) || broughtCard(key, fact)) continue
      if (now && (viewsOwn(fact) || (isPlace(fact) && !was.all.has(cardOf(key, fact))))) continue
      // A thing it names that is on its own side and not here is why.
      const gone = lost[0]?.origin ?? fact.names.find((origin) => wasThings.has(origin) && !hadThings.has(origin))
      if (gone !== undefined) {
        const named = is.all.get(keyOfThing(gone)) ?? was.all.get(keyOfThing(gone))
        return { reason: 'deleted', about: keyOfThing(gone), ...(named && { thing: thingOf(named, is.all.has(keyOfThing(gone)) ? own.after : own.before) }), ...fieldOf(fact) }
      }
      return { reason: 'otherEffect', about: key, thing: thingOf(fact, own.after), ...fieldOf(fact), ...rawOf('first', now ?? there), ...rawOf('second', fact) }
    }
  }
  for (const [key, fact] of was.all) {
    if (is.all.has(key) || passes(fact)) continue
    const [there, now] = [had.all.get(key), has.all.get(key)]
    if (now) {
      if (AROUND.test(now.field) || viewsOwn(now)) continue
      return { reason: 'otherEffect', about: key, thing: thingOf(now, joint.after), ...fieldOf(now), ...rawOf('first', now) }
    }
    if (!there) continue
    // A card's place goes with the card, and that is told; anything else said of a thing is work that goes with it.
    if (theirs.facts.has(key) && !isPlace(there) && !hasThings.has(there.names[0]!)) {
      return { reason: 'takesAlong', about: key, thing: thingOf(there, joint.before), ...fieldOf(there), ...rawOf('first', there) }
    }
  }
  for (const [key, now] of has.all) {
    const there = had.all.get(key)
    if (there?.value === now.value || passes(now)) continue
    const mine = is.all.get(key)
    if (mine && mine.value !== was.all.get(key)?.value) continue
    // Moved aside by the view.
    if (viewsOwn(now)) continue
    if (mine?.value === now.value) return { reason: 'writesBack', about: key, thing: thingOf(there ?? now, there ? joint.before : joint.after), ...fieldOf(now), ...rawOf('first', there), ...rawOf('second', now) }
    if (!there && broughtUp(now)) continue
    return { reason: 'otherEffect', about: key, thing: thingOf(now, joint.after), ...fieldOf(now), ...rawOf('first', there), ...rawOf('second', now) }
  }
  for (const [key, there] of had.all) {
    if (has.all.has(key) || passes(there) || (was.all.has(key) && !is.all.has(key))) continue
    if (BROUGHT.test(there.field) || isPlace(there)) continue
    const goes = there.names.some((origin) => !hasThings.has(origin))
    // A card the view had brought itself goes again when nothing brings it any more; its box stays.
    if (!goes && there.view !== undefined && there.field === '') continue
    if (!goes && is.all.has(key)) return { reason: 'otherEffect', about: key, thing: thingOf(there, joint.before), ...fieldOf(there), ...rawOf('first', there) }
    // Of a thing that stays: an empty field said again.
    return { reason: goes ? 'takesAlong' : 'writesBack', about: key, thing: thingOf(there, joint.before), ...fieldOf(there), ...rawOf('first', there) }
  }
  return otherOrder([was, is, had, has], joint.after)

  /** A card of a box that was there, which this change does not put there itself: the view brought it. */
  function broughtCard(key: string, fact: Fact): boolean {
    const box = fact.names[0]!
    return fact.view !== undefined && !placed.has(box) && wasThings.has(box) && hadThings.has(box) && !has.all.has(cardOf(key, fact))
  }

  /** What a view that is looked at brings up of what the first side put in the model, and what is only on a view this change makes. */
  function broughtUp(fact: Fact): boolean {
    if (fact.view !== undefined || BROUGHT.test(fact.field)) return true
    if (fact.about.kind === 'frame' || fact.about.kind === 'step') return !hadThings.has(joint.after.origins.get(keyOf('view', fact.about.within)) ?? '')
    // The view inside a box, made as soon as something is put there.
    return fact.about.kind === 'view' && fact.names[0]!.startsWith('inside\n') && !hadThings.has(fact.names[0]!)
  }
}

/** The key of the fact that a thing is there, by its origin. */
export const keyOfThing = (origin: string) => `${origin}\n\n\n\n`
const orderOf = (list: string) => `order\n${list}`
/** The key of the card a fact is about. */
const cardOf = (key: string, fact: Fact) => key.slice(0, key.length - fact.field.length)

/** The things of a list that are in all these, in the order of each. */
function amongAll(orders: readonly (readonly string[])[]): string[] {
  const sets = orders.map((order) => new Set(order))
  return orders.map((order) => order.filter((origin) => sets.every((there) => there.has(origin))).join('\n\n'))
}
const thingAt = (origin: string | undefined, facts: Facts, shot: Shot) => {
  const fact = origin === undefined ? undefined : facts.all.get(keyOfThing(origin))
  return fact && thingOf(fact, shot)
}

/** What a change does to the order of a list: things put elsewhere among those both have. */
function otherOrder([was, is, had, has]: [Facts, Facts, Facts, Facts], after: Shot): EffectMisfit | undefined {
  for (const [list, now] of is.orders) {
    const [before, first, joint] = [was.orders.get(list) ?? [], had.orders.get(list) ?? [], has.orders.get(list) ?? []]
    const [a, b, c, d] = amongAll([before, now, first, joint])
    // Something new between those that were there stands where it stood on its own side.
    const made = now.filter((origin) => !before.includes(origin) && !first.includes(origin) && joint.includes(origin))
    const between = made.some((origin) => now.indexOf(origin) < now.length - made.length)
    const [mine, here] = between ? amongAll([now, joint]) : []
    if (d === (a === b ? c : b) && mine === here) continue
    const thing = thingAt(made[0] ?? joint[0], has, after)
    return { reason: 'otherEffect', about: orderOf(list), ...(thing && { thing }), field: 'order' }
  }
  return undefined
}

/** What the first side changed and the second did not have: by its fact's key what it says since, and the lists it put in another order. */
export interface Theirs {
  facts: ReadonlyMap<string, { fact: Fact; value: string | undefined }>
  orders: ReadonlySet<string>
}

/** Keeps what the first side changes (`Theirs`), and which entry of the second wrote over it. */
export class Overwriting {
  readonly facts = new Map<string, { fact: Fact; value: string | undefined }>()
  readonly orders = new Set<string>()
  private readonly by = new Map<string, string | undefined>()

  /** A step of the first side; `both`: one the second has too, whose doing is no more the first's alone. */
  played(before: Shot, after: Shot, both: boolean): void {
    differences(before, after, (key, was, is) => {
      if (both) this.facts.delete(key)
      else this.facts.set(key, { fact: (is ?? was)!, value: is?.value })
    }, (list) => void (both ? this.orders.delete(list) : this.orders.add(list)))
  }

  /** The first side is played: what it came back to is nothing it changed. */
  settle(start: Shot): void {
    const { all } = factsOf(start)
    for (const [key, { value }] of this.facts) if (all.get(key)?.value === value) this.facts.delete(key)
  }

  /** A step of the second side here, by the entry of this id. */
  wrote(before: Shot, after: Shot, entry: string | undefined): void {
    differences(before, after, (key) => void (this.facts.has(key) && this.by.set(key, entry)), (list) => void (this.orders.has(list) && this.by.set(orderOf(list), entry)))
  }

  /** What both changed, and the second's counts: `first` is the workspace before the second's entries, `end` the one after. */
  told(first: Shot, end: Shot): { entry?: string; thing: Thing; field: string; first?: unknown; second?: unknown }[] {
    const [had, has] = [factsOf(first), factsOf(end)]
    const who = (key: string) => (this.by.get(key) === undefined ? {} : { entry: this.by.get(key)! })
    const said = [...this.facts].flatMap(([key, { fact, value }]) => {
      const now = has.all.get(key)
      // A thing that is there or not is told by what is said of it; a comment by the thread itself.
      if (now?.value === value || BROUGHT.test(fact.field) || fact.field === '' || !this.by.has(key)) return []
      return [{ ...who(key), thing: now ? thingOf(now, end) : thingOf(fact, first), field: fact.field.split('\n')[0]!, ...(value !== undefined && rawOf('first', had.all.get(key))), ...rawOf('second', now) }]
    })
    const put = [...this.orders].flatMap((list) => {
      const [one, two] = [had.orders.get(list) ?? [], has.orders.get(list) ?? []]
      const [a, b] = amongAll([one, two])
      const thing = a === b ? undefined : thingAt(two.find((origin) => one.includes(origin)), has, end)
      return thing ? [{ ...who(orderOf(list)), thing, field: 'order' }] : []
    })
    return [...said, ...put]
  }
}

/** What the facts and the lists of two moments differ in. */
function differences(before: Shot, after: Shot, fact: (key: string, was: Fact | undefined, is: Fact | undefined) => void, order: (list: string) => void): void {
  if (before === after) return
  const [was, is] = [factsOf(before), factsOf(after)]
  for (const [key, now] of is.all) if (was.all.get(key)?.value !== now.value) fact(key, was.all.get(key), now)
  for (const [key, gone] of was.all) if (!is.all.has(key)) fact(key, gone, undefined)
  for (const [list, now] of is.orders) {
    const [a, b] = amongAll([was.orders.get(list) ?? [], now])
    if (a !== b) order(list)
  }
}

/** What the entries that were left out made and changed on their own side: what needs them finds it here. */
export class Missing {
  private readonly by = new Map<string, string>()

  /** An entry of this id is left out. */
  left(before: Shot, after: Shot, entry: string): void {
    differences(before, after, (key) => void this.by.set(key, entry), (list) => void this.by.set(orderOf(list), entry))
  }

  /** The entry left out that made or changed what a misfit is about. */
  needed(reason: string, about: string): string | undefined {
    return reason === 'takesAlong' ? undefined : this.by.get(about)
  }
}
