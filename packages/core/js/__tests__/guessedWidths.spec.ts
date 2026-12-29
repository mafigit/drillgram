// A session whose tools guess the widths they lack (src/text/guess.rs, J201: the server, which runs an
// agent's tools without a client) against what Chromium measures: how tall a card is made and where
// Arrange puts the cards, held to limits a little above what was measured. guessedWidths.json has the
// texts, the height apps/web's cardRoom.ts gave each card in Chromium, the widths it measured of the
// labels, and which fonts it drew them in: other fonts would give other numbers, so they are not
// measured anew with each run. `GUESS_RECORD=1` writes it anew.
//
// And that nothing is guessed for anybody else.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import type { Page } from 'playwright-core'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ClientMeasure, TextRole } from '../index'
import { drawnFor } from './byName'
import { probePage, probedRooms } from './cardProbe'
import { AT, changeOf, core } from './sessionWorld'

const FILE = fileURLToPath(new URL('./guessedWidths.json', import.meta.url))
const ENGLISH = 'takes the orders and pays them through the bank, then ships each parcel to its customer'.split(' ')

/**
 * What agents write, by the word: how many of its 40 cards may have another height than in Chromium, by one
 * step of 20 px (`steps`: Burmese by two, as with Chromium's own widths, for the core has no dictionary to
 * break it by), and how far Arrange may put a card from where it stands with Chromium's widths
 * (`Infinity`: a line's label that is a little wider may turn a small diagram round, up to 660 px).
 */
const SCRIPTS: Record<string, { words: string[]; between?: ''; heights: number; moved: number; steps?: number }> = {
  'arrows and signs': { words: [...ENGLISH, '→', '→', '≤', '≥ 3', '✓', '≠', '⇒', '↔', '∞', 'A→B', '⚠'], heights: 2, moved: 20 },
  emoji: { words: [...ENGLISH, '✅', '🚀', '⚠️', '👩‍💻', '🇩🇪', '❌', '🔒'], heights: 1, moved: 20 },
  Japanese: { words: ['注文を受け付けて', '銀行で支払いを処理し、', '発送します。', 'データベース', 'お客様の', 'API', 'サービス', '在庫を更新する'], between: '', heights: 1, moved: 20 },
  Chinese: { words: ['处理订单并', '通过银行付款，', '然后发货。', '数据库', '客户', '服务'], between: '', heights: 1, moved: 20 },
  Korean: { words: '주문을 처리하고 은행을 통해 결제한 후 발송합니다 데이터베이스'.split(' '), heights: 8, moved: 20 },
  Greek: { words: 'Παραγγελίες πελατών πληρώνονται μέσω της τράπεζας και αποστέλλονται όταν η πληρωμή έχει ολοκληρωθεί'.split(' '), heights: 8, moved: 20 },
  Arabic: { words: 'يعالج الطلبات ويدفع عبر البنك ثم يشحن كل طرد إلى العميل'.split(' '), heights: 14, moved: 20 },
  Hebrew: { words: 'מטפל בהזמנות ומשלם דרך הבנק ואז שולח כל חבילה ללקוח'.split(' '), heights: 7, moved: 20 },
  Hindi: { words: 'ऑर्डर संसाधित करता है और बैंक के माध्यम से भुगतान करता है'.split(' '), heights: 2, moved: 20 },
  Thai: { words: ['ประมวลผลคำสั่งซื้อ', 'และชำระเงินผ่านธนาคาร', 'แล้วจัดส่ง'], between: '', heights: 1, moved: Infinity },
  Lao: { words: ['ປະມວນຜົນການສັ່ງຊື້', 'ແລະຊຳລະເງິນຜ່ານທະນາຄານ', 'ແລ້ວຈັດສົ່ງ'], between: '', heights: 7, moved: Infinity },
  Khmer: { words: ['ដំណើរការការបញ្ជាទិញ', 'និងបង់ប្រាក់តាមធនាគារ', 'រួចដឹកជញ្ជូន'], between: '', heights: 5, moved: Infinity },
  Burmese: { words: ['အော်ဒါများကို', 'လုပ်ဆောင်ပြီး', 'ဘဏ်မှတစ်ဆင့်', 'ပေးချေသည်'], heights: 16, moved: Infinity, steps: 2 },
}
const CARDS = 40
const DIAGRAMS = 8
const STEP = 20

interface Recorded {
  browser: string
  scripts: Record<string, { fonts: string[]; cards: [text: string, height: number][]; labels: string[][]; widths: [TextRole, string, number][] }>
}

type Tool = [name: string, args: unknown]
type Placed = { object: string; to: { x: number; y: number }; size: { width: number; height: number } }

const IDS = Array.from({ length: 30 }, (_, i) => `n${i}`)
/** A session on an empty workspace, or on what others did; `guess` as the server opens it. No type offers it: it is the server's. */
function opened(guess: boolean, entries: readonly unknown[] = []): number {
  const handle = core.sessions.open({ entries, notes: true, ...(guess && { guess }) })
  if (typeof handle !== 'number') throw new Error(JSON.stringify(handle))
  return handle
}
/** What calls of tools change, each answered: guessed without a client, else with the client's widths. */
function changesOf(calls: readonly Tool[], measure?: ClientMeasure): Record<string, unknown>[] {
  core.text.forget()
  const session = opened(!measure)
  for (const [name, args] of calls) expect(core.sessions.tool(session, name, args, { at: AT, shortPaths: false }, measure), name).toHaveProperty('answer')
  const { entries } = core.sessions.noted(session, IDS)
  core.sessions.free(session)
  return entries.map((entry) => (entry as unknown as { event: Record<string, unknown> }).event)
}
const cardOf = (description: string): Tool => ['add_box', { name: 'Shop', kind: 'container', description }]
const heightOf = (text: string) => (changesOf([cardOf(text)])[0]!['size'] as { height: number } | undefined)?.height ?? 120
const arranged = (labels: readonly string[], measure?: ClientMeasure) => {
  const lines = [['One', 'Two'], ['Two', 'Three'], ['One', 'Four'], ['Three', 'Four']]
  const boxes = ['One', 'Two', 'Three', 'Four'].map((name): Tool => ['add_box', { name }])
  const changes = changesOf([...boxes, ...lines.map(([from, to], i): Tool => ['add_relationship', { from, to, label: labels[i] }]), ['arrange_diagram', {}]], measure)
  return changes.at(-1)!['cards'] as Placed[]
}

/** Which fonts of the machine Chromium draws a text in, the app's own left out. */
async function fontsOf(page: Page, texts: string): Promise<string[]> {
  await page.evaluate((texts) => {
    const shown = Object.assign(document.createElement('p'), { id: 'fonts', textContent: texts })
    shown.style.font = "11px 'Geist Static', ui-sans-serif, system-ui, sans-serif"
    document.getElementById('fonts')?.remove()
    document.body.append(shown)
    shown.getBoundingClientRect()
  }, texts)
  const client = await page.context().newCDPSession(page)
  await client.send('DOM.enable')
  await client.send('CSS.enable')
  const { root } = await client.send('DOM.getDocument')
  const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#fonts' })
  const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId })
  await client.detach()
  return fonts.filter((font) => !font.isCustomFont).map((font) => font.familyName).sort()
}

/** A card, a diagram's labels and a width each on a line of its own. */
const inLines = (all: Recorded) => `${JSON.stringify(all, (_, value: unknown) => (Array.isArray(value) && !Array.isArray(value[0]) ? `\u0000${JSON.stringify(value)}` : value), 1).replace(/"\\u0000((?:[^"\\]|\\.)*)"/g, (_, row: string) => JSON.parse(`"${row}"`) as string)}\n`

async function record(): Promise<Recorded> {
  const { browser, page } = await probePage(chromium)
  try {
    const roles = new Map(core.text.roles().map((role) => [role.role, role]))
    const scripts: Recorded['scripts'] = {}
    for (const [script, { words, between = ' ' }] of Object.entries(SCRIPTS)) {
      const random = drawnFor(`guessed ${script}`)
      const say = (most: number) => Array.from({ length: 1 + Math.floor(random() * most) }, () => words[Math.floor(random() * words.length)]!).join(between)
      const texts = Array.from({ length: CARDS }, () => say(between === '' ? 12 : 30))
      const labels = Array.from({ length: DIAGRAMS }, () => Array.from({ length: 4 }, () => say(3)))
      const rooms = await probedRooms(page, texts.map((description) => ({ name: 'Shop', kind: 'container', description, icons: 0 })))
      const widths = new Map<string, [TextRole, string, number]>()
      for (const label of labels.flat()) {
        core.text.forget()
        await core.text.layoutLater([{ op: 'width', role: 'label', text: label }], (runs) => page.evaluate((asked) => asked.map(([role, text]) => (window as unknown as { measureIn(role: unknown): (text: string) => number }).measureIn(role)(text)), runs.map(([role, run]) => [roles.get(role)!, run] as const)).then((px) => (runs.forEach(([role, run], i) => widths.set(run, [role, run, Math.round(px[i]! * 100) / 100])), px)))
      }
      scripts[script] = { fonts: await fontsOf(page, words.join(' ')), cards: texts.map((text, i) => [text, rooms[i]!.height]), labels, widths: [...widths.values()] }
    }
    return { browser: `Chromium ${browser.version()}, ${process.platform}`, scripts }
  } finally {
    await browser.close()
  }
}

describe('widths that are guessed, for a server without a client (J201)', () => {
  let recorded: Recorded
  beforeAll(async () => {
    if (process.env['GUESS_RECORD']) writeFileSync(FILE, inLines(await record()))
    recorded = JSON.parse(readFileSync(FILE, 'utf8')) as Recorded
  }, 120_000)

  it.each(Object.entries(SCRIPTS))('make a card as tall as in Chromium, or a step off: %s', (script, { heights, steps = 1 }) => {
    const { cards } = recorded.scripts[script]!
    expect(cards.length).toBe(CARDS)
    const off = cards.map(([text, height]) => heightOf(text) - height)
    const said = `${script}: ${off.filter((by) => by > 0).length} taller, ${off.filter((by) => by < 0).length} lower, of ${CARDS}`
    console.log(said)
    expect(Math.max(...off.map(Math.abs)), said).toBeLessThanOrEqual(steps * STEP)
    expect(off.filter((by) => by !== 0).length, said).toBeLessThanOrEqual(heights)
  })

  it.each(Object.entries(SCRIPTS))('arrange a diagram about as with the widths of Chromium, no card on another: %s', (script, { moved }) => {
    const { labels, widths } = recorded.scripts[script]!
    expect(labels.length).toBe(DIAGRAMS)
    const known = new Map(widths.map(([, run, px]) => [run, px]))
    const measure: ClientMeasure = (runs) => runs.map(([, run]) => { const px = known.get(run); if (px === undefined) throw new Error(`not recorded: ${run}`); return px })
    let most = 0
    for (const four of labels) {
      const [guessed, there] = [arranged(four), arranged(four, measure)]
      expect(guessed.length).toBe(4)
      for (const [i, a] of guessed.entries()) {
        const other = there.find((card) => card.object === a.object)!
        most = Math.max(most, Math.abs(a.to.x - other.to.x), Math.abs(a.to.y - other.to.y))
        for (const b of guessed.slice(i + 1)) {
          const apart = a.to.x + a.size.width <= b.to.x || b.to.x + b.size.width <= a.to.x || a.to.y + a.size.height <= b.to.y || b.to.y + b.size.height <= a.to.y
          expect(apart, JSON.stringify(four)).toBe(true)
        }
      }
    }
    console.log(`${script}: ${most} px at most`)
    expect(most).toBeLessThanOrEqual(moved)
  })

  const STRANGE = 'Orders → bank ✓ 🚀 注文'
  const shown = ([
    { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'Shop', at: { x: 0, y: 0 } },
    { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'Bank', at: { x: 400, y: 0 } },
    { type: 'connected', view: 'landscape', from: 'Shop', to: 'Bank', label: STRANGE },
  ] as Parameters<typeof changeOf>[0][]).map(changeOf)
  const TOOLS: Tool[] = [
    ['add_box', { name: 'New', description: STRANGE }],
    ['edit_box', { box_id: 'Shop', description: STRANGE }],
    ['arrange_diagram', {}],
    ['drag_boxes', { moves: [{ box_id: 'Shop', x: 900, y: 900 }] }],
    ['where_box_lands', { box_id: 'Shop', x: 300, y: 300 }],
    ['import_diagram', { format: 'mermaid', text: `flowchart LR\n  a["A"] -->|"${STRANGE}"| b["B"]` }],
  ]

  it.each(TOOLS)('are guessed where they are asked for, and for nobody else: %s', (name, args) => {
    core.text.forget()
    const before = opened(false, shown)
    const asked = core.sessions.tool(before, name, args, { at: AT, shortPaths: false })
    expect(asked).toHaveProperty('needs')

    const guessing = opened(true, shown)
    expect(core.sessions.tool(guessing, name, args, { at: AT, shortPaths: false })).toHaveProperty('answer')

    // The core keeps the widths a client gave: none that it guessed.
    const after = opened(false, shown)
    expect(core.sessions.tool(after, name, args, { at: AT, shortPaths: false })).toEqual(asked)
    for (const handle of [before, guessing, after]) core.sessions.free(handle)
  })

  it('are not guessed in a picture, which nobody lays out again', () => {
    core.text.forget()
    const signs = opened(true, shown)
    expect(core.sessions.tool(signs, 'export_diagram', { format: 'svg' }, { at: AT, shortPaths: false })).toHaveProperty('needs')
    expect(core.sessions.tool(signs, 'export_diagram', { format: 'mermaid' }, { at: AT, shortPaths: false })).toHaveProperty('answer')
    const plain = opened(true, shown.slice(0, 2))
    expect(core.sessions.tool(plain, 'export_diagram', { format: 'svg' }, { at: AT, shortPaths: false })).toHaveProperty('answer')
    for (const handle of [signs, plain]) core.sessions.free(handle)
  })
})
