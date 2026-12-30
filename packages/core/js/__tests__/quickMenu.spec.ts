// What the quick menu offers (J34; `session_editor`'s `quickMenu`, src/session/quick_menu.rs, #105,
// #119), against the web's (apps/web session/quickMenu.ts): the ring on the empty canvas, of the
// shapes a reader picked last, and the ring on a card, for every view of the scene corpus, by seed.
import { readFile } from 'node:fs/promises'
import techIcons from 'virtual:tech-icons'
import { describe, expect, it } from 'vitest'
import type { ModelObject, Workspace } from '@drillgram/model'
import { placeableOffers } from '../../../../apps/web/src/session/offers'
import { canvasQuickMenu, cardQuickMenu, pickedShapes, ringShapes } from '../../../../apps/web/src/session/quickMenu'
import { shapeLibraries } from '../../../../apps/web/src/session/shapeMenus'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import { drawnFor, numberOf } from './byName'
import type { Random } from './byName'
import { corpusViews } from './canvasWorld'
import { partsOf } from './lookModel'
import { core, labelSize } from './lookWorld'

/** Alike to the letter, the order of keys too. */
const same = (ours: unknown, theirs: unknown) => (JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, theirs) ?? 'the order of keys'))
const pick = <T,>(random: Random, all: readonly T[]): T => all[Math.floor(random() * all.length)]!

const FEW_ICONS = techIcons.filter((icon) => numberOf(icon.name) % 40 === 0)
const SHAPES = shapeLibraries(FEW_ICONS).map(({ name, shapes }) => ({ library: name, labels: shapes.map((shape) => shape.label), things: shapes.flatMap((shape) => (shape.variants ?? []).map((variant) => variant.technology)) }))
const THINGS = SHAPES.filter(({ things }) => things.length > 0)
/** What a reader picked before, more than are offered at times: now and then a thing of a language ("Rust trait"), a shape its library has no more, a library that is gone, one shape twice. */
const pickedBefore = (random: Random) =>
  Array.from({ length: random() < 0.1 ? 0 : Math.floor(random() * 10) }, () => {
    if (random() < 0.15) {
      const { library, things } = pick(random, THINGS)
      return { library, label: pick(random, things) }
    }
    const { library, labels } = pick(random, SHAPES)
    const roll = random()
    return { library: roll < 0.05 ? 'Gone' : library, label: roll > 0.95 ? 'Gone' : pick(random, labels) }
  })

const FLOORS: Record<string, number> = { views: 10_000, locked: 1_800, plain: 1_500, shapes: 27_000, things: 4_200, full: 2_400, clouds: 5_500, existing: 3_400, noExisting: 4_300, cards: 31_000, opens: 22_000, notes: 2_900, off: 15_000 }

describe('the quick menu (J34)', () => {
  it('is the web’s, on the empty canvas and on the cards of every view of the scene corpus', async () => {
    const counts: Record<string, number> = {}
    const count = (name: string, by = 1) => (counts[name] = (counts[name] ?? 0) + by)
    for await (const { name, scene, workspace, view } of corpusViews()) {
      const random = drawnFor(`quick ${name} ${scene}`)
      const locked = random() < 0.2
      // A box more than the view shows, on some: something to add.
      const spare: ModelObject = { id: 'spare', kind: 'softwareSystem', name: 'Spare' }
      const objects = workspace.model.objects.map((o): ModelObject => (random() < 0.05 ? ({ ...o, shape: 'stickyNote' } as ModelObject) : o))
      const base: Workspace = { ...workspace, model: { ...workspace.model, objects: random() < 0.3 ? [...objects, spare] : objects } }
      const handle = core.sessions.open({ base })
      if (typeof handle !== 'number') continue
      try {
        core.sessions.set(handle, { view, locked })
        const shown = core.sessions.shown(handle)
        if (shown.view !== view) continue
        count('views')
        if (locked) count('locked')
        const recent = pickedBefore(random)
        const existing = placeableOffers(shown.workspace, view).length > 0
        const theirs = canvasQuickMenu(ringShapes(pickedShapes(recent, () => FEW_ICONS)), { existing, locked })
        const difference = same(core.sessions.quickMenu(handle, { recent, appIcons: FEW_ICONS }), { items: theirs })
        if (difference) expect.fail(`${name}, picked ${JSON.stringify(recent)}: ${difference}`)
        if (!locked) {
          count(existing ? 'existing' : 'noExisting')
          if (pickedShapes(recent, () => FEW_ICONS).length === 0) count('plain')
          count('shapes', theirs.length - 1)
          count('things', theirs.filter((entry) => THINGS.some(({ things }) => things.includes(entry.shape?.label ?? ''))).length)
          if (theirs.length === 7) count('full')
          count('clouds', theirs.filter((entry) => entry.shape?.shape === 'icon' && entry.shape.icon).length)
        }
        const cards = new Map(partsOf(shown, labelSize).cards.map((card) => [card.id, card.data]))
        for (const id of new Set([...[...cards.keys()].slice(0, 6), ...shown.workspace.model.objects.slice(-2).map((o) => o.id), 'gone'])) {
          const data = cards.get(id)
          const ring = cardQuickMenu(data, locked)
          const off = same(core.sessions.quickMenu(handle, { card: id }), { items: ring })
          if (off) expect.fail(`${name}, card ${id}: ${off}`)
          if (!data) count('off')
          else {
            count('cards')
            if (data.opens) count('opens')
            if (data.shape === 'stickyNote') count('notes')
          }
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    if (process.env['QUICK_MENU_COUNTS']) console.log(JSON.stringify(counts))
    for (const [name, floor] of Object.entries(FLOORS)) expect(counts[name] ?? 0, name).toBeGreaterThanOrEqual(floor)
    expect(core.sessions.kept()).toBe(0)
  }, 100_000)

  it('wants the app’s icons only where a shape of a cloud was picked, and offers the plain box before any', async () => {
    const fresh = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
    const handle = fresh.sessions.open() as number
    expect(fresh.sessions.quickMenu(handle)).toEqual({
      items: [
        { key: '0', says: 'Add box', shape: expect.objectContaining({ library: 'Basic', label: 'Box' }) as unknown },
        { key: 'existing', says: 'Add existing object', disabled: true },
      ],
    })
    const lambda = { library: 'AWS', label: 'AWS Lambda' }
    expect(fresh.sessions.quickMenu(handle, { recent: [{ library: 'Basic', label: 'Database' }] })).toHaveProperty('items')
    expect(fresh.sessions.quickMenu(handle, { recent: [lambda] })).toEqual({ wants: [{ want: 'appIcons' }] })
    const menu = fresh.sessions.quickMenu(handle, { recent: [lambda], appIcons: techIcons })
    if (!('items' in menu)) throw new Error(JSON.stringify(menu))
    expect(menu.items[0]!.says).toBe('Add AWS Lambda')
    expect(menu.items[0]!.shape!.add).toEqual({ kind: 'box', shape: 'icon', icons: ['aws-aws-lambda'] })
    fresh.sessions.free(handle)
  })
})
