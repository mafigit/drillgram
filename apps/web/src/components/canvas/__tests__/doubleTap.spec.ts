import { describe, expect, it } from 'vitest'
import { clickCounter, isDoubleTap } from '../doubleTap'

describe('isDoubleTap', () => {
  const first = { at: 1000, x: 100, y: 100, click: 7 }

  it('takes a second tap soon after and near the first, the next click on the page', () => {
    expect(isDoubleTap(first, { at: 1300, x: 110, y: 95, click: 8 })).toBe(true)
  })

  it('takes no first tap, a late one or a far one', () => {
    expect(isDoubleTap(undefined, first)).toBe(false)
    expect(isDoubleTap(first, { at: 1501, x: 100, y: 100, click: 8 })).toBe(false)
    expect(isDoubleTap(first, { at: 1100, x: 125, y: 100, click: 8 })).toBe(false)
  })

  it('counts the half second from when the page answered the first tap, on a slow tablet (J8)', () => {
    // Busy 600 ms with the first tap: the second, 200 ms after the page was free again, is the pair's.
    expect(isDoubleTap({ ...first, answered: 1600 }, { at: 1800, x: 100, y: 100, click: 8 })).toBe(true)
    // Half a second after the page answered is too late, as ever.
    expect(isDoubleTap({ ...first, answered: 1600 }, { at: 2101, x: 100, y: 100, click: 8 })).toBe(false)
  })

  it('takes no two taps with another press between them, however quick (J113 on a fast tablet)', () => {
    // The card, its "More actions", the menu's entry, the form's "Add", the card again: 358 ms.
    expect(isDoubleTap(first, { at: 1358, x: 100, y: 100, click: 10 })).toBe(false)
  })
})

describe('clickCounter', () => {
  it('counts every click on the page, also one a button stops on its way up', () => {
    const page = document.createElement('div')
    const button = document.createElement('button')
    button.addEventListener('click', (event) => event.stopPropagation())
    page.append(button)
    document.body.append(page)
    const count = clickCounter(page)
    const before = count()
    button.click()
    page.click()
    expect(count()).toBe(before + 2)
    page.remove()
  })

  it('counts each click once however often it is asked for', () => {
    const page = document.createElement('div')
    document.body.append(page)
    const count = clickCounter(page)
    expect(clickCounter(page)).toBe(count)
    const before = count()
    page.click()
    expect(count()).toBe(before + 1)
    page.remove()
  })
})
