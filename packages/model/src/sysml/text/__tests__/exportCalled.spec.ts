import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { readSysmlDiagram } from '../index'
import { sysmlFormat } from '../../format'
import { validateDiagram } from '../../../diagram/model'
import type { Diagram, DiagramElement, Relationship } from '../../../diagram/model'
import type { SysmlElement } from '../../model'

// Performs on a drawing (#119): `perform steer;` has no name of its own, and SysML finds it as
// `steer`. So it hides an action of that name further out, and a line to the perform names it so.
// The text names each box so that a reader finds it, and every line comes back to the box it had.

const box = (id: string, name: string, sysml: SysmlElement, inside?: string): DiagramElement => ({ id, kind: 'box', name, ...(inside !== undefined && { inside }), sysml })
const line = (from: string, metaclass: 'Subsetting' | 'Redefinition', to: string): Relationship => ({ from, to, sysml: { metaclass } })
const model = (elements: DiagramElement[], relationships: Relationship[]): Diagram => ({ level: 'context', notation: 'sysmlGeneral', elements, relationships })
/** The boxes of a diagram in the order the text keeps: an owner before its members. */
function orderOf(diagram: Diagram): string[] {
  const order: string[] = []
  const walk = (inside: string | undefined) => {
    for (const element of diagram.elements) {
      if (element.inside !== inside) continue
      order.push(element.id)
      walk(element.id)
    }
  }
  walk(undefined)
  return order
}
/** The lines of a diagram by the places of their boxes in it. */
function linesOf(diagram: Diagram): string[] {
  const order = orderOf(diagram)
  return diagram.relationships.map((one) => `${order.indexOf(one.from)} ${one.sysml?.metaclass} ${order.indexOf(one.to)}`).sort()
}

describe('a perform of no name of its own on a drawing', () => {
  const steer = box('steer', 'steer', { metaclass: 'ActionUsage' })
  const car = box('car', 'car', { metaclass: 'PartUsage' })
  const performs = (id: string, inside: string, what = 'steer') => box(id, 'perform action', { metaclass: 'PerformActionUsage', performs: what }, inside)

  it('hides what it performs: a line there names that with its owners, or from the top', () => {
    const diagram = model([steer, car, performs('p', 'car'), box('again', 'again', { metaclass: 'ActionUsage' }, 'car')], [line('again', 'Subsetting', 'steer')])
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe('action steer;\n\npart car {\n    perform steer;\n    action again :> $::steer;\n}\n')
    expect(linesOf(sysmlFormat.parse(text))).toEqual(linesOf(diagram))
  })

  it('is named by what it performs in a line that runs to it', () => {
    const diagram = model([steer, car, performs('p', 'car'), box('van', 'van', { metaclass: 'PartUsage' }), box('other', 'other', { metaclass: 'ActionUsage' }, 'van')], [line('van', 'Subsetting', 'car'), line('other', 'Redefinition', 'p')])
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('action other :>> steer;')
    expect(linesOf(sysmlFormat.parse(text))).toEqual(linesOf(diagram))
  })

  it('gets a name of its own where a line runs to it and another there is called the same', () => {
    const diagram = model([steer, car, performs('p', 'car'), performs('q', 'car', '$::steer'), box('again', 'again', { metaclass: 'ActionUsage' }, 'car')], [line('again', 'Subsetting', 'q')])
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('perform action perform1 ::> $::steer;')
    expect(text).toContain('action again :> perform1;')
    expect(linesOf(sysmlFormat.parse(text))).toEqual(linesOf(diagram))
  })

  it('gets a name of its own in an imported text where a line drawn to it finds no other', () => {
    const read = sysmlFormat.parse('// Mine.\naction steer;\npart car {\n    perform steer;\n    action again;\n}\npart van :> car {\n    action turn :>> steer;\n}\naction steer2 :> car::steer;\n')
    const id = (name: string) => read.elements.find((element) => element.name === name)!.id
    const [own] = read.elements.filter((element) => element.sysml?.performs === 'steer')
    read.relationships.push(line(id('again'), 'Subsetting', own!.id))
    // Found as steer: nothing is named anew.
    expect(sysmlFormat.serialize(structuredClone(read))).toContain('    perform steer;\n    action again :> steer;\n')
    // At the top, beside the steer it performs, it is not.
    const top = sysmlFormat.parse('// Mine.\naction steer;\nperform steer;\naction again;\n')
    const [, perform, again] = top.elements
    top.relationships.push(line(again!.id, 'Subsetting', perform!.id))
    const text = sysmlFormat.serialize(structuredClone(top))
    expect(text).toBe('// Mine.\naction steer;\nperform action perform1 ::> steer;\naction again :> perform1;\n')
    expect(linesOf(sysmlFormat.parse(text))).toEqual(linesOf(top))
  })
})

const NAMES = ['steer', 'brake', 'Front Wheel', 'drive', 'car', 'turn', 'stop', 'lift', 'van', 'hold']
/** Actions and performs in each other, and headers between them. */
const drawings: fc.Arbitrary<Diagram> = fc
  .tuple(
    fc.array(
      fc.record({
        performs: fc.option(fc.record({ what: fc.nat(NAMES.length), fromTop: fc.boolean() }), { freq: 2 }),
        inside: fc.option(fc.nat(NAMES.length), { freq: 3 }),
      }),
      { minLength: 4, maxLength: NAMES.length, size: 'max' },
    ),
    fc.array(fc.tuple(fc.nat(NAMES.length), fc.nat(NAMES.length), fc.boolean()), { minLength: 3, maxLength: 12, size: 'max' }),
  )
  .map(([boxes, headers]) => {
    const insideOf = (at: number) => (boxes[at]!.inside === null || at === 0 ? undefined : boxes[at]!.inside % at)
    const quoted = (at: number) => (NAMES[at]!.includes(' ') ? `'${NAMES[at]}'` : NAMES[at]!)
    /** What a perform performs, by its names from the top: an action of a name, with owners that have one. */
    const path = (at: number): string[] | undefined => {
      if (boxes[at]!.performs !== null) return undefined
      const owner = insideOf(at)
      const above = owner === undefined ? [] : path(owner)
      return above === undefined ? undefined : [...above, quoted(at)]
    }
    const elements = boxes.map(({ performs }, at): DiagramElement => {
      const target = performs === null ? undefined : path(performs.what % boxes.length)
      const inside = insideOf(at)
      const sysml: SysmlElement = performs === null ? { metaclass: 'ActionUsage' } : { metaclass: 'PerformActionUsage', ...(target !== undefined && { performs: performs.fromTop ? `$::${target.join('::')}` : target.join('::') }) }
      return box(`e${at}`, performs === null ? NAMES[at]! : 'perform action', sysml, inside === undefined ? undefined : `e${inside}`)
    })
    const relationships = headers.flatMap(([a, b, redefines]) => {
      const [from, to] = [a % boxes.length, b % boxes.length]
      return from === to ? [] : [line(`e${from}`, redefines ? 'Redefinition' : 'Subsetting', `e${to}`)]
    })
    return model(elements, relationships)
  })

describe('the names of performs, as properties', () => {
  it('every line of a drawn model comes back to its boxes', () => {
    fc.assert(
      fc.property(drawings, (diagram) => {
        validateDiagram(diagram)
        const text = sysmlFormat.serialize(structuredClone(diagram))
        const read = sysmlFormat.parse(text)
        expect(linesOf(read), text).toEqual(linesOf(diagram))
        expect(readSysmlDiagram(text).leftOut).toEqual([])
        expect(sysmlFormat.serialize(read)).toBe(text)
      }),
      { numRuns: 200 },
    )
  })

  it('every line comes back from an imported text that lines were drawn into and taken out of', () => {
    fc.assert(
      fc.property(drawings, fc.array(fc.constantFrom('stays', 'stays', 'drawn', 'gone'), { minLength: 12, maxLength: 12 }), (diagram, fates) => {
        const only = (...kept: string[]) => diagram.relationships.filter((_, at) => kept.includes(fates[at]!))
        // A text of somebody's own: its comment keeps it, and it is written from itself.
        const edited = sysmlFormat.parse(`// Mine.\n${sysmlFormat.serialize({ ...diagram, relationships: only('stays', 'gone') })}`)
        const [before, now] = [orderOf(diagram), orderOf(edited)]
        const id = (was: string) => now[before.indexOf(was)]!
        edited.relationships = only('stays', 'drawn').map((one) => ({ ...one, from: id(one.from), to: id(one.to) }))
        const text = sysmlFormat.serialize(structuredClone(edited))
        expect(text.startsWith('// Mine.')).toBe(true)
        expect(linesOf(sysmlFormat.parse(text)), text).toEqual(linesOf(edited))
      }),
      { numRuns: 200 },
    )
  })
})
