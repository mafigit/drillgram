import { describe, expect, it } from 'vitest'
import { INTERCONNECTION_LINES, junctionTitle } from '@drillgram/model'
import { sysmlDashed, sysmlEndMark, sysmlEnds, sysmlFlowMarks } from '../sysmlEnds'
import { SYSML_LABEL, SYSML_RELATIONSHIP_KINDS, SYSML_RELATIONSHIP_LABEL, drawnAsSysml } from '../sysmlForm'
import { portArrowPath, portArrows } from '../sysmlInterconnection'
import { keyList, sysmlKeyParts } from '../../../export/key'

// The interconnection view on the canvas (SysML 4/10, #96): a flow's arrow, a succession flow
// dashed, a port's direction as an arrow in its square, and the words of the form and the key.

describe('the lines of the interconnection view', () => {
  it('draw a flow with a filled arrow the way its item flows, a succession flow dashed; a connection, an interface and a binding plain', () => {
    expect(sysmlEndMark({ metaclass: 'FlowUsage' }, 'target')).toBe('filled-arrow')
    expect(sysmlEndMark({ metaclass: 'FlowUsage' }, 'source')).toBe('none')
    expect(sysmlEndMark({ metaclass: 'SuccessionFlowUsage' }, 'target')).toBe('filled-arrow')
    for (const metaclass of ['ConnectionUsage', 'InterfaceUsage', 'BindingConnectorAsUsage'] as const) {
      expect([sysmlEndMark({ metaclass }, 'source'), sysmlEndMark({ metaclass }, 'target')]).toEqual(['none', 'none'])
      expect(sysmlDashed({ metaclass })).toBe(false)
    }
    expect(sysmlDashed({ metaclass: 'SuccessionFlowUsage' })).toBe(true)
    expect(sysmlDashed({ metaclass: 'FlowUsage' })).toBe(false)
    const [, target] = sysmlEnds({ metaclass: 'FlowUsage' }, [{ x: 0, y: 0 }, { x: 100, y: 0 }])
    expect(target).toEqual({ side: 'target', mark: 'filled-arrow', path: 'M 100 0 L 88 6 L 88 -6 Z', fill: 'filled' })
  })

  it('are offered in the form of a line, and named in the key, each with what SysML writes', () => {
    for (const metaclass of INTERCONNECTION_LINES) expect(SYSML_RELATIONSHIP_KINDS).toContain(metaclass)
    expect(INTERCONNECTION_LINES.map((metaclass) => SYSML_RELATIONSHIP_LABEL[metaclass])).toEqual(['Connection', 'Interface', 'Binding', 'Flow', 'Succession flow'])
    const key = keyList({ kinds: [], shapes: [], relationships: false, sysml: { definitions: false, usages: false, abstract: false, packages: false, ports: true, directions: true, relationships: ['FlowUsage', 'BindingConnectorAsUsage'] } } as never)
    expect(key.filter((entry) => entry.id.startsWith('sysml:')).map((entry) => [entry.id, entry.words])).toEqual([
      ['sysml:port', "Port: a square on its owner's border"],
      ['sysml:port-direction', 'Port direction: the arrow in its square, into its owner or out of it'],
      ['sysml:flow-usage', 'Flow: of Item, the arrow the way it flows'],
      ['sysml:binding-connector-as-usage', 'Binding: = , both ends the same'],
    ])
    expect(sysmlKeyParts('SuccessionFlowUsage').some((part) => part.dashed)).toBe(true)
    expect(sysmlKeyParts('direction')).toHaveLength(2)
  })
})

describe('an n-ary connection (SysML 4/10\'s gaps)', () => {
  it('is a diamond with its name and type, a line to each end; the form and the key name both', () => {
    expect(drawnAsSysml({ kind: 'box', sysml: { metaclass: 'ConnectionUsage' } })).toBe(false)
    expect(SYSML_LABEL.ConnectionUsage).toBe('Connection (n-ary)')
    expect(SYSML_RELATIONSHIP_LABEL.EndFeatureMembership).toBe('Connection end')
    expect(junctionTitle('hub', { metaclass: 'ConnectionUsage', type: 'Hub' })).toBe('hub : Hub')
    expect(junctionTitle('connection', { metaclass: 'ConnectionUsage' })).toBe('')
    expect(junctionTitle('interface', { metaclass: 'InterfaceUsage', type: 'Bus' })).toBe('«interface» : Bus')
    expect([sysmlEndMark({ metaclass: 'EndFeatureMembership' }, 'source'), sysmlEndMark({ metaclass: 'EndFeatureMembership' }, 'target')]).toEqual(['none', 'none'])
    const key = keyList({ kinds: [], shapes: [], relationships: false, sysml: { definitions: false, usages: false, abstract: false, packages: false, ports: false, junctions: true, relationships: ['EndFeatureMembership'] } } as never)
    expect(key.filter((entry) => entry.id.startsWith('sysml:')).map((entry) => [entry.id, entry.words])).toEqual([
      ['sysml:junction', 'N-ary connection: a diamond, a line to each of its ends'],
      ['sysml:end-feature-membership', 'Connection end: from the diamond of an n-ary connection to one of its ends'],
    ])
  })
})

describe('the flows and messages a connection carries (SysML 4/10\'s gaps)', () => {
  it('are each a small filled arrow along the line, the way it runs, and an entry of the key', () => {
    const marks = sysmlFlowMarks({ metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'message', isReversed: true }] }, [{ x: 0, y: 0 }, { x: 120, y: 0 }])
    expect(marks.map(({ kind, direction }) => [kind, direction])).toEqual([['flow', 'forward'], ['message', 'back']])
    // Each a closed triangle, the first pointing to the target (right), the second back (left), apart.
    const xs = marks.map((mark) => mark.path.match(/-?\d+(\.\d+)?/g)!.map(Number).filter((_, at) => at % 2 === 0))
    expect(marks.every((mark) => mark.path.endsWith('Z'))).toBe(true)
    expect(xs[0]![0]).toBeGreaterThan(Math.max(...xs[0]!.slice(1)))
    expect(xs[1]![0]).toBeLessThan(Math.min(...xs[1]!.slice(1)))
    expect(Math.min(...xs[1]!)).toBeGreaterThanOrEqual(Math.max(...xs[0]!))
    expect(sysmlFlowMarks({ metaclass: 'FlowUsage' }, [{ x: 0, y: 0 }, { x: 120, y: 0 }])).toEqual([])
    const key = keyList({ kinds: [], shapes: [], relationships: false, sysml: { definitions: false, usages: false, abstract: false, packages: false, ports: false, carried: true, relationships: [] } } as never)
    expect(key.filter((entry) => entry.id.startsWith('sysml:')).map((entry) => [entry.id, entry.words])).toEqual([
      ['sysml:carried', 'Flow on a connection: its item on the line, a small arrow the way it flows'],
    ])
  })
})

describe('a port\'s direction', () => {
  it('is an arrow into its owner for in, out of it for out, both for inout, by the side of the border it stands on', () => {
    expect(portArrows('in', 'left')).toEqual(['right'])
    expect(portArrows('in', 'right')).toEqual(['left'])
    expect(portArrows('out', 'right')).toEqual(['right'])
    expect(portArrows('out', 'top')).toEqual(['up'])
    expect(portArrows('in', 'bottom')).toEqual(['up'])
    expect(portArrows('inout', 'left')).toEqual(['right', 'left'])
    expect(portArrows('in', undefined)).toEqual(['right'])
    expect(portArrows(undefined, 'left')).toEqual([])
  })

  it('draws the arrow inside the square', () => {
    expect(portArrowPath('right', 20)).toBe('M 15.6 10 L 4.4 4.4 L 4.4 15.6 Z')
    for (const heading of ['left', 'right', 'up', 'down'] as const) {
      const numbers = portArrowPath(heading, 20).match(/-?\d+(\.\d+)?/g)!.map(Number)
      expect(numbers.every((n) => n >= 0 && n <= 20)).toBe(true)
    }
  })
})
