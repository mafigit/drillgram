// Where "Add port" and "Add constraint" are offered (J109, J113, J117, #42; `session_editor`'s `adds` and `lineForm`,
// src/session/box_menus.rs, #105), against the web's (apps/web session/boxMenus.ts): on the cards, the frame of the opened
// box and the lines of every view of the scene corpus, some of its boxes made UML, notes and ports by seed. What is
// offered is then opened, filled in and saved as it is given. `ADDS_COUNTS=<file>` writes what was compared.
import { writeFileSync } from 'node:fs'
import { VIEW_NOTATIONS, effectiveNotation } from '@drillgram/model'
import type { ModelObject, Workspace } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { isUmlNotation } from '../../../../apps/web/src/lib/umlInUse'
import { addConstraintEvent, addPortEvent } from '../../../../apps/web/src/session/boxes'
import { cardAdds, frameAdds } from '../../../../apps/web/src/session/boxMenus'
import type { AddOffered } from '../../../../apps/web/src/session/boxMenus'
import { firstDifference } from '../canonical'
import type { BoxFormShown } from '../index'
import { drawnFor } from './byName'
import type { Random } from './byName'
import { corpusViews } from './canvasWorld'
import { clientCounting } from './coreMeasure'
import { partsOf } from './lookModel'
import { core, labelSize } from './lookWorld'
import { measured } from './sessionWorld'
import { WebLineForm } from './webLineForm'

/** Alike to the letter, the order of keys too. */
const same = (ours: unknown, theirs: unknown) => (JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, theirs) ?? 'the order of keys'))
const pick = <T,>(random: Random, all: readonly T[]): T => all[Math.floor(random() * all.length)]!

const FLOORS: Record<string, number> = {
  views: 8_500, locked: 1_300, 'card: port': 7_700, 'card: constraint': 10_400, 'card: nothing': 15_600, 'off: nothing': 10_600, 'frame: port': 820, 'frame: nothing': 7_700, 'line: constraint': 3_300, 'line: nothing': 2_800,
  'a lifeline: port': 1_000, 'saved: port': 1_500, 'saved: constraint': 2_600,
}

/** A box as it is, or by seed a sticky note, a port of UML or of SysML, or a class. */
function drawnBox(random: Random, box: ModelObject): ModelObject {
  const roll = random()
  if (roll < 0.05) return { ...box, shape: 'stickyNote' }
  if (roll < 0.1) return { ...box, uml: { metaclass: 'Port' } }
  if (roll < 0.13) return { ...box, sysml: { metaclass: 'PortUsage' } }
  return roll < 0.2 ? { ...box, uml: { metaclass: 'Class' } } : box
}

describe('where "Add port" and "Add constraint" are offered', () => {
  it('is where the web offers them, on the cards, the frame and the lines of every view of the scene corpus', async () => {
    const counts: Record<string, number> = {}
    const count = (name: string, by = 1) => (counts[name] = (counts[name] ?? 0) + by)
    for await (const { name, scene, workspace, view } of corpusViews()) {
      const random = drawnFor(`adds ${name} ${scene}`)
      const locked = random() < 0.15
      const notation = random() < 0.3 ? pick(random, VIEW_NOTATIONS) : undefined
      const base: Workspace = {
        ...workspace,
        model: { ...workspace.model, objects: workspace.model.objects.map((box) => drawnBox(random, box)) },
        // An interaction keeps its notation: it is what draws it.
        views: workspace.views.map((one) => (one.id === view && notation !== undefined && one.interaction === undefined ? { ...one, notation } : one)),
      }
      const handle = core.sessions.open({ base })
      if (typeof handle !== 'number') continue
      try {
        core.sessions.set(handle, { view, locked })
        const shown = core.sessions.shown(handle)
        if (shown.view !== view) continue
        count('views')
        if (locked) count('locked')
        const ws = shown.workspace
        const umlView = isUmlNotation(effectiveNotation(ws, view))
        const at = ws.views.find((one) => one.id === view)!
        const taken: AddOffered[] = []
        const compare = (on: string, ours: unknown, adds: AddOffered[]) => {
          const difference = same(ours, { adds })
          if (difference) expect.fail(`${name}, ${on}: ${JSON.stringify(difference)}`)
          for (const { key } of adds) count(`${on.split(' ')[0]}: ${key}`)
          if (adds.length === 0) count(`${on.split(' ')[0]}: nothing`)
          taken.push(...adds)
        }
        const cards = new Map(partsOf(shown, labelSize).cards.map((card) => [card.id, card.data]))
        for (const id of new Set([...[...cards.keys()].slice(0, 6), ...ws.model.objects.slice(-1).map((box) => box.id), 'gone'])) {
          const data = cards.get(id)
          compare(`${data ? 'card' : 'off'} ${id}`, core.sessions.addsOffered(handle, { box: id }), data ? cardAdds({ ...data, id }, { umlView, locked }) : [])
        }
        // A lifeline's card has them as any card has; the frame round lifelines has none.
        if (at.interaction !== undefined) count('a lifeline: port', taken.filter(({ key }) => key === 'port').length)
        compare('frame', core.sessions.addsOffered(handle, { frame: true }), frameAdds(ws, view, locked))
        for (const id of at.connections.slice(0, 3)) {
          const line = ws.model.connections.find((one) => one.id === id)!
          const { adds } = new WebLineForm(ws, view, line).answer(locked)
          const ours = core.sessions.lineForm(handle, { line: id })
          if (!('adds' in ours)) throw new Error(JSON.stringify(ours))
          compare(`line ${id}`, { adds: ours.adds }, adds)
        }
        // One of them pressed: its form opened, filled in and saved, with what the offer gives and nothing beside.
        if (taken.length === 0) continue
        const { key, opens } = pick(random, taken)
        const { form } = core.sessions.boxForm(handle, opens) as BoxFormShown
        const ocl = 'inv: true'
        const saved = core.sessions.boxSaved(handle, { ...opens, form: { ...form, name: 'x', ...(key === 'constraint' && { 'uml.specification': ocl }) } }, clientCounting(measured).measure)
        const event = 'portOn' in opens ? addPortEvent(view, opens.portOn, 'x', {}) : addConstraintEvent(view, opens.constraintOn, 'x', ocl)
        expect(saved, name).toMatchObject({ event: event! })
        count(`saved: ${key}`)
      } finally {
        core.sessions.free(handle)
      }
    }
    if (process.env['ADDS_COUNTS']) writeFileSync(process.env['ADDS_COUNTS'], JSON.stringify(counts))
    for (const [name, floor] of Object.entries(FLOORS)) expect(counts[name] ?? 0, name).toBeGreaterThanOrEqual(floor)
    expect(core.sessions.kept()).toBe(0)
  }, 100_000)

  it('is asked of a box or of the frame', () => {
    const handle = core.sessions.open() as number
    expect(core.sessions.addsOffered(handle, { frame: true })).toEqual({ adds: [] })
    expect(core.sessions.addsOffered(handle, {} as never)).toEqual({ refused: 'This is asked with box, its id, or with frame.' })
    core.sessions.free(handle)
  })
})
