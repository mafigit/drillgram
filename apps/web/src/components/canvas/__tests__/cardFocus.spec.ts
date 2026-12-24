import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { alongToolbar, nearestThatWay, rovingCards } from '../cardFocus'
import type { Direction } from '../cardFocus'
import type { Box } from '../geometry'

const card = (x: number, y: number, id = `${x},${y}`) => ({ id, box: { x, y, width: 220, height: 110 } })
const middle = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
const DIRECTIONS: Direction[] = ['left', 'right', 'up', 'down']
/** How far a card lies that way from `from`, and aside; positive `ahead` where it lies that way. */
const offset = (from: Box, to: Box, direction: Direction) => {
  const [a, b] = [middle(from), middle(to)]
  const along = direction === 'left' || direction === 'right' ? 'x' : 'y'
  const aside = along === 'x' ? 'y' : 'x'
  const sign = direction === 'right' || direction === 'down' ? 1 : -1
  return { ahead: (b[along] - a[along]) * sign, aside: Math.abs(b[aside] - a[aside]) }
}

describe('nearestThatWay', () => {
  it('goes to the card beside or under it in a row and a column', () => {
    const [a, b, c, d] = [card(0, 0, 'a'), card(300, 0, 'b'), card(0, 200, 'c'), card(300, 200, 'd')]
    const all = [a, b, c, d]
    expect(nearestThatWay(a.box, all, 'right')?.id).toBe('b')
    expect(nearestThatWay(a.box, all, 'down')?.id).toBe('c')
    expect(nearestThatWay(d.box, all, 'left')?.id).toBe('c')
    expect(nearestThatWay(d.box, all, 'up')?.id).toBe('b')
    expect(nearestThatWay(a.box, all, 'left')).toBeUndefined()
    expect(nearestThatWay(a.box, all, 'up')).toBeUndefined()
  })

  it('prefers the card in line to a nearer one far aside', () => {
    // b is further right but level; c is nearer along x but far below.
    const [a, b, c] = [card(0, 0, 'a'), card(400, 0, 'b'), card(250, 300, 'c')]
    expect(nearestThatWay(a.box, [a, b, c], 'right')?.id).toBe('b')
  })

  const boxes = fc.array(fc.record({ x: fc.integer({ min: -2000, max: 2000 }), y: fc.integer({ min: -2000, max: 2000 }) }), { minLength: 1, maxLength: 12 })

  it('goes only that way, to none nearer by its measure, and to none only where nothing lies that way', () => {
    fc.assert(
      fc.property(boxes, fc.constantFrom(...DIRECTIONS), (at, direction) => {
        const cards = at.map(({ x, y }, index) => card(x, y, String(index)))
        const [from] = cards
        const to = nearestThatWay(from!.box, cards, direction)
        const ahead = cards.filter((other) => offset(from!.box, other.box, direction).ahead > 0.5)
        if (!to) return ahead.length === 0
        const cost = (other: (typeof cards)[number]) => {
          const { ahead: along, aside } = offset(from!.box, other.box, direction)
          return along + 2 * aside
        }
        return ahead.includes(to) && ahead.every((other) => cost(other) >= cost(to) - 1e-9)
      }),
    )
  })

  it('never goes to the card it starts from', () => {
    fc.assert(
      fc.property(boxes, fc.constantFrom(...DIRECTIONS), (at, direction) => {
        const cards = at.map(({ x, y }, index) => card(x, y, String(index)))
        return nearestThatWay(cards[0]!.box, cards, direction) !== cards[0]
      }),
    )
  })
})

describe('rovingCards', () => {
  const canvas = () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <div class="canvas-card" data-id="a" tabindex="0"><button>Open</button><span tabindex="0">hint</span></div>
      <div class="canvas-card" data-id="b" tabindex="0"><button>Open</button><button tabindex="-1">x</button></div>`
    return root
  }
  const tabs = (root: Element) => [...root.querySelectorAll('.canvas-card, .canvas-card *')].map((element) => element.getAttribute('tabindex'))

  it('keeps one card and what is on it in Tab, the others out', () => {
    const root = canvas()
    expect(rovingCards(root, 'b')).toBe('b')
    expect(tabs(root)).toEqual(['-1', '-1', '-1', '0', null, '-1'])
  })

  it('gives back what it took when the card is the current one again', () => {
    const root = canvas()
    rovingCards(root, 'b')
    rovingCards(root, 'a')
    expect(tabs(root)).toEqual(['0', null, '0', '-1', '-1', '-1'])
    // The button that was -1 of its own stays so.
    rovingCards(root, 'b')
    expect(tabs(root)).toEqual(['-1', '-1', '-1', '0', null, '-1'])
  })

  it('looks into the cards something came or went on alone, and into those that take Tab over, as if into all of them', () => {
    const button = fc.record({ on: fc.nat(5), stop: fc.constantFrom('', ' tabindex="0"', ' tabindex="-1"') })
    const step = fc.record({ current: fc.nat(6), came: fc.array(button, { maxLength: 3 }), anew: fc.option(fc.nat(5), { nil: undefined }) })
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 6 }), (steps) => {
        const card = (at: number) => `<div class="canvas-card" data-id="${at}" tabindex="-1"><button>Open</button></div>`
        const [some, all] = [document.createElement('div'), document.createElement('div')]
        for (const root of [some, all]) root.innerHTML = [0, 1, 2, 3, 4, 5].map(card).join('')
        rovingCards(some, '0')
        rovingCards(all, '0')
        for (const { current, came, anew } of steps) {
          const touched = [some, all].map((root) => {
            if (anew !== undefined) root.children[anew]!.outerHTML = card(anew)
            for (const { on, stop } of came) root.children[on]!.insertAdjacentHTML('beforeend', `<button${stop}>x</button>`)
            return new Set([...(anew === undefined ? [] : [root.children[anew]!]), ...came.map(({ on }) => root.children[on]!)])
          })
          const before = [...some.children].findIndex((one) => one.getAttribute('tabindex') === '0')
          const looked = new Set<number>()
          for (const [at, one] of [...some.children].entries()) {
            const ask = one.querySelectorAll
            one.querySelectorAll = (what: string) => (looked.add(at), ask.call(one, what))
          }
          expect(rovingCards(some, String(current), touched[0])).toBe(rovingCards(all, String(current)))
          expect(some.innerHTML).toBe(all.innerHTML)
          const now = [...some.children].findIndex((one) => one.getAttribute('tabindex') === '0')
          for (const at of looked) expect(new Set([before, now, anew, ...came.map(({ on }) => on)])).toContain(at)
        }
      }),
    )
  })

  it('asks for no list of all cards while the current one stays: of 5,000 that come some with each frame, all were looked through in each', () => {
    const root = canvas()
    rovingCards(root, 'b')
    root.insertAdjacentHTML('beforeend', '<div class="canvas-card" data-id="c" tabindex="-1"><button>Open</button></div>')
    const gone = document.createElement('div')
    gone.innerHTML = '<div class="canvas-card" data-id="d" tabindex="0"></div>'
    const lists = vi.spyOn(root, 'querySelectorAll')
    expect(rovingCards(root, 'b', new Set([root.lastElementChild!, gone.firstElementChild!]))).toBe('b')
    expect(lists).not.toHaveBeenCalled()
    expect(tabs(root)).toEqual(['-1', '-1', '-1', '0', null, '-1', '-1', '-1'])
    // One that is off the canvas again is none of its cards.
    expect(gone.firstElementChild!.getAttribute('tabindex')).toBe('0')
  })

  it('takes the first card where the current one is gone', () => {
    const root = canvas()
    expect(rovingCards(root, 'gone')).toBe('a')
    expect(rovingCards(document.createElement('div'), 'a')).toBeUndefined()
  })
})

describe('alongToolbar', () => {
  const bar = () => {
    const root = document.createElement('div')
    root.innerHTML = '<button>Open</button><button disabled>Edit</button><button>Icons</button><button>More</button>'
    document.body.append(root)
    return root
  }
  // jsdom lays nothing out: every button counts as shown.
  const shown = (root: Element) => root.querySelectorAll('button').forEach((button) => (button.getClientRects = () => [{}] as unknown as DOMRectList))

  it('goes along the buttons that can be pressed, and stops at the ends', () => {
    const root = bar()
    shown(root)
    const [open, , icons, more] = root.querySelectorAll('button')
    expect(alongToolbar(root, open!, 'ArrowRight')).toBe(icons)
    expect(alongToolbar(root, icons!, 'ArrowLeft')).toBe(open)
    expect(alongToolbar(root, more!, 'ArrowRight')).toBe(more)
    expect(alongToolbar(root, open!, 'End')).toBe(more)
    expect(alongToolbar(root, null, 'ArrowRight')).toBe(open)
    expect(alongToolbar(root, open!, 'Tab')).toBeUndefined()
  })
})
