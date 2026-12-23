import { describe, expect, it } from 'vitest'
import { CARD_SELECTOR } from '../../components/canvas/things'
import { TOUR_STEPS } from '../steps'
import type { TourScene } from '../steps'

const SCENE: TourScene = { at: 'overview', objects: 22, connections: 23, typing: false }
const steps = TOUR_STEPS
const step = (id: string) => {
  const found = steps.find((known) => known.id === id)
  if (!found) throw new Error(`The tour has no step "${id}"`)
  return found
}
const done = (id: string, now: Partial<TourScene>, before: Partial<TourScene> = {}) => step(id).done!({ ...SCENE, ...now }, { ...SCENE, ...before })
const words = (text: string) => text.split(/\s+/).filter(Boolean).length

describe('TOUR_STEPS', () => {
  it('begins with a welcome and ends with a goodbye, both in the middle of the screen', () => {
    expect(steps[0]!.id).toBe('welcome')
    expect(steps.at(-1)!.id).toBe('done')
    expect(steps[0]!.target).toBeUndefined()
    expect(steps.at(-1)!.target).toBeUndefined()
  })

  it('has five steps between them (#92): open a box, what is inside, back by the breadcrumb, add a shape, connect two', () => {
    expect(steps.slice(1, -1).map((known) => known.id)).toEqual(['open', 'inside', 'back', 'add', 'connect'])
  })

  it('says each thing in about 40 words at most, for a mouse and for a finger (#92)', () => {
    for (const known of steps) {
      for (const text of [known.text, known.touch ?? known.text]) expect(words(text), known.id).toBeLessThanOrEqual(40)
    }
  })

  it('points at something in every step between, and names each step once', () => {
    for (const between of steps.slice(1, -1)) expect(between.target?.length, between.id).toBeGreaterThan(0)
    expect(new Set(steps.map((known) => known.id)).size).toBe(steps.length)
  })

  it('says something in every step', () => {
    for (const known of steps) {
      expect(known.title, known.id).not.toBe('')
      expect(known.text.length, known.id).toBeGreaterThan(20)
    }
  })

  it('lights the box to open and the bar over it together, so that its card stands clear of both (#92)', () => {
    expect(step('open').target).toEqual([`${CARD_SELECTOR}[aria-label="Web Shop"]`, '[role="toolbar"][aria-label="Selected card"]'])
    expect(step('open').select).toBe('Web Shop')
  })

  it('knows that the box was opened, and that the way back was taken', () => {
    expect(done('open', { at: 'overview' })).toBe(false)
    expect(done('open', { at: 'inside' })).toBe(true)
    expect(done('back', { at: 'inside' }, { at: 'inside' })).toBe(false)
    expect(done('back', { at: 'overview' }, { at: 'inside' })).toBe(true)
  })

  it('begins a step where the step before it led', () => {
    const after = (id: string) => steps[steps.indexOf(step(id)) + 1]!
    expect(step('open').at).toBe('overview')
    expect(after('open').at).toBe('inside')
    expect(step('back').at).toBe('inside')
    expect(after('back').at).toBe('overview')
  })

  it('knows that a shape was added and that two cards were connected', () => {
    expect(done('add', {})).toBe(false)
    expect(done('add', { objects: 23 })).toBe(true)
    expect(done('connect', { objects: 23 })).toBe(false)
    expect(done('connect', { connections: 24 })).toBe(true)
  })

  it('brings the two cards to connect near on every screen, the lit one selected for its handle (#92)', () => {
    expect(step('connect').near).toEqual({ cards: ['Customer', 'Web Shop'], everywhere: true })
    expect(step('connect').select).toBe('Customer')
    expect(step('connect').handle).toBe(true)
    expect(step('connect').side).toBe('away')
    // The box to open alone on a phone; elsewhere the box with the cards around it, not the whole
    // landscape, far enough out for the bar over the selected card (J157).
    expect(step('open').near).toEqual({ cards: ['Web Shop'], wide: ['Customer', 'Web Shop', 'Order Management', 'Support Desk'], most: 0.85 })
  })

  it('is about C4 and free drawing: no step speaks of UML (J117)', () => {
    for (const known of steps) expect(`${known.title} ${known.text}`, known.id).not.toMatch(/\bUML\b/)
  })

  it('speaks of fingers where the screen is worked with one: no keys, no mouse', () => {
    for (const known of steps) {
      expect(known.touch ?? known.text, known.id).not.toMatch(/\b(Ctrl|Cmd|click|double-click|right-click|Shift|Scroll|hover)\b/i)
    }
  })

  it('says only what is true of the app (#92): the line of the box is dashed, and no step speaks of a glow or a button for Clear', () => {
    for (const known of steps) {
      for (const text of [known.text, known.touch ?? '']) {
        expect(text, known.id).not.toMatch(/red line/i)
        expect(text, known.id).not.toMatch(/glow/i)
        expect(text, known.id).not.toMatch(/its button in the top bar/i)
      }
    }
    expect(step('inside').text).toMatch(/dashed line/)
  })

  it('says at the end that the bookshop was a workspace of its own, and where the tour is again', () => {
    expect(steps[0]!.text).toContain('five short steps')
    expect(step('done').text).toContain('your own diagram')
    expect(step('done').text).toContain('"More"')
  })
})
