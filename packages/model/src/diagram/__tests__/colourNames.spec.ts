import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { FILL_COLOUR_HEX, FILL_COLOURS, nearestFillColour, nearestLineColour } from '../model'

// The colours other tools' texts give by name or as rgb() (PlantUML's #LightBlue, Mermaid's
// fill:lightgreen, D2's fill: "rgb(255, 0, 0)"): read as their values are.
describe('colours a file gives by their CSS names or as rgb()', () => {
  it('fills with the nearest of ours, whatever the case of the name', () => {
    expect(nearestFillColour('lightblue')).toBe('blue')
    expect(nearestFillColour('LightGreen')).toBe('green')
    expect(nearestFillColour('#LightCoral'.slice(1))).toBe('red')
    expect(nearestFillColour('gold')).toBe('yellow')
    expect(nearestFillColour('white')).toBeUndefined()
    expect(nearestFillColour('lightgrey')).toBe('grey')
    expect(nearestFillColour('transparent')).toBeUndefined()
    expect(nearestFillColour('no-such-colour')).toBeUndefined()
  })

  it('reads rgb() and rgba(), with commas or spaces, and none at an alpha of 0', () => {
    expect(nearestFillColour('rgb(255, 0, 0)')).toBe('red')
    expect(nearestFillColour('rgba(0,0,255,0.5)')).toBe('blue')
    expect(nearestFillColour('rgb(0 128 0)')).toBe('green')
    expect(nearestFillColour('rgba(0,0,255,0)')).toBeUndefined()
  })

  it('draws lines in the nearest of ours, a grey in none', () => {
    expect(nearestLineColour('crimson')).toBe('red')
    expect(nearestLineColour('OrangeRed')).toBe('orange')
    expect(nearestLineColour('rgb(0, 0, 200)')).toBe('blue')
    expect(nearestLineColour('dimgray')).toBeUndefined()
  })
})

// A pale tint is the colour it is a tint of (Tailwind's sky-100 behind a card is light blue, not
// grey); a pale grey stays grey, and what is all but white is none.
describe('pale fills', () => {
  it('keeps the hue of a pale tint, and a pale grey grey', () => {
    expect(nearestFillColour('#e0f2fe')).toBe('blue')
    expect(nearestFillColour('#eff6ff')).toBe('blue')
    expect(nearestFillColour('honeydew')).toBe('green')
    expect(nearestFillColour('lavenderblush')).toBe('pink')
    expect(nearestFillColour('beige')).toBe('yellow')
    expect(nearestFillColour('#e2e8f0')).toBe('grey')
    expect(nearestFillColour('#e9ecef')).toBe('grey')
    expect(nearestFillColour('#f8f9fa')).toBeUndefined()
    expect(nearestFillColour('ghostwhite')).toBeUndefined()
  })

  it('gives a paper and the same paper paler alike, until it is all but white', () => {
    const hued = FILL_COLOURS.filter((name) => name !== 'grey')
    const mixed = (hex: string, t: number) =>
      `#${[1, 3, 5].map((at) => Math.round(parseInt(hex.slice(at, at + 2), 16) * (1 - t) + 255 * t).toString(16).padStart(2, '0')).join('')}`
    fc.assert(
      fc.property(fc.constantFrom(...hued), fc.integer({ min: 0, max: 100 }), (paper, percent) => {
        const hex = mixed(FILL_COLOUR_HEX[paper], percent / 100)
        const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
        fc.pre(Math.max(r!, g!, b!) - Math.min(r!, g!, b!) >= 14)
        expect(nearestFillColour(hex)).toBe(paper)
      }),
    )
  })
})
