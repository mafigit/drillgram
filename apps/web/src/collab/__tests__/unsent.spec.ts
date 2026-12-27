import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { History, LogEntry, WorkspaceEvent } from '@drillgram/model'
import { WorkspaceLog } from '../../lib/workspaceLog'
import type { LogProblem, LogServer, ServerEntry } from '../../lib/workspaceLog'
import { GuestUnsent as Unsent } from '../unsent'

// What a guest did that the one who shares does not have yet (J19): on the page while it is open, and
// passed on when the same person joins again. The rules of a log that has moved on are WorkspaceLog's.

const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
const AT = '2026-01-01T09:00:00.000Z'
const settled = () => new Promise((resolve) => setTimeout(resolve))
const names = (history: History) => history.states[history.cursor]!.model.objects.map(({ name }) => name)

/** The log of the one who shares. `answers`: how the next requests to write go. */
function host() {
  const entries: ServerEntry[] = []
  const now = { answers: 'yes' as 'yes' | 'arrives, unanswered' | 'never arrives' | 'may only look' | 'takes little' }
  const write = (...more: LogEntry[]) => more.forEach((entry) => entries.push({ seq: entries.length + 1, entry }))
  const server: LogServer = {
    read: async (after) => ({ head: entries.length, entries: entries.filter(({ seq }) => seq > after) }),
    append: async (after, sent) => {
      if (now.answers === 'never arrives') return new Promise(() => {})
      if (now.answers === 'may only look') throw { status: 403 }
      if (now.answers === 'takes little' && JSON.stringify(sent).length > 600) throw { status: 413 }
      if (after !== entries.length) return { ok: false, head: entries.length }
      write(...sent)
      return now.answers === 'yes' || now.answers === 'takes little' ? { ok: true, head: entries.length } : new Promise(() => {})
    },
    clear: async () => ({ head: entries.length }),
  }
  return { server, write, now, had: () => entries.map(({ entry }) => entry.id) }
}

let made = 0
/** A guest opens the log through what the page holds. */
async function joins(unsent: Unsent, server: LogServer) {
  const problems: LogProblem[] = []
  /** What was lost, as the page asks for it: with each problem. */
  const lost: string[][] = []
  const log: WorkspaceLog = await WorkspaceLog.open({
    server: unsent.server(server),
    outbox: unsent.outbox(),
    onHistory: (history) => unsent.shown(history, (from, to) => log.words(from, to)),
    onProblem: (problem) => {
      problems.push(problem)
      lost.push(unsent.lost())
    },
    newId: () => `ben-${++made}`,
    wait: async () => {},
    limits: { largest: 5000, least: 600 },
  })
  await settled()
  return { log, problems, lost }
}

describe('what a guest did that did not reach the one who shares', () => {
  it('goes on in its order when the same person joins again, and what had arrived without an answer is not there twice', async () => {
    const ada = host()
    const unsent = new Unsent()
    expect(unsent.joined('Ben')).toEqual([])
    const { log } = await joins(unsent, ada.server)
    log.dispatch(add('Shop'), AT)
    await settled()
    expect(unsent.changes()).toEqual([])
    ada.now.answers = 'arrives, unanswered'
    log.dispatch(add('Bank'), AT)
    await settled()
    log.dispatch(add('Mail'), AT)
    log.goTo(2)
    log.dispatch(add('Till'), AT)
    // As far as the page knows: what had no answer may have arrived.
    expect(unsent.changes()).toEqual([expect.stringContaining('Bank'), expect.stringContaining('Mail'), 'A step in the history', expect.stringContaining('Till')])

    ada.now.answers = 'yes'
    expect(unsent.joined('Ben')).toEqual([])
    const again = await joins(unsent, ada.server)
    expect(names(again.log.history)).toEqual(['Shop', 'Bank', 'Till'])
    expect(ada.had()).toHaveLength(5)
    expect(new Set(ada.had()).size).toBe(5)
    expect(again.problems).toEqual([])
    expect(unsent.changes()).toEqual([])
  })

  it('gives way to what the one who shares did meanwhile, and names each change that was not kept, none that was', async () => {
    const ada = host()
    const unsent = new Unsent()
    unsent.joined('Ben')
    const { log } = await joins(unsent, ada.server)
    ada.now.answers = 'arrives, unanswered'
    log.dispatch(add('Bank'), AT)
    await settled()
    log.dispatch(add('Mail'), AT)
    log.comment({ type: 'started', thread: 't', comment: 'c', view: ROOT_VIEW_ID, at: { x: 0, y: 0 }, author: 'Ben', text: 'Which one?' }, AT)
    ada.write({ id: 'ada-1', type: 'change', at: AT, event: add('Till') })

    ada.now.answers = 'yes'
    unsent.joined('Ben')
    const again = await joins(unsent, ada.server)
    expect(names(again.log.history)).toEqual(['Bank', 'Till'])
    expect(again.problems).toEqual(['conflict'])
    expect(unsent.lost()).toEqual([expect.stringContaining('Mail'), 'A comment: "Which one?"'])
    expect(unsent.changes()).toEqual([])
  })

  it('names what is lost of a session that is on, too', async () => {
    const ada = host()
    const unsent = new Unsent()
    unsent.joined('Ben')
    const { log, problems } = await joins(unsent, ada.server)
    ada.write({ id: 'ada-1', type: 'change', at: AT, event: add('Till') })
    log.dispatch(add('Mail'), AT)
    log.dispatch(add('Bank'), AT)
    await settled()
    expect(problems).toEqual(['conflict'])
    expect(unsent.lost()).toEqual([expect.stringContaining('Mail'), expect.stringContaining('Bank')])
  })

  it('is not passed on by somebody else, who learns what it was', async () => {
    const ada = host()
    const unsent = new Unsent()
    unsent.joined('Ben')
    const { log } = await joins(unsent, ada.server)
    ada.now.answers = 'never arrives'
    log.dispatch(add('Mail'), AT)

    ada.now.answers = 'yes'
    expect(unsent.joined('Cleo')).toEqual([expect.stringContaining('Mail')])
    const cleo = await joins(unsent, ada.server)
    expect(names(cleo.log.history)).toEqual([])
    expect(ada.had()).toEqual([])
    // Nor when Ben is back after her: she was told that it is gone.
    expect(unsent.joined('Ben')).toEqual([])
    await joins(unsent, ada.server)
    expect(ada.had()).toEqual([])
  })

  it('does not arrive where the guest may only look, and each change is named as taken back', async () => {
    const ada = host()
    const unsent = new Unsent()
    unsent.joined('Ben')
    const { log } = await joins(unsent, ada.server)
    ada.now.answers = 'never arrives'
    log.dispatch(add('Mail'), AT)
    log.dispatch(add('Bank'), AT)

    ada.now.answers = 'may only look'
    unsent.joined('Ben')
    const again = await joins(unsent, ada.server)
    expect(names(again.log.history)).toEqual([])
    expect(again.problems).toEqual(['readOnly'])
    expect(unsent.lost()).toEqual([expect.stringContaining('Mail'), expect.stringContaining('Bank')])
    expect(ada.had()).toEqual([])
  })

  it('goes with what needs it where the one who shares takes no change so large, and is named; the rest arrives (J197)', async () => {
    const ada = host()
    const unsent = new Unsent()
    unsent.joined('Ben')
    const { log, problems, lost } = await joins(unsent, ada.server)
    ada.now.answers = 'takes little'
    log.dispatch(add(`Plan ${'x'.repeat(700)}`), AT)
    log.dispatch({ type: 'objectRenamed', object: log.history.states.at(-1)!.model.objects[0]!.id, name: 'Floor plan' }, AT)
    log.dispatch(add('Mail'), AT)
    await settled()
    expect(problems).toEqual(['takenBackWithMore'])
    expect(lost).toEqual([[expect.stringContaining('Plan xxx'), expect.stringContaining('Floor plan')]])
    expect(names(log.history)).toEqual(['Mail'])
    expect(ada.had()).toHaveLength(1)
    expect(unsent.changes()).toEqual([])
  })

  it('is not touched by the session before, which may still have a word to say', async () => {
    const ada = host()
    const unsent = new Unsent()
    unsent.joined('Ben')
    const before = unsent.outbox()
    before.save(0, [{ id: 'x', type: 'wentTo', position: 0 }])
    unsent.joined('Ben')
    const now = unsent.outbox()
    before.save(0, [])
    expect(now.load()).toEqual({ after: 0, entries: [{ id: 'x', type: 'wentTo', position: 0 }] })
    expect(ada.had()).toEqual([])
  })
})
