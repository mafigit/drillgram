import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { FAR_NAME_MOST, LEGIBLE_LABEL } from '../farLabels'
import { INSIDE_BOX, farInsideFont, insideForm } from '../insideList'
import { INSIDE_SHOWN } from '../types'

// Zoomed far out, what runs inside a deployment node (J83) is never drawn too small to read: its
// boxes are drawn at LEGIBLE_LABEL px of the screen or more, as many of the first names as the
// card has room for whole, then how many more; with no room for a name, how many there are; with
// no room even for that, nothing (the selected card's bar names them).

/** A made-up font: every letter 0.55 em wide. */
const measure = (text: string) => text.length * 0.55
/** How wide a box with a name is at `font`, px of the diagram: its letters, its padding, its border. */
const boxWidth = (name: string, font: number) => measure(name) * font + 2 * INSIDE_BOX.padX * font + 2 * INSIDE_BOX.border
const names = ['DNS', 'Load Balancer', 'CDN', 'Managed PostgreSQL', 'Kubernetes Cluster', 'Managed MQTT Broker', 'Object Storage']

describe('farInsideFont', () => {
  it('is LEGIBLE_LABEL px of the screen or more, in steps of 2, never larger than a far name', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.05, max: 0.9, noNaN: true }), (zoom) => {
        const font = farInsideFont(zoom)
        if (font === undefined) {
          expect(LEGIBLE_LABEL / zoom).toBeGreaterThan(FAR_NAME_MOST - 2)
          return
        }
        expect(font * zoom).toBeGreaterThanOrEqual(LEGIBLE_LABEL - 1e-9)
        expect(font).toBeLessThanOrEqual(FAR_NAME_MOST)
        expect(font % 2).toBe(0)
      }),
    )
  })

  it('takes the course numbers: 16 px at the Live view on a laptop, 24 in its opened region, none on a tablet there', () => {
    expect(farInsideFont(0.692)).toBe(16)
    expect(farInsideFont(0.418)).toBe(24)
    expect(farInsideFont(0.285)).toBeUndefined()
  })
})

describe('insideForm', () => {
  it('names the first four and counts the rest where the card has room for them', () => {
    expect(insideForm(names, 10, { width: 400, height: 200 }, measure)).toEqual({ names: INSIDE_SHOWN, more: 3 })
    expect(insideForm(names.slice(0, 2), 10, { width: 400, height: 200 }, measure)).toEqual({ names: 2, more: 0 })
  })

  it('names fewer, and counts the rest, where the card has room for one row', () => {
    // One row of 16 px boxes: 1.4 em and the border high.
    const row = INSIDE_BOX.line * 16 + 2 * INSIDE_BOX.padY * 16 + 2 * INSIDE_BOX.border
    const shown = insideForm(names, 16, { width: 210, height: row + 1 }, measure)
    expect(shown).toEqual({ names: 1, more: 6 })
  })

  it('says how many there are where no name fits whole', () => {
    expect(insideForm(['Lock Gateway Pod'], 24, { width: 210, height: 60 }, measure)).toEqual({ count: 1 })
  })

  it('shows nothing where not even the count fits', () => {
    expect(insideForm(names, 24, { width: 210, height: 15 }, measure)).toBeUndefined()
    expect(insideForm(names, 24, { width: 40, height: 200 }, measure)).toBeUndefined()
  })

  const anyNames = fc.array(fc.string({ minLength: 1, maxLength: 24 }), { minLength: 1, maxLength: 9 })
  const anyRoom = fc.record({ width: fc.integer({ min: 0, max: 400 }), height: fc.integer({ min: 0, max: 200 }) })
  const anyFont = fc.integer({ min: 6, max: 17 }).map((half) => half * 2)

  it('never cuts a name short, nor shows more than the first four, nor more rows than the card holds', () => {
    fc.assert(
      fc.property(anyNames, anyFont, anyRoom, (inside, font, room) => {
        const form = insideForm(inside, font, room, measure)
        if (!form || 'count' in form) return
        expect(form.names).toBeGreaterThanOrEqual(1)
        expect(form.names).toBeLessThanOrEqual(Math.min(inside.length, INSIDE_SHOWN))
        expect(form.more).toBe(inside.length - form.names)
        for (const name of inside.slice(0, form.names)) expect(boxWidth(name, font)).toBeLessThanOrEqual(room.width)
        expect(INSIDE_BOX.line * font + 2 * INSIDE_BOX.padY * font + 2 * INSIDE_BOX.border).toBeLessThanOrEqual(room.height)
      }),
    )
  })

  it('shows as much or more on a larger card', () => {
    const amount = (form: ReturnType<typeof insideForm>) => (!form ? 0 : 'count' in form ? 1 : 1 + form.names)
    fc.assert(
      fc.property(anyNames, anyFont, anyRoom, fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), (inside, font, room, wider, taller) => {
        const larger = { width: room.width + wider, height: room.height + taller }
        expect(amount(insideForm(inside, font, larger, measure))).toBeGreaterThanOrEqual(amount(insideForm(inside, font, room, measure)))
      }),
    )
  })
})
