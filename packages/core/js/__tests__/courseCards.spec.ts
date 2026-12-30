// The catalogue of courses (J159, J166) for a native app (#105): what the card of each says and offers, and what its
// press opens or makes, and what the workspace of a course says on Home and before it is deleted (J161), against what the web
// app shows and does (apps/web session/courseCards.ts, tutorials/bookmark.ts), as JSON text. On
// seeded bookmarks and workspaces: the bookmarks are read by the web's own reader, from its storage.
// `COURSE_CARDS_COUNTS=<file>` writes what was compared there, from which the floors are set.
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { checkpointEvent } from '@drillgram/model'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { COURSES_ABOUT, COURSES_TITLE, coursePressed, courseShown } from '../../../../apps/web/src/session/courseCards'
import type { WorkspaceThere } from '../../../../apps/web/src/session/courseCards'
import { bookmarkOf, courseOfWorkspace } from '../../../../apps/web/src/tutorials/bookmark'
import { COURSES } from '../../../../apps/web/src/tutorials/catalogue'
import type { CourseEntry } from '../../../../apps/web/src/tutorials/catalogue'
import { firstDifference } from '../canonical'
import { courseFile } from '../courses'
import { loadCore } from '../index'
import { drawnFor } from './byName'
import type { Random } from './byName'

const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!
/** Alike to the letter, the order of keys too. */
const same = (ours: unknown, theirs: unknown) => (JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, JSON.parse(JSON.stringify(theirs))) ?? 'the order of keys'))

const core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
// Two more that are being written: the catalogue has none today.
const WRITTEN: CourseEntry[] = [
  { id: 'uml', name: 'UML in an *afternoon*', about: 'Classes & "sequences".', minutes: 59 },
  { id: 'sysml', name: 'SysML', about: 'Größe zählt 🚲', minutes: 90 },
]
const ENTRIES = [...COURSES, ...WRITTEN]
const file = await courseFile()
const cards = new Map(file.courses.map((course) => [course.id, course.card]))
file.courses.push(...(JSON.parse(JSON.stringify(WRITTEN)) as typeof file.courses))
const starts = new Map(await Promise.all(COURSES.map(async (course) => [course.id, checkpointEvent(await course.load!(), 0)] as const)))

let kept = '{}'
vi.stubGlobal('window', { localStorage: { getItem: () => kept } })
afterAll(() => vi.unstubAllGlobals())

const FLOORS = { catalogues: 4000, done: 1200, finished: 200, steps: 1150, modules: 1300, lengths: 9000, start: 3500, resume: 2200, review: 620, both: 150, none: 8000, opened: 4200, begun: 690, outlined: 2200, made: 3500, after: 3500, nothing: 4200 }
const PLACE_FLOORS = { asked: 4000, none: 5300, place: 630, module: 680, bare: 1250, courses: 240 }
const IDS = ['w1', 'w2', 'w3', 'w4', 'w5']

/** The workspaces there are: some of a course's name, some of them shared by somebody else. */
function workspacesOf(random: Random): WorkspaceThere[] {
  return IDS.filter(() => random() < 0.5).map((id) => ({
    id,
    name: random() < 0.4 ? pick(random, ENTRIES).name : pick(random, ['Shop', 'the c4 model', '']),
    ...(random() < 0.4 && { role: pick(random, ['owner', 'editor', 'viewer', '']) }),
  }))
}

/** A bookmark as some version of the app kept it; one in ten is none. */
function bookmarkBy(random: Random, course: string): unknown {
  if (random() < 0.1) return pick<unknown>(random, [null, 'c4', [], {}, { course, workspace: 'w1' }, { course: 'other', workspace: 'w1', finished: [], seeded: [], answers: {} }, { course, workspace: 1, finished: [], seeded: [], answers: {} }])
  const some = <T>(chance: number, value: T) => (random() < chance ? value : undefined)
  const modules = pick(random, [0, 1, 3, 7, 18])
  const flag = () => random() < 0.6
  const bookmark = {
    course,
    workspace: pick(random, IDS),
    open: flag(),
    finished: Array.from({ length: Math.floor(random() * 12) }, () => `s${Math.floor(random() * 12)}`),
    seeded: [],
    answers: some(0.3, { s1: { type: 'choice', picked: [0] } }) ?? {},
    later: some(0.1, { kept: 'as it is' }),
    pairAgain: some(0.1, true),
    folded: some(0.2, flag()),
    loaded: some(0.3, 2),
    parts: some(0.5, { 0: 'w1', 9: 'w3' }),
    done: some(0.5, flag()),
    end: some(0.2, flag()),
    complete: some(0.5, flag()),
    outline: some(0.1, flag()),
    at: some(0.85, { module: Math.floor(random() * Math.max(1, modules)), modules, step: some(0.8, Math.floor(random() * 6)), steps: some(0.8, Math.floor(random() * 7)), total: some(0.6, pick(random, [0, 1, 7, 9, 141])) }),
  }
  return JSON.parse(JSON.stringify(bookmark))
}

describe('the courses as they are offered (J159, J166)', () => {
  it('wants the course file once, and knows no course that is not in it', () => {
    const ask = { bookmarks: {}, workspaces: [] }
    expect(core.courses.cards(ask)).toEqual({ wants: [{ want: 'courses' }] })
    expect(core.courses.press({ ...ask, course: 'c4' })).toEqual({ wants: [{ want: 'courses' }] })
    expect(core.courses.cards({ ...ask, courses: file })).toMatchObject({ title: COURSES_TITLE, about: COURSES_ABOUT })
    expect(core.courses.places(ask)).toEqual([])
    expect(() => core.courses.press({ ...ask, course: 'cobol' })).toThrow('no course cobol')
  })

  it('says of the workspaces of a course what Home and the question before a delete say, by seed (J159, J161)', () => {
    const counts = { asked: 0, none: 0, place: 0, module: 0, bare: 0, courses: 0 }
    for (let start = 0; start < 4000; start++) {
      const random = drawnFor(`course places ${start}`)
      const workspaces = workspacesOf(random)
      // One of a course that is no more, too: the first that names a workspace counts, its course there or not.
      const ids = ['gone', ...COURSES.map(({ id }) => id)].sort(() => random() - 0.5)
      const bookmarks = Object.fromEntries(ids.filter(() => random() < 0.7).map((id) => [id, bookmarkBy(random, id)]))
      kept = JSON.stringify(bookmarks)
      const theirs = workspaces.flatMap(({ id }) => {
        const said = courseOfWorkspace(id)
        counts[!said ? 'none' : said.says.endsWith('steps done') ? 'place' : said.says.includes('Module') ? 'module' : 'bare']++
        return said ? [{ id, ...said }] : []
      })
      const difference = same(core.courses.places({ bookmarks, workspaces }), theirs)
      if (difference) expect.fail(`start ${start}: ${JSON.stringify(difference)}\n${kept}\n${JSON.stringify(workspaces)}`)
      counts.asked++
      if (new Set(theirs.map(({ goes }) => goes)).size > 1) counts.courses++
    }
    if (process.env.COURSE_CARDS_COUNTS) writeFileSync(`${process.env.COURSE_CARDS_COUNTS}.places`, JSON.stringify(counts))
    for (const [what, floor] of Object.entries(PLACE_FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThanOrEqual(floor)
  })

  it('says and does what the web does, by seed', () => {
    const counts = { catalogues: 0, done: 0, finished: 0, steps: 0, modules: 0, lengths: 0, start: 0, resume: 0, review: 0, both: 0, none: 0, opened: 0, begun: 0, outlined: 0, made: 0, after: 0, nothing: 0 }
    for (let start = 0; start < 4000; start++) {
      const random = drawnFor(`course cards ${start}`)
      const workspaces = workspacesOf(random)
      const bookmarks = Object.fromEntries(ENTRIES.filter(() => random() < 0.75).map(({ id }) => [id, bookmarkBy(random, id)]))
      kept = JSON.stringify(bookmarks)
      const ours = core.courses.cards({ bookmarks, workspaces })
      const theirs = {
        title: COURSES_TITLE,
        about: COURSES_ABOUT,
        courses: ENTRIES.map((course) => ({ ...courseShown(course, bookmarkOf(course.id), workspaces), ...(cards.get(course.id) !== undefined && { card: cards.get(course.id) }) })),
      }
      const difference = same(ours, theirs)
      if (difference) expect.fail(`start ${start}, the cards: ${JSON.stringify(difference)}\n${kept}\n${JSON.stringify(workspaces)}`)
      counts.catalogues++
      for (const { mark, says, buttons, none } of theirs.courses) {
        if (mark === 'Course done') counts.done++
        if (mark === 'Finished') counts.finished++
        if (says?.endsWith('steps done')) counts.steps++
        else if (says?.startsWith('Module ')) counts.modules++
        else if (says) counts.lengths++
        if (none) counts.none++
        if (buttons.length === 2) counts.both++
        const last = buttons.at(-1)?.says
        if (last) counts[last === 'Start' ? 'start' : last === 'Resume' ? 'resume' : 'review']++
      }
      for (const course of ENTRIES) {
        const how = { review: random() < 0.3, paired: random() < 0.3 }
        const press = (made?: string) => {
          const to = coursePressed(course, bookmarkOf(course.id), workspaces, { ...how, made })
          const said = core.courses.press({ bookmarks, workspaces, course: course.id, ...how, ...(made !== undefined && { made }) })
          const full = to && 'makes' in to ? { makes: { ...to.makes, event: starts.get(course.id) } } : (to ?? null)
          const differs = same(said, full)
          if (differs) expect.fail(`start ${start}, ${course.id} pressed${made ? ', made' : ''}: ${JSON.stringify(differs)}\n${kept}\n${JSON.stringify({ workspaces, how })}`)
          return to
        }
        const to = press()
        if (!to) counts.nothing++
        else if ('makes' in to) {
          counts.made++
          expect(press('new')).toMatchObject({ opens: 'new' })
          counts.after++
        } else {
          counts[to.bookmark.at || to.bookmark.finished.length > 0 ? 'opened' : 'begun']++
          if (to.bookmark.outline) counts.outlined++
        }
      }
    }
    if (process.env.COURSE_CARDS_COUNTS) writeFileSync(process.env.COURSE_CARDS_COUNTS, JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThanOrEqual(floor)
  })
})
