import { describe, expect, it } from 'vitest'
import type { CardData } from '../../../scene/cards'
import { titleSaid } from '../writtenText'

// The title of a card as it is said (writtenText.ts), from what is painted of it line by line: a word
// too long for its line is broken there, and is one word still.

const card = (more: Partial<CardData>) => ({ name: 'flightController', ...more }) as CardData
const sysml = { metaclass: 'PartUsage', type: 'FlightController', inherited: 'Controller' } as CardData['sysml']

describe('the title of a card', () => {
  it('is said with its words whole: a usage of SysML with its type, a part and an object of UML too', () => {
    expect(titleSaid('^flightController : Flight Controller', card({ sysml }))).toBe('^flightController : FlightController')
    expect(titleSaid('flightController : Flight Controller', card({ uml: { metaclass: 'Property', type: 'FlightController' } as CardData['uml'] }))).toBe('flightController : FlightController')
    expect(titleSaid('flight Controller', card({}))).toBe('flightController')
  })

  it('is what is painted where that says something else', () => {
    expect(titleSaid('Flight Controller', card({}))).toBe('Flight Controller')
    expect(titleSaid('flightControl…', card({ sysml }))).toBe('flightControl…')
  })
})
