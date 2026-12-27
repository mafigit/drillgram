import { beforeEach, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { WorkspaceEvent } from '@drillgram/model'
import { storedOutbox } from '../outbox'
import { Unsent, notKept } from '../unsent'
import { WorkspaceLog } from '../workspaceLog'
import type { LogServer, ServerEntry } from '../workspaceLog'

// What of this browser's changes was dropped is told by name (J60), after a reload too: the words are
// asked for while the change is in the history, and wait beside it. A guest's page: collab/unsent.ts.

const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
const AT = '2026-01-01T09:00:00.000Z'
const settled = () => new Promise((resolve) => setTimeout(resolve))

let entries: ServerEntry[]
let answers: 'yes' | 'never arrives' | 'arrives, unanswered'
const write = (id: string, name: string) => entries.push({ seq: entries.length + 1, entry: { id, type: 'change', at: AT, event: add(name) } })
const server: LogServer = {
  read: async (after) => ({ head: entries.length, entries: entries.filter(({ seq }) => seq > after) }),
  append: async (after, sent) => {
    if (answers === 'never arrives') return new Promise(() => {})
    if (after !== entries.length) return { ok: false, head: entries.length }
    for (const entry of sent) entries.push({ seq: entries.length + 1, entry })
    return answers === 'yes' ? { ok: true, head: entries.length } : new Promise(() => {})
  },
  clear: async () => ({ head: entries.length }),
}

let made = 0
/** A page opens the workspace; `lost`: what it was told is gone, each time. */
async function page(during: (log: WorkspaceLog) => void = () => {}) {
  const unsent = new Unsent(storedOutbox('one'))
  const lost: string[][] = []
  const of = unsent.server(server)
  // The app asks for the log before it looks what waits (lib/coreLog.ts).
  const first = of.read(0)
  let open: WorkspaceLog | undefined
  open = await WorkspaceLog.open({
    server: { ...of, read: (after) => (after === 0 && !open ? first : of.read(after)) },
    outbox: unsent.outbox(),
    onHistory: (history) => {
      if (!open) return
      unsent.shown(history, (from, to) => open!.words(from, to))
      during(open)
    },
    onProblem: (problem) => problem === 'conflict' && void lost.push(unsent.lost()),
    newId: () => `mine-${++made}`,
    wait: async () => {},
  })
  await settled()
  return { log: open, lost }
}

describe('what was not written, as the workspace went on elsewhere', () => {
  beforeEach(() => {
    window.localStorage.clear()
    entries = []
    answers = 'yes'
  })

  it('is told by name, each change of several, in the order they were made', async () => {
    const { log, lost } = await page()
    write('theirs', 'Billing')
    log.dispatch(add('Mail'), AT)
    log.dispatch(add('Till'), AT)
    await settled()
    expect(lost).toEqual([[expect.stringContaining('Mail'), expect.stringContaining('Till')]])
  })

  it('is told by name by the page that is loaded next, without what had arrived', async () => {
    const { log } = await page()
    answers = 'arrives, unanswered'
    log.dispatch(add('Shop'), AT)
    await settled()
    log.dispatch(add('Mail'), AT)
    log.dispatch(add('Till'), AT)
    write('theirs', 'Billing')

    answers = 'yes'
    const { lost } = await page()
    expect(lost).toEqual([[expect.stringContaining('Mail'), expect.stringContaining('Till')]])
    // Told, it waits no more.
    expect((await page()).lost).toEqual([])
  })

  it('is told though another change is made before the word comes', async () => {
    let again = true
    const { log, lost } = await page((open) => {
      if (!again || open.unwritten().length > 0) return
      again = false
      open.dispatch(add('Desk'), AT)
    })
    write('theirs', 'Billing')
    log.dispatch(add('Mail'), AT)
    await settled()
    expect(lost).toEqual([[expect.stringContaining('Mail')]])
  })

  it('is said of one and of several', () => {
    expect(notKept('It went on.', ['Add Mail'], 'not kept')).toBe('It went on. 1 of your changes was not kept:\n• Add Mail')
    expect(notKept('It went on.', ['Add Mail', 'Add Till'], 'taken back')).toBe('It went on. 2 of your changes were taken back:\n• Add Mail\n• Add Till')
  })
})
