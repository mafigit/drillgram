import { applyEvent, emptyWorkspace } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { boxOpens, decisionBadges, decisionForm, decisionMenu, decisionSaved, decisionsFile, decisionsMenu } from '../decisionMenu'

const HOME = 'landscape'
const DAY = '2026-01-01'
const made = (events: WorkspaceEvent[], from: Workspace = emptyWorkspace()) => events.reduce(applyEvent, from)
const placed = made([
  { type: 'objectAdded', view: HOME, kind: 'container', name: 'API', at: { x: 0, y: 0 } },
  { type: 'objectAdded', view: HOME, kind: 'container', name: 'Database', at: { x: 400, y: 0 } },
])
const [api, database] = placed.model.objects.map((o) => o.id) as [string, string]
const shop = made([{ type: 'connected', view: HOME, from: api, to: database, label: 'Reads from', technology: 'SQL' }], placed)
const line = shop.model.connections[0]!.id
const blank = { title: '', date: DAY, context: '', decision: '', consequences: '' }
/** ADR-001 about both boxes and their line, superseded by ADR-002, about the database. */
const decided = made(
  [
    { type: 'decisionAdded', title: 'Use PostgreSQL', date: DAY, context: 'Orders need **transactions**.', boxes: [api, database], connections: [line] },
    { type: 'decisionAdded', title: 'Use a managed one', date: '2026-02-01', boxes: [database] },
    { type: 'decisionStatusSet', number: 1, status: 'superseded', by: 2 },
  ],
  shop,
)

describe('the list of decisions (J101)', () => {
  it('has each by its number with its status, of one status or about one box', () => {
    const list = decisionsMenu(decided)
    expect(list.decisions).toEqual([
      { number: 1, adr: 'ADR-001', title: 'Use PostgreSQL', status: 'superseded', says: 'Superseded by ADR-002' },
      { number: 2, adr: 'ADR-002', title: 'Use a managed one', status: 'proposed', says: 'Proposed' },
    ])
    expect(list.filters.map((one) => [one.says, one.picked])).toEqual([['Every status', true], ['Proposed', false], ['Accepted', false], ['Deprecated', false], ['Superseded', false]])
    expect(list).not.toHaveProperty('none')
    expect(decisionsMenu(decided, { status: 'proposed' }).decisions.map((d) => d.number)).toEqual([2])
    const ofApi = decisionsMenu(decided, { about: api })
    expect(ofApi.decisions.map((d) => d.number)).toEqual([1])
    expect(ofApi.about).toEqual({ box: api, says: 'About API', all: 'All boxes', allSays: 'The decisions about every box' })
  })

  it('says why nothing is listed, and offers no new one while locked', () => {
    expect(decisionsMenu(shop)).toMatchObject({ none: 'No decisions yet. A decision records why the boxes are as they are.', export: { ready: false }, add: { says: 'New decision' } })
    expect(decisionsMenu(decided, { status: 'accepted', locked: true })).toMatchObject({ none: 'None of the 2 decisions here.', export: { ready: true } })
    expect(decisionsMenu(decided, { locked: true })).not.toHaveProperty('add')
  })
})

describe('a decision opened (J101)', () => {
  it('has what it says, what it is about, and what can be done to it', () => {
    const first = decisionMenu(decided, HOME, 1)!
    expect(first).toMatchObject({ says: 'ADR-001: Use PostgreSQL', statusSays: 'Superseded by ADR-002', supersededBy: { number: 2, says: 'Superseded by ADR-002' }, supersedes: [] })
    expect(first.sections).toEqual([{ heading: 'Context', text: 'Orders need **transactions**.' }, { heading: 'Decision', none: 'Not written yet.' }, { heading: 'Consequences', none: 'Not written yet.' }])
    expect(first.boxes[0]).toEqual({ id: api, name: 'API', says: 'Open where API stands', unlink: { says: 'Unlink API', about: 'Not about this box' }, view: HOME })
    expect(first.connections).toEqual([{ id: line, says: 'API to Database: Reads from [SQL]', unlink: { says: 'Unlink API to Database: Reads from [SQL]', about: 'Not about this connection' } }])
    expect(first).not.toHaveProperty('link')
    const second = decisionMenu(decided, HOME, 2)!
    expect(second.supersedes).toEqual([{ number: 1, says: 'Supersedes ADR-001' }])
    expect(second.link).toMatchObject({ boxes: [{ id: api, name: 'API' }], connections: [{ id: line, says: 'API to Database: Reads from [SQL]' }] })
    expect(decisionMenu(decided, HOME, 3)).toBeUndefined()
  })

  it('can be superseded only by another decision', () => {
    const alone = made([{ type: 'decisionAdded', title: 'One', date: DAY }], shop)
    expect(decisionMenu(alone, HOME, 1)!.statuses!.map((one) => [one.status, one.can])).toEqual([['proposed', true], ['accepted', true], ['deprecated', true], ['superseded', false]])
    expect(decisionMenu(alone, HOME, 1)).toMatchObject({ none: 'About no box yet.', by: { choices: [] } })
    expect(decisionMenu(decided, HOME, 1)).toMatchObject({ statuses: [{}, {}, {}, { picked: true, can: true }], by: { choices: [{ number: 2, says: 'ADR-002: Use a managed one', picked: true }] } })
  })

  it('reads and opens while locked, and changes nothing', () => {
    const locked = decisionMenu(decided, HOME, 1, true)!
    for (const what of ['statuses', 'by', 'link', 'edit', 'remove']) expect(locked).not.toHaveProperty(what)
    expect(locked.boxes[0]).toEqual({ id: api, name: 'API', says: 'Open where API stands', view: HOME })
    expect(locked.connections[0]).not.toHaveProperty('unlink')
  })

  it('opens a box on the open view where it stands there, else on the first that has it', () => {
    const more = { ...decided, views: [...decided.views, { id: 'other', name: 'Other', positions: { [database]: { x: 0, y: 0 } }, connections: [] }] }
    expect(boxOpens(more, 'other', database)).toEqual({ view: 'other' })
    expect(boxOpens(more, 'other', api)).toEqual({ view: HOME })
    expect(boxOpens({ ...more, views: [] }, HOME, api)).toEqual({ nowhere: '"API" stands on no view yet: add it to one with "Add existing object".' })
  })
})

describe('the form of a decision (J101)', () => {
  it('is about the boxes given, else those selected, else the one whose decisions are listed', () => {
    expect(decisionForm(shop, DAY, { given: [api], selected: [database], about: database })).toMatchObject({ text: blank, boxes: [api], about: 'About: API', save: 'Add' })
    expect(decisionForm(shop, DAY, { selected: [api, 'gone', database] })).toMatchObject({ boxes: [api, database], about: 'About: API, Database' })
    expect(decisionForm(shop, DAY, { selected: ['gone'], about: database })).toMatchObject({ boxes: [database] })
    expect(decisionForm(shop, DAY, {})).toMatchObject({ boxes: [], about: 'About no box yet: select cards first, or link boxes afterwards.' })
  })

  it('starts with what the decision says, and is none of one that is gone or locked', () => {
    const form = decisionForm(decided, '2026-03-03', { number: 1 })!
    expect(form).toMatchObject({ text: { title: 'Use PostgreSQL', date: DAY, context: 'Orders need **transactions**.', decision: '', consequences: '' }, save: 'Save' })
    expect(form).not.toHaveProperty('about')
    expect(decisionForm(decided, DAY, { number: 9 })).toBeUndefined()
    expect(decisionForm(decided, DAY, { locked: true })).toBeUndefined()
  })

  it('saves what the change then takes, and nothing without a title', () => {
    expect(decisionSaved(decided, DAY, { ...blank, title: ' \n' })).toBeUndefined()
    const { event, opens } = decisionSaved(decided, DAY, { ...blank, title: 'Cache', date: '' }, { boxes: [api] })!
    expect(opens).toBe(3)
    expect(made([event], decided).decisions!.at(-1)).toEqual({ number: 3, title: 'Cache', status: 'proposed', date: DAY, boxes: [api] })
    const edited = decisionSaved(decided, DAY, { ...blank, title: 'Use it', date: '2026-05-05' }, { number: 1 })!
    expect(edited.opens).toBe(1)
    expect(made([edited.event], decided).decisions![0]).toEqual({ number: 1, title: 'Use it', status: 'superseded', supersededBy: 2, date: '2026-05-05', boxes: [api, database], connections: [line] })
  })
})

describe('the badges and the document (J101)', () => {
  it('counts the decisions about each box', () => {
    expect(decisionBadges(decided)).toEqual([
      { box: api, count: 1, says: '1 decision', about: 'Decisions about API: why it is so' },
      { box: database, count: 2, says: '2 decisions', about: 'Decisions about Database: why it is so' },
    ])
  })

  it('names each box with its kind, each connection by its ends', () => {
    const { name, text } = decisionsFile(decided)
    expect(name).toBe('decisions.md')
    expect(text).toContain('- About: API (Container), Database (Container), API to Database: Reads from [SQL]')
  })
})
