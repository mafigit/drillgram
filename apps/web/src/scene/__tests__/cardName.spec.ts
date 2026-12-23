import { expect, it } from 'vitest'
import { cardName } from '../cardName'
import type { DisplayItem } from '../display'

// The name of a card as the canvas has it (cardName.ts), ten px a letter.

const linesOf = (name: string, room: number) => cardName(name, room, (text) => 10 * text.replaceAll('\u200b', '').length).at(0, 0) as Extract<DisplayItem, { type: 'text' }>[]

it('says of a line that ends inside a word that the word goes on in the next', () => {
  const lines = linesOf('flight : FlightController of the drone', 150)
  expect(lines.map(({ text }) => text)).toEqual(['flight : Flight', 'Controller of', 'the drone'])
  expect(lines.map(({ data }) => data)).toEqual([{ 'goes-on': '' }, undefined, undefined])
  expect(linesOf('Online Shop', 60).map(({ data }) => data)).toEqual([undefined, undefined])
})
