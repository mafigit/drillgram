import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { mermaidFormat, writableAsMermaid } from '../mermaid'
import { DiagramFormatError } from '../model'
import type { Diagram, DiagramElement } from '../model'

// Mermaid's C4Deployment (C4, chapter 8): nested Deployment_Node(alias, label, type, descr) with
// the instances of containers and systems inside them. Mermaid has no instance count: it is
// written at the end of the node's description, "[x1..10]", and read back from there.

describe('Mermaid C4Deployment', () => {
  it('reads Node, Node_L and Node_R as deployment nodes too', () => {
    const text = [
      'C4Deployment',
      '  Node(a, "A") {',
      '    Node_L(b, "B", "Linux") {',
      '      Container(c, "C", "Go", "Serves")',
      '    }',
      '    Node_R(d, "D", "", "Holds data [x3]") {',
      '    }',
      '  }',
    ].join('\n')
    expect(mermaidFormat.parse(text).elements).toEqual([
      { id: 'a', kind: 'deploymentNode', name: 'A' },
      { id: 'b', kind: 'deploymentNode', name: 'B', technology: 'Linux', inside: 'a' },
      { id: 'c', kind: 'container', name: 'C', technology: 'Go', description: 'Serves', inside: 'b' },
      { id: 'd', kind: 'deploymentNode', name: 'D', description: 'Holds data', instances: '3', inside: 'a' },
    ])
  })

  it('refuses a node that is not closed, a frame of another diagram and a relationship to a node', () => {
    expect(() => mermaidFormat.parse('C4Deployment\n  Deployment_Node(a, "A") {\n')).toThrow(DiagramFormatError)
    expect(() => mermaidFormat.parse('C4Deployment\n  System_Boundary(a, "A") {\n  }\n')).toThrow(DiagramFormatError)
    expect(() => mermaidFormat.parse('C4Container\n  Deployment_Node(a, "A") {\n  }\n')).toThrow(DiagramFormatError)
    const toNode: Diagram = {
      level: 'deployment',
      elements: [
        { id: 'a', kind: 'deploymentNode', name: 'A' },
        { id: 'p', kind: 'person', name: 'P' },
      ],
      relationships: [{ from: 'p', to: 'a', label: 'Uses' }],
    }
    expect(() => mermaidFormat.serialize(toNode)).toThrow(DiagramFormatError)
    // The export leaves such a line out, as it does one to a boundary.
    expect(writableAsMermaid(toNode).relationships).toEqual([])
  })

  it('writes an infrastructure node as a container in a deployment diagram, as everywhere in Mermaid', () => {
    const diagram: Diagram = {
      level: 'deployment',
      elements: [
        { id: 'aws', kind: 'deploymentNode', name: 'AWS' },
        { id: 'lb', kind: 'infrastructureNode', name: 'Load balancer', technology: 'ALB', inside: 'aws' },
      ],
      relationships: [],
    }
    expect(mermaidFormat.serialize(writableAsMermaid(diagram))).toContain('    Container(lb, "Load balancer", "ALB")')
  })

  it('refuses a description that would read back as an instance count', () => {
    const diagram: Diagram = { level: 'deployment', elements: [{ id: 'a', kind: 'deploymentNode', name: 'A', description: 'Runs [x2]' }], relationships: [] }
    expect(() => mermaidFormat.serialize(diagram)).toThrow(DiagramFormatError)
  })

  it('reads back what it writes: any nesting, in the order it is written', () => {
    const text = fc.stringMatching(/^[A-Za-z0-9 .,()-]{1,12}$/).filter((s) => s.trim() === s && s !== '')
    const element = fc.record({
      kind: fc.constantFrom('deploymentNode', 'container', 'softwareSystem', 'person') as fc.Arbitrary<DiagramElement['kind']>,
      name: text,
      description: fc.option(text, { nil: undefined }),
      technology: fc.option(text, { nil: undefined }),
      instances: fc.option(fc.constantFrom('3', '1..10', 'N'), { nil: undefined }),
      external: fc.boolean(),
      /** Which node before it this one stands in, if any. */
      inside: fc.option(fc.nat(), { nil: undefined }),
    })
    fc.assert(
      fc.property(fc.array(element, { maxLength: 10 }), fc.array(fc.tuple(fc.nat(), fc.nat(), fc.option(text, { nil: undefined })), { maxLength: 6 }), (drawn, rels) => {
        const elements: DiagramElement[] = []
        drawn.forEach((one, i) => {
          const nodes = elements.filter((e) => e.kind === 'deploymentNode')
          const inside = one.inside === undefined || nodes.length === 0 ? undefined : nodes[one.inside % nodes.length]!.id
          elements.push({
            id: `e${i}`,
            kind: one.kind,
            name: one.name,
            ...(one.description !== undefined && { description: one.description }),
            ...(one.technology !== undefined && one.kind !== 'person' && one.kind !== 'softwareSystem' && { technology: one.technology }),
            ...(one.instances !== undefined && one.kind === 'deploymentNode' && { instances: one.instances }),
            ...(one.external && (one.kind === 'person' || one.kind === 'softwareSystem') && { external: true }),
            ...(inside !== undefined && { inside }),
          })
        })
        const ends = elements.filter((e) => e.kind !== 'deploymentNode')
        const relationships = ends.length === 0 ? [] : rels.map(([a, b, label]) => ({ from: ends[a % ends.length]!.id, to: ends[b % ends.length]!.id, ...(label !== undefined && { label }) }))
        const diagram: Diagram = { level: 'deployment', elements, relationships }
        // Written depth first: each node with what stands in it, then the next.
        const order: DiagramElement[] = []
        const visit = (e: DiagramElement) => {
          order.push(e)
          for (const child of elements.filter((c) => c.inside === e.id)) visit(child)
        }
        for (const top of elements.filter((e) => e.inside === undefined)) visit(top)
        const text = mermaidFormat.serialize(diagram)
        expect(mermaidFormat.parse(text)).toEqual({ ...diagram, elements: order })
        expect(mermaidFormat.serialize(mermaidFormat.parse(text))).toBe(text)
      }),
    )
  })
})
