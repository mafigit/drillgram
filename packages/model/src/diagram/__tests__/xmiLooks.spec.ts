import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { nearestFillColour, nearestLineColour, xmiReportText } from '../../index'
// Reading XMI is an entry of its own (J72).
import { readXmiDiagram } from '../../xmiReadEntry'
import { CAMEO_NOTED_XMI, EA_STYLED_XMI, EA_XMI } from '../../uml/testing/xmiFlavours'

// Another tool's XMI true to its looks: the colours its diagram gives boxes and lines where
// Drillgram has a place for them (a box's fill, a line's colour), the notes it shows as notes, and
// what of its looks it cannot keep counted in the report, never dropped without a word.

describe("the looks of another tool's XMI", () => {
  it("keeps Enterprise Architect's fills, the diagram's over the element's own, as the nearest paper", () => {
    const { diagram } = readXmiDiagram(EA_STYLED_XMI)
    const fill = (id: string) => diagram.elements.find((one) => one.id === id)?.fill
    // BCol=13434828 is 0xCCFFCC: red CC, green FF, blue CC; BackColor=10079487 is 0x99CCFF: red FF, green CC, blue 99.
    expect([fill('EAID_CUSTOMER'), fill('EAID_ORDER'), fill('EAID_PARTY')]).toEqual(['green', 'orange', undefined])
  })

  it("keeps the colours of Enterprise Architect's lines, the diagram's over the connector's own", () => {
    const { diagram } = readXmiDiagram(EA_STYLED_XMI)
    expect(diagram.relationships.map((one) => [one.uml?.metaclass, one.colour])).toEqual([
      ['Generalization', 'blue'],
      ['Association', 'red'],
    ])
  })

  it('keeps the notes a diagram shows as notes where it shows them, one linked to its box stuck on it', () => {
    const { diagram, places } = readXmiDiagram(EA_STYLED_XMI)
    const notes = diagram.elements.filter((one) => one.shape === 'stickyNote')
    expect(notes).toEqual([
      { id: 'EAID_FREE', kind: 'box', name: 'Prices in EUR', shape: 'stickyNote' },
      { id: 'EAID_PAID', kind: 'box', name: 'Paid first', shape: 'stickyNote', attachedTo: 'EAID_ORDER' },
    ])
    expect(places).toMatchObject({ EAID_FREE: { x: 360, y: 260, width: 110, height: 40 }, EAID_PAID: { x: 520, y: 80 } })
    // A comment of a box that no diagram shows stays its description.
    expect(diagram.elements.find((one) => one.id === 'EAID_CUSTOMER')?.description).toBe('Buys things')
  })

  it('keeps a comment UMLDI shows as a note stuck on what it annotates, and one it shows nowhere as nothing new', () => {
    const { diagram, places } = readXmiDiagram(CAMEO_NOTED_XMI)
    expect(diagram.elements.filter((one) => one.shape === 'stickyNote')).toEqual([{ id: '_note', kind: 'box', name: 'Checked daily', shape: 'stickyNote', attachedTo: '_order' }])
    expect(places._note).toEqual({ x: 40, y: 200, width: 120, height: 50 })
  })

  it('counts what of the looks it cannot keep in the report', () => {
    const { report } = readXmiDiagram(EA_STYLED_XMI)
    expect(xmiReportText(report)).toBe(
      '5 elements and 2 relationships read, laid out as in the file. 1 border colour left out: a box has no colour of its own for its border in Drillgram. 1 text colour left out: a box has no colour of its own for its text in Drillgram. 1 line width left out: Drillgram draws every line as wide.',
    )
    expect(xmiReportText(readXmiDiagram(CAMEO_NOTED_XMI).report)).toBe(
      '3 elements and 0 relationships read, laid out as in the file. 1 comment skipped: on no diagram and of no box. 1 font of a UML style left out: Drillgram draws every text in its own font.',
    )
  })

  it('says nothing of the looks of a file that gives none', () => {
    expect(xmiReportText(readXmiDiagram(EA_XMI).report)).not.toMatch(/colour|width|font/)
  })

  it('reads any colour Enterprise Architect gives, red in its lowest byte, as the nearest of ours', () => {
    const hex = (n: number) => n.toString(16).padStart(2, '0')
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), (red, green, blue) => {
        const said = red + green * 256 + blue * 65536
        const text = EA_STYLED_XMI.replace('BCol=13434828', `BCol=${said}`).replace('Color=255', `Color=${said}`)
        const { diagram } = readXmiDiagram(text)
        const colour = `#${hex(red)}${hex(green)}${hex(blue)}`
        expect(diagram.elements.find((one) => one.id === 'EAID_CUSTOMER')?.fill).toBe(nearestFillColour(colour))
        expect(diagram.relationships.find((one) => one.uml?.metaclass === 'Association')?.colour).toBe(nearestLineColour(colour))
      }),
      { numRuns: 60 },
    )
  })
})
