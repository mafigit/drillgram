// The rounds in which the core asks a client for widths (#119): as many as a text takes, each naming a
// run the client has not given yet. Until 2026-12-29 it gave up after six, on some descriptions in
// Khmer, Chinese and Japanese.
import { emptyWorkspace } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { textRounds } from '../canvasCore'
import { layoutRounds } from '../fullCanvas'
import type { ClientMeasure, TextRole } from '../index'
import { drawnFor } from './byName'
import { core } from './sessionWorld'

/** A text without a blank, in a script the browsers break by a dictionary. */
const LONG = 'ការបញ្ជាទិញဝန်ဆောင်မှု数据库订单服务'.repeat(12)

/** A client whose runs are as wide as no sum of their letters says, so that hardly a line ends where the core takes it to; the rounds it was asked in. */
function odd() {
  const client = { rounds: 0, measure: (() => []) as ClientMeasure }
  client.measure = (runs) => {
    client.rounds++
    return runs.map(([role, run]) => [...run].length * 7 * (0.4 + 1.2 * drawnFor(`${role} ${run}`)()))
  }
  return client
}
const card = { name: 'Shop', kind: 'container', icons: 0, description: LONG }

describe('the rounds a client is asked for widths in (#119)', () => {
  it('are as many as a text takes: a layout, now and later', async () => {
    core.text.forget()
    const now = odd()
    const [room] = core.text.layout([{ op: 'cardRoom', card }], now.measure)
    expect(room).toHaveProperty('height')
    expect(now.rounds).toBeGreaterThan(6)
    core.text.forget()
    const later = odd()
    expect(await core.text.layoutLater([{ op: 'cardRoom', card }], async (runs) => later.measure(runs))).toEqual([room])
    expect(later.rounds).toBe(now.rounds)
    core.text.forget()
  })

  it('are as many as a text takes: a tool, now and later, and a picture', async () => {
    const at = '2026-12-29T12:00:00.000Z'
    const open = () => {
      const handle = core.sessions.open({ history: { base: emptyWorkspace(), log: [], cursor: 0, comments: [] } })
      if (typeof handle !== 'number') throw new Error('no session')
      return handle
    }
    const args = { name: 'Shop', kind: 'container', description: LONG }
    const ids = ['a1', 'a2', 'a3']
    const [first, second] = [open(), open()]
    core.text.forget()
    const now = odd()
    const answer = core.sessions.tool(first, 'add_box', args, { at, ids }, now.measure)
    expect(answer).toHaveProperty('answer')
    expect(now.rounds).toBeGreaterThan(6)
    core.text.forget()
    const later = odd()
    expect(await core.sessions.toolLater(second, 'add_box', args, { at, ids }, async (runs) => later.measure(runs))).toEqual(answer)
    expect(later.rounds).toBe(now.rounds)
    expect(core.sessions.state(second).length).toBe(1)

    core.text.forget()
    const drawn = odd()
    const { workspace, view } = core.sessions.state(first)
    const kept = core.pictures.keep({ workspace, view, measure: 'core' }, drawn.measure)
    if (!('handle' in kept)) throw new Error('no picture')
    core.pictures.pieces(kept.handle, {}, undefined, drawn.measure)
    core.pictures.free(kept.handle)
    expect(drawn.rounds).toBeGreaterThan(6)
    core.sessions.free(first)
    core.sessions.free(second)
    core.text.forget()
  })

  it('end with an error in plain words where the core asks for nothing new', async () => {
    let asked = 0
    const needs: [TextRole, string][] = [['name', '中']]
    const crossing = { core: {}, ask: () => ++asked, answered: () => ({ needs }) } as unknown as Parameters<typeof layoutRounds>[0]
    const rounds = { ...layoutRounds(crossing), ...textRounds(crossing) }
    const words = 'The text could not be laid out: the core asked again for the widths of texts it had just been given.'
    expect(() => rounds.layout([], (runs) => runs.map(() => 11))).toThrow(words)
    expect(asked).toBe(2)
    await expect(rounds.layoutLater([], async (runs) => runs.map(() => 11))).rejects.toThrow(words)
    expect(() => rounds.measuredRounds(() => 0n, {}, (runs) => runs.map(() => 11))).toThrow(words)
    expect(asked).toBe(6)
  })
})
