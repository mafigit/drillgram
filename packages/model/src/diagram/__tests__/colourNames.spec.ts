import { describe, expect, it } from 'vitest'
import { nearestFillColour, nearestLineColour } from '../model'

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
