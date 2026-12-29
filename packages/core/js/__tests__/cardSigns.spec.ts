// The room of a card in scripts and signs no font of the core draws (#119, #105), against apps/web's
// own cardRoom.ts in Chromium: emoji, ideographs, kana, Hangul, Thai and its neighbours, a soft hyphen
// and spaces of a width of their own. Until 2026-12-29 the core gave such a card no height, so that a
// box with a tick in its description could not be saved in the iPad and iPhone app.
//
// Emoji and wide spaces are as in Chromium on every card, but for a slash after another script (`SLASHED`).
// The rest is held to a number of cards, just above the most measured (2026-12-29) in two sets of fonts, as
// no font of the app draws these scripts and each machine falls back to its own: a desktop's (Chinese 8 rooms
// and 12 sizes, Japanese 6 and 7), and the image's bin/ci-check runs in (Khmer, Lao and Burmese 113 and 187,
// Thai 215 and 345). It is a step of the grid (20 px), in Japanese, Khmer, Lao and Burmese up to two, in Thai
// up to four: the browsers break the last four between words they find in a dictionary, which the core has
// not, so it fills each line. A card a step off is better than a box that is not saved.
import { chromium } from 'playwright-core'
import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CardText } from '../index'
import { drawnFor } from './byName'
import { cardOf, kindOf } from './cardKinds'
import { coreFits, coreRooms, probePage, probedFits, probedRooms } from './cardProbe'
import { core } from './sessionWorld'

/** Words in each script, and how many of its cards may have another room, and of the sizes asked another answer, than in Chromium; and by how many steps a room (one, where it is not said). */
const SCRIPTS: Record<string, { words: string[]; rooms: number; fits: number; steps?: number }> = {
  emoji: { words: ['✓', '✔️', '⚠️', '😀', '👩‍👩‍👧', '🇩🇪', '❤️', '🚀', '1️⃣', '☎', '★', '✅', '👍🏽'], rooms: 0, fits: 0 },
  'wide spaces': { words: ['a\u2003b', 'x\u2009y', '5\u2005km', 'a\u2002'], rooms: 0, fits: 0 },
  Chinese: { words: ['数据库', '订单服务', '支付', '用户，下单。', '「网关」', '中', '（可选）', '价格：￥5'], rooms: 10, fits: 14 },
  Japanese: { words: ['注文', 'サービス', 'データベース', 'っ', 'ー', 'カート。', '支払い、', '「注文」', '々', 'ｶﾅ'], rooms: 8, fits: 9, steps: 2 },
  Korean: { words: ['주문', '서비스', '데이터베이스', '결제를', '합니다.'], rooms: 4, fits: 4 },
  'soft hyphens': { words: ['Daten\u00adbank\u00adverbindung', 'Zahlungs\u00addienst'], rooms: 12, fits: 11 },
  'Khmer, Lao and Burmese': { words: ['ការបញ្ជាទិញ', 'ဝန်ဆောင်မှု', 'ລະບົບ'], rooms: 125, fits: 205, steps: 2 },
  Thai: { words: ['คำสั่งซื้อ', 'ระบบชำระเงินออนไลน์', 'ลูกค้า', 'ฐานข้อมูล'], rooms: 235, fits: 370, steps: 4 },
}
const CARDS = 900
const KINDS = ['plain', 'markdown', 'uml', 'sysml', 'code', 'table'] as const
/** The one step of the grid a card's height is whole numbers of. */
const STEP = 20
/** What a card may still answer instead of a room: none of it is of a script. */
const STILL_UNPORTED = ['a block of code wider than the card']

/**
 * A slash before a Latin letter, with nothing but signs since a letter of another script ("Москва ✔️://example.com",
 * "数据/a"). Chromium shapes the signs with the letters before them, so the slash is no longer kerned with the letter
 * after it, up to 0.49 px; the core shapes what one font draws together, and a line that just fits breaks in the page.
 * It is nothing of an emoji: they are counted by themselves where every other card has the room it has in the page.
 */
const SLASHED = /(?!\p{Script=Latin})\p{L}[\p{Script=Common}\p{Script=Inherited}]*\/\p{Script=Latin}/u
const slashed = (card: CardText) => SLASHED.test(`${card.name}\n${card.description ?? ''}`)
/** The most of these cards, and of the sizes asked of them, that may be otherwise: 1 and 1 were (2026-12-29). */
const SLASHED_MOST = 2

/** A text with some of its words in a script, one or two together; its Greek always, which slanted is as wide otherwise (`slantedElsewhere`). */
function written(random: () => number, words: readonly string[], text: string): string {
  const one = () => words[Math.floor(random() * words.length)]!
  return text.replace(/[A-Za-zÀ-žΑ-ωА-я—-]{2,}/g, (word) => (word === 'Αθήνα' || random() < 0.4 ? one() + (random() < 0.5 ? one() : '') : word))
}
function cardsIn(script: string, words: readonly string[]): CardText[] {
  const random = drawnFor(`signs ${script}`)
  return Array.from({ length: CARDS }, (_, i) => {
    const card = cardOf(random, KINDS[i % KINDS.length]!)
    return { ...card, name: written(random, words, card.name), ...(card.description !== undefined && { description: written(random, words, card.description) }) }
  })
}

describe('the room of a card in signs no font of the core draws (#119)', () => {
  let browser: Browser
  let page: Page
  beforeAll(async () => {
    ;({ browser, page } = await probePage(chromium))
  }, 60_000)
  afterAll(() => browser?.close())

  it.each(Object.entries(SCRIPTS))('is as in Chromium but for the few cards said: %s', async (script, { words, rooms, fits, steps = 1 }) => {
    const cards = cardsIn(script, words)
    const answers = await coreRooms(core, page, cards)
    const why = new Set(answers.flatMap((answer) => ('unported' in answer ? [answer.unported] : [])))
    expect([...why].filter((one) => !STILL_UNPORTED.includes(one))).toEqual([])

    const laid = cards.flatMap((card, i) => ('unported' in answers[i]! ? [] : [{ card, ours: answers[i] as { height: number } }]))
    const theirs = await probedRooms(page, laid.map(({ card }) => card))
    const strict = rooms === 0
    const all = laid.flatMap(({ card, ours }, i) => (ours.height === theirs[i]!.height ? [] : [{ card, by: ours.height - theirs[i]!.height }]))

    const apart = all.filter(({ card }) => !(strict && slashed(card)))
    expect(all.length - apart.length, 'cards with a slash after another script').toBeLessThanOrEqual(SLASHED_MOST)

    // Whether all of it shows: at the room it has in the page, a step lower, and in a narrower card.
    const asked = laid.flatMap(({ card }, i) => {
      const { height } = theirs[i]!
      return [{ width: 220, height }, { width: 220, height: height - STEP }, { width: 160, height: height + STEP }].map((size) => ({ card, size }))
    })
    const shows = await coreFits(core, page, asked)
    const inPage = (await probedFits(page, asked.map(({ card, size }) => ({ card, sizes: [size] })))).flat()
    const answered = shows.filter((answer) => typeof answer === 'boolean').length
    const wrong = asked.filter((_, i) => typeof shows[i] === 'boolean' && shows[i] !== inPage[i])
    const otherwise = wrong.filter(({ card }) => !(strict && slashed(card)))
    expect(wrong.length - otherwise.length, 'sizes of cards with a slash after another script').toBeLessThanOrEqual(SLASHED_MOST)

    const most = Math.max(0, ...apart.map(({ by }) => Math.abs(by)))
    const said = `${script}: ${laid.length} of ${cards.length} cards, ${apart.length} of another room (${apart.filter(({ by }) => by > 0).length} higher, ${most} px at most); ${answered} sizes, ${otherwise.length} answered otherwise`
    console.log(said)
    expect(laid.length, said).toBeGreaterThan(CARDS * 0.95)
    expect(answered, said).toBeGreaterThan(CARDS * 2.8)
    expect(apart.length, `${said}\n${apart.slice(0, 5).map(({ card, by }) => `${by} px, a ${kindOf(card)}: ${JSON.stringify(card).slice(0, 300)}`).join('\n')}`).toBeLessThanOrEqual(rooms)
    expect(otherwise.length, `${said}\n${otherwise.slice(0, 5).map(({ card, size }) => `${size.width} × ${size.height}: ${JSON.stringify(card).slice(0, 300)}`).join('\n')}`).toBeLessThanOrEqual(fits)
    expect(most, said).toBeLessThanOrEqual(steps * STEP)
  }, 180_000)
})
