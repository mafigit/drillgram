import { describe, expect, it } from 'vitest'
import { keyList } from '../key'
import { diagramSvg } from '../svg'
import type { Scene } from '../svg'

// A use case diagram (UML 3/15) in the key and in the SVG: the actor and the use case are
// explained, an include and an extend drawn as the canvas draws them.

const measure = (text: string) => text.length * 7

function parse(svg: string): Document {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
  return doc
}

const USE_CASES: Scene = {
  title: 'Container View: Online Shop',
  cards: [
    { x: 0, y: 0, width: 220, height: 120, name: 'Customer', kind: 'person', external: false, icons: [], uml: { metaclass: 'Actor' } },
    { x: 400, y: 0, width: 220, height: 120, name: 'Place order', kind: 'box', shape: 'circle', external: false, icons: [], uml: { metaclass: 'UseCase' } },
    { x: 400, y: 300, width: 220, height: 120, name: 'Pay', kind: 'box', shape: 'circle', external: false, icons: [], uml: { metaclass: 'UseCase' } },
  ],
  connectors: [
    { path: 'M 220 60 L 400 60', points: [{ x: 220, y: 60 }, { x: 400, y: 60 }], uml: { metaclass: 'Association' } },
    { path: 'M 510 120 L 510 300', points: [{ x: 510, y: 120 }, { x: 510, y: 300 }], label: '«include»', labelAt: { x: 510, y: 210 }, uml: { metaclass: 'Include' } },
  ],
  key: { kinds: [], external: false, relationships: false, uml: { classifiers: false, abstract: false, relationships: ['Association', 'Include', 'Extend'], multiplicities: false, actors: true, useCases: true } },
}

describe('the key of a use case diagram', () => {
  it('explains the actor, the use case, the include and the extend', () => {
    const entries = keyList(USE_CASES.key).map((entry) => [entry.id, entry.words, entry.sign])
    expect(entries).toEqual(
      expect.arrayContaining([
        ['uml:actor', 'Actor', { type: 'kind', kind: 'person' }],
        ['uml:use-case', 'Use case', { type: 'shape', shape: 'circle' }],
        ['uml:include', 'Include', { type: 'umlRelationship', kind: 'Include' }],
        ['uml:extend', 'Extend', { type: 'umlRelationship', kind: 'Extend' }],
      ]),
    )
    const ids = keyList(USE_CASES.key).map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('a use case diagram in the SVG', () => {
  const doc = () => parse(diagramSvg(USE_CASES, { measure, icons: new Map() }))

  /** What is drawn of one card: the group its name stands in. */
  const cardOf = (name: string) => {
    const groups = [...doc().querySelectorAll('g')].filter((g) => [...g.children].some((child) => child.tagName === 'text' && child.textContent === name))
    expect(groups, name).toHaveLength(1)
    return groups[0]!
  }

  it('draws an actor that is a person as a person, on a card, with a head over its shoulders', () => {
    const actor = cardOf('Customer')
    expect(actor.querySelector('rect[width="219"][height="119"]')).not.toBeNull()
    const [head] = actor.querySelectorAll('circle')
    expect(head).toBeDefined()
    expect(head!.parentElement!.querySelector('path')).not.toBeNull()
  })

  it('draws a use case as an oval as wide and high as its card, with no corners', () => {
    for (const name of ['Place order', 'Pay']) {
      const useCase = cardOf(name)
      // Half of 220 by 120, less half the width of its line.
      expect(useCase.querySelector('path')?.getAttribute('d'), name).toMatch(/A\s*109\.5[ ,]59\.5 /)
      expect(useCase.querySelector('rect'), name).toBeNull()
      expect(useCase.querySelector('circle'), name).toBeNull()
    }
  })

  it('gives neither a classifier\'s compartments', () => {
    expect(doc().querySelector('[data-uml-card], [data-compartment]')).toBeNull()
  })

  it('draws an include dashed, with an open arrow at the target and its keyword as its label', () => {
    const line = doc().querySelector('path[d="M 510 120 L 510 300"]')!
    expect(line.getAttribute('stroke-dasharray')).toBeTruthy()
    expect(line.getAttribute('marker-end')).toBeNull()
    expect([...doc().querySelectorAll('[data-uml-end]')].map((end) => end.getAttribute('data-uml-end'))).toEqual(['arrow'])
    expect([...doc().querySelectorAll('text')].map((t) => t.textContent)).toEqual(expect.arrayContaining(['«include»', 'Actor', 'Use case', 'Include', 'Extend']))
  })
})
