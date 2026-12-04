import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { xmiFormat } from '@drillgram/model'
import type { Diagram } from '@drillgram/model'
import * as DIAGRAMS from '../../../../../packages/model/src/uml/testing/xmiDiagrams'
import { xmiProblems } from '../../../../../packages/model/src/uml/testing/xmiSchema'

// The files an independent reader checks (#43, deploy/xmi-check: Eclipse UML2 and OMG's UMLDI): the
// diagram of every slice (uml/testing/xmiDiagrams.ts) as the export writes it, without its layout
// and with one, and a part of no type with a port. Each passes the structural check here; with
// DRILLGRAM_XMI_SAMPLES set to a folder they are written there (deploy/xmi-check/check --samples).
// Here rather than in the model, whose types know no Node: it writes files.

/** Every box of a diagram, its frames too, on a grid, and each line between the middles of its ends. */
function laidOut(diagram: Diagram): Diagram {
  const ids = [...diagram.elements.map((one) => one.id), ...[diagram.boundary, diagram.enclosing].flatMap((one) => (one ? [one.id] : []))]
  const boxes = Object.fromEntries(ids.map((id, at) => [id, { x: 40 + (at % 3) * 260, y: 40 + Math.floor(at / 3) * 160, width: 200, height: 100 }]))
  const middle = (id: string) => ({ x: boxes[id]!.x + 100, y: boxes[id]!.y + 50 })
  return { ...diagram, layout: { boxes, lines: diagram.relationships.map((one) => ({ from: one.from, to: one.to, points: [middle(one.from), middle(one.to)] })) } }
}

const UNTYPED: Diagram = { ...DIAGRAMS.ORDERS, title: 'Untyped', elements: DIAGRAMS.ORDERS.elements.map((one) => (one.id === 'engine' ? { ...one, uml: { metaclass: 'Property' as const } } : one)) }

const SAMPLES: [string, Diagram][] = [
  ...Object.entries(DIAGRAMS).flatMap(([name, diagram]): [string, Diagram][] => [
    [name, diagram],
    [`${name}-layout`, laidOut(diagram)],
  ]),
  ['UNTYPED', UNTYPED],
  ['UNTYPED-layout', laidOut(UNTYPED)],
]

describe('the samples of XMI an independent reader checks (#43)', () => {
  it.each(SAMPLES)('%s passes the structural check', (name, diagram) => {
    const text = xmiFormat.serialize(structuredClone(diagram))
    expect(xmiProblems(text)).toEqual([])
    const folder = process.env.DRILLGRAM_XMI_SAMPLES
    if (folder) {
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, `${name}.xmi`), text)
    }
  })
})
