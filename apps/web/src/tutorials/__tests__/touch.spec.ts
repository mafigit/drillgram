import { describe, expect, it } from 'vitest'
import { forTouch } from '../touch'

// A step's text on a touch screen, when the step has no text of its own for it (#57): a finger
// taps, it does not press or click.

describe('a lesson text for a finger', () => {
  it('taps where the text presses or clicks', () => {
    expect(forTouch('Press **Show me** under this step, then press it again.')).toBe('Tap **Show me** under this step, then tap it again.')
    expect(forTouch('Select it and press [New flow](#show:new-flow).')).toBe('Select it and tap [New flow](#show:new-flow).')
    expect(forTouch('Click an entry of the key; a second press opens it again.')).toBe('Tap an entry of the key; a second tap opens it again.')
    expect(forTouch('By selecting it and pressing **Open**.')).toBe('By selecting it and tapping **Open**.')
  })

  it('taps twice where the text double-clicks', () => {
    expect(forTouch('Double-click Ride Platform; the detail lives one double-click down, double-clicking a system opens it.')).toBe(
      'Double-tap Ride Platform; the detail lives one double-tap down, double-tapping a system opens it.',
    )
  })

  it('leaves the keys of a keyboard and other words alone', () => {
    expect(forTouch('Select it and press Delete, or press *Escape*.')).toBe('Select it and press Delete, or press *Escape*.')
    expect(forTouch('Expressed in an impressive clickstream.')).toBe('Expressed in an impressive clickstream.')
  })
})
