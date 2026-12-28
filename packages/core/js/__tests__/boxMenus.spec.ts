// What a card's actions and "Add shape" offer to pick from (`session_editor`, src/session/box_menus.rs
// shape_menus.rs and icon_menu.rs, #105, #119), against what the web's dialogs show (apps/web
// session/boxMenus.ts, shapeMenus.ts and iconMenu.ts): the places of "Move into…" (J121), the libraries of
// shapes with the search over them (J53, J76, J89, J117), the kinds of "Change kind…" (J122), the icon
// picker (J36, J76, #104). For boxes of the corpus's workspaces drawn by each case's own name, and by hand.
// `BOX_MENU_COUNTS=<file>` writes what was compared there, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import techIcons from 'virtual:tech-icons'
import { VIEW_NOTATIONS } from '@drillgram/model'
import type { ModelObject, View, Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { catalogueSets } from '../../../../apps/web/src/lib/iconPick'
import { moveMenu } from '../../../../apps/web/src/session/boxMenus'
import { ICON_SETS, iconMenu } from '../../../../apps/web/src/session/iconMenu'
import { kindMenu, shapeLibraries, shapeMenu, shapesFound } from '../../../../apps/web/src/session/shapeMenus'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { among, drawnFor, fewOf, numberOf } from './byName'
import type { Random } from './byName'
import { corpusCases, namesAlone } from './corpus'
import { clientCounting } from './coreMeasure'
import { heldSet } from './outside'
import { libraries } from './pictures'
import { measured } from './sessionWorld'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const AT = '2026-12-28T10:00:00.000Z'
/** Alike to the letter, the order of keys too. */
const same = (ours: unknown, theirs: unknown) => (JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, theirs) ?? 'the order of keys'))

type Counts = Record<string, number>
function expectFloors(what: string, counts: Counts, floors: Counts) {
  if (process.env['BOX_MENU_COUNTS']) appendFileSync(process.env['BOX_MENU_COUNTS'], `${what}: ${JSON.stringify(counts)}\n`)
  for (const [name, floor] of Object.entries(floors)) expect(counts[name] ?? 0, `${what}: ${name}`).toBeGreaterThanOrEqual(floor)
}

/** The workspaces of the corpus, each once, this share of them, picked by its own text. */
function* workspaces(share: number): Generator<{ file: string; name: string; ws: Workspace }> {
  const seen = new Set<string>()
  for (const { file, line } of corpusCases()) {
    if (namesAlone(file)) continue
    const name = line.slice(0, line.lastIndexOf(',"event":'))
    if (seen.has(name)) continue
    seen.add(name)
    if (among(name, share)) yield { file, name, ws: (JSON.parse(line) as { workspace: Workspace }).workspace }
  }
}

function inSession<T>(base: object, of: (handle: number) => T): T | undefined {
  const handle = core.sessions.open({ base: base as Workspace })
  if (typeof handle !== 'number') return undefined
  try {
    return of(handle)
  } finally {
    core.sessions.free(handle)
  }
}

describe('where "Move into…" can put a box (J121)', () => {
  /** Some boxes put into the one before them, a note and a port among them: the corpus nests few boxes deep. */
  const nested = (ws: Workspace, random: Random): Workspace => {
    const objects = ws.model.objects.map((o, at): ModelObject => {
      const before = ws.model.objects[at - 1]
      const roll = random()
      return {
        ...o,
        ...(o.parent === undefined && before !== undefined && random() < 0.4 && { parent: before.id }),
        ...(roll < 0.05 ? { kind: 'box', shape: 'stickyNote' } : roll < 0.1 && { kind: 'box', uml: { metaclass: 'Port' } }),
      } as ModelObject
    })
    return { ...ws, model: { ...ws.model, objects } }
  }

  it('is the web’s, for boxes of the corpus', () => {
    const counts: Counts = { boxes: 0, none: 0, top: 0, places: 0, nowhere: 0, deep: 0 }
    for (const { file, name, ws } of workspaces(0.2)) {
      const random = drawnFor(`move ${name}`)
      const drawn = random() < 0.6 ? nested(ws, random) : ws
      inSession(drawn, (handle) => {
        const shown = core.sessions.shown(handle).workspace as Workspace
        for (const { id } of fewOf(shown.model.objects, 6, (o) => o.id)) {
          const theirs = moveMenu(shown, id) ?? null
          const difference = same(core.sessions.moveOffered(handle, id), theirs)
          if (difference) expect.fail(`${file}, box ${id}: ${difference}`)
          counts['boxes']!++
          if (theirs === null) counts['none']!++
          else if (theirs.places.length === 0) counts['nowhere']!++
          else counts['places']!++
          if (theirs?.top) counts['top']!++
          if (theirs?.places.some((place) => place.within.length > 1)) counts['deep']!++
        }
      })
    }
    expectFloors('move', counts, MOVE_FLOORS)
    expect(core.sessions.kept()).toBe(0)
  })

  it('offers what the tool then takes, in the web’s words, and nothing for what does not move', () => {
    const objects = [
      { id: 'platform', kind: 'softwareSystem', name: 'Ride Platform' },
      { id: 'api', kind: 'container', name: 'API', parent: 'platform' },
      { id: 'orders', kind: 'component', name: 'Orders', parent: 'api' },
      { id: 'port', kind: 'box', name: 'in', parent: 'api', uml: { metaclass: 'Port' } },
      { id: 'pin', kind: 'box', name: 'fuel', parent: 'api', sysml: { metaclass: 'ItemUsage', isParameter: true, direction: 'in' } },
      { id: 'note', kind: 'box', name: 'Ask legal', shape: 'stickyNote' },
      { id: 'other', kind: 'container', name: 'API' },
    ]
    const ws = { model: { objects, connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] }
    const menu = inSession(ws, (handle) => core.sessions.moveOffered(handle, 'orders'))
    if (!menu || !('places' in menu)) throw new Error('not offered')
    expect(menu.title).toBe('Move "Orders" into')
    expect(menu.top?.says).toBe('The top: on the Overview')
    expect(menu.places.map((place) => place.says)).toEqual(['Ride Platform', 'API'])
    for (const into of [undefined, ...menu.places.map((place) => place.id)]) {
      const answer = inSession(ws, (handle) => core.sessions.tool(handle, 'move_box_into', { box_id: 'orders', ...(into !== undefined && { into_box_id: into }) }, { at: AT }))
      expect(answer).toEqual({ answer: { id: 'orders', ...(into !== undefined && { parent: into }) } })
    }
    inSession(ws, (handle) => {
      for (const id of ['note', 'port', 'pin']) expect(core.sessions.moveOffered(handle, id), id).toBeNull()
      expect(core.sessions.moveOffered(handle, 'gone')).toEqual({ refused: 'There is no box gone.' })
      const ask = core.sessions.moveOffered as (handle: number, box?: unknown) => unknown
      expect(ask(handle)).toHaveProperty('refused')
    })
  })
})

/** Some of each cloud's icons, and some of no library of shapes. */
const FEW_ICONS = techIcons.filter((icon) => numberOf(icon.name) % 40 === 0)
const pick = <T,>(random: Random, all: readonly T[]): T => all[Math.floor(random() * all.length)]!

/** Shapes that make what another one does: code of no language of the library starts as Go's most usual thing, and the internet is the cloud. */
const SAME_AS: Record<string, string> = { Other: 'Go', Internet: 'Cloud' }

describe('what "Add shape" offers (J53, J76, J89, J117)', () => {
  const names = shapeLibraries(techIcons).map((library) => library.name)

  it('is the web’s, for views of the corpus in every notation and for what a reader picked before', () => {
    const counts: Counts = { views: 0, notated: 0, picked: 0, firsts: 0 }
    const firsts = new Set<string>()
    for (const { file, name, ws } of workspaces(0.1)) {
      const random = drawnFor(`shapes ${name}`)
      const drawn = { ...ws, views: ws.views.map((view): View => (random() < 0.5 ? { ...view, notation: pick(random, VIEW_NOTATIONS) } : view)) }
      inSession(drawn, (handle) => {
        const shown = core.sessions.shown(handle).workspace as Workspace
        for (const { id } of fewOf(shown.views, 3, (view) => view.id)) {
          if (!('answer' in core.sessions.tool(handle, 'open_view', { view_id: id }, { at: AT }))) continue
          const some = () => (random() < 0.4 ? [] : Array.from({ length: 1 + Math.floor(random() * 4) }, () => (random() < 0.05 ? 'Gone' : pick(random, names))))
          const picked = { ...(random() < 0.3 && { last: pick(random, names) }), ...(random() < 0.8 && { recent: some() }), ...(random() < 0.4 && { here: some() }) }
          const now = core.sessions.shown(handle).workspace as Workspace
          const theirs = shapeMenu(now, id, FEW_ICONS, picked)
          const difference = same(core.sessions.shapes(handle, { ...picked, appIcons: FEW_ICONS }), theirs)
          if (difference) expect.fail(`${file}, view ${id}, ${JSON.stringify(picked)}: ${difference}`)
          counts['views']!++
          if (now.views.find((view) => view.id === id)?.notation) counts['notated']!++
          if (picked.last !== undefined || picked.recent?.length) counts['picked']!++
          firsts.add(theirs.first)
        }
      })
    }
    counts['firsts'] = firsts.size
    expectFloors('shapes', counts, SHAPE_FLOORS)
  })

  it('has every shape of the app’s own icons, and finds what the web finds, in its order', () => {
    const counts: Counts = { queries: 0, found: 0, nothing: 0, variants: 0, clouds: 0 }
    inSession({ model: { objects: [], connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] }, (handle) => {
      const ws = core.sessions.shown(handle).workspace as Workspace
      const menu = shapeMenu(ws, 'landscape', techIcons)
      expect(same(core.sessions.shapes(handle, { appIcons: techIcons }), menu)).toBeUndefined()
      const texts = menu.libraries.flatMap((library) => library.shapes.flatMap((shape) => [shape.label, shape.about, library.name, ...(shape.variants ?? []).map((variant) => variant.word)]))
      const random = drawnFor('shapes searched')
      const word = () => {
        const text = pick(random, texts)
        const one = pick(random, text.split(' '))
        const from = Math.floor(random() * one.length)
        return pick(random, [text, one, one.toUpperCase(), one.slice(from, from + 1 + Math.floor(random() * 4)), one.slice(0, 3)])
      }
      const queries = ['trait', 'TABLE', '  ', '', 'rust  trait', '\u00a0go\tstruct ', 'İ', '«part', 'nothing has this', 'uml', 'c4 person', 'function sql', ...Array.from({ length: 400 }, () => (random() < 0.4 ? `${word()} ${word()}` : word()))]
      for (const query of queries) {
        const theirs = shapesFound(techIcons, query)
        const difference = same(core.sessions.shapesFound(handle, query), { shapes: theirs })
        if (difference) expect.fail(`"${query}": ${difference}`)
        counts['queries']!++
        counts[theirs.length === 0 ? 'nothing' : 'found']!++
        if (theirs.some((shape) => shape.kind === 'code' && shape.label.includes(' '))) counts['variants']!++
        if (theirs.some((shape) => shape.shape === 'icon' && shape.icon)) counts['clouds']!++
      }
      const ask = core.sessions.shapesFound as (handle: number, query?: unknown) => unknown
      expect(ask(handle)).toHaveProperty('refused')
    })
    expectFloors('searches', counts, SEARCH_FLOORS)
  })

  it('wants the app’s icons where it has not had them, once, and says of each shape what add_box takes', async () => {
    const fresh = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
    const wants = { wants: [{ want: 'appIcons' }] }
    const objects = [{ id: 'cloud', kind: 'box', name: 'Lambda', shape: 'icon' }, { id: 'plain', kind: 'box', name: 'Plain' }]
    const [without, withIcon] = [[objects[1]!], objects].map((some) => fresh.sessions.open({ base: { model: { objects: some, connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] } as never }) as number)
    expect(fresh.sessions.shapes(without!)).toEqual(wants)
    expect(fresh.sessions.shapesFound(without!, 'box')).toEqual(wants)
    // A cloud's kinds are offered only where one of its icons is on a box.
    expect(fresh.sessions.kindsOffered(without!, 'plain')).toHaveProperty('groups')
    expect(fresh.sessions.kindsOffered(withIcon!, 'plain')).toEqual(wants)
    const offered = fresh.sessions.shapes(without!, { appIcons: FEW_ICONS })
    if (!('libraries' in offered)) throw new Error('not offered')
    expect(fresh.sessions.shapes(withIcon!)).toEqual(offered)
    // Each shape added as the tool takes it is a box of that very kind.
    const measure = clientCounting(measured).measure
    for (const library of offered.libraries) {
      for (const shape of library.shapes) {
        const handle = fresh.sessions.open() as number
        const said = await fresh.sessions.toolLater(handle, 'add_box', { name: 'It', ...shape.add }, { at: AT }, measure, {})
        if (!('answer' in said)) throw new Error(`${library.name}, ${shape.label}: ${JSON.stringify(said)}`)
        const kinds = fresh.sessions.kindsOffered(handle, said.answer['id'] as string)
        // A SysML port has no "Change kind…", a pin is of no kind that is offered.
        if (kinds === null) expect(shape.sysml ?? shape.uml, shape.label).toMatch(/^PortUsage$|^ItemUsage$/)
        else if ('groups' in kinds) {
          const now = kinds.groups.flatMap((group) => group.shapes.filter((one) => one.now))
          expect(now.map((one) => one.label), `${library.name}, ${shape.label}`).toContain(SAME_AS[shape.label] ?? shape.label)
        } else throw new Error(JSON.stringify(kinds))
        fresh.sessions.free(handle)
      }
    }
  })
})

describe('what "Change kind…" offers (J122)', () => {
  const kinds = shapeMenu({ model: { objects: [], connections: [] }, views: [] } as unknown as Workspace, 'landscape', FEW_ICONS).libraries.flatMap((library) => library.shapes)
  /** Boxes made what a shape of any library makes, a note, a port or a pin among them, some in the one before them, some gathered or as drawn. */
  const ofKinds = (ws: Workspace, random: Random): Workspace => ({
    ...ws,
    model: {
      ...ws.model,
      objects: ws.model.objects.map((o, at): ModelObject => {
        const before = ws.model.objects[at - 1]
        if (random() < 0.4) return o
        const { name, id, parent } = o
        const add = pick(random, kinds).add
        return {
          id, name, ...(parent !== undefined && { parent }), ...(parent === undefined && before && random() < 0.3 && { parent: before.id }), ...add,
          ...(random() < 0.05 && { shape: 'stickyNote' }),
          ...(random() < 0.05 && { svg: { body: '<path/>', width: 9, height: 9 } }),
          ...(random() < 0.05 && { sources: [{ workspace: 'w1', workspaceName: 'Payments', id: 'x', name: 'It' }] }),
          ...(random() < 0.05 && add.kind === 'code' && { technology: 'Zig comptime fn' }),
        } as ModelObject
      }),
    },
  })

  it('is the web’s, for boxes of the corpus made of any kind', () => {
    const counts: Counts = { boxes: 0, none: 0, now: 0, problems: 0, clouds: 0, drawn: 0 }
    for (const { file, name, ws } of workspaces(0.08)) {
      const random = drawnFor(`kinds ${name}`)
      const drawn = random() < 0.8 ? ofKinds(ws, random) : ws
      inSession(drawn, (handle) => {
        const shown = core.sessions.shown(handle).workspace as Workspace
        for (const box of fewOf(shown.model.objects, 4, (o) => o.id)) {
          const theirs = kindMenu(shown, core.sessions.state(handle).view, box, () => FEW_ICONS) ?? null
          const difference = same(core.sessions.kindsOffered(handle, box.id, { appIcons: FEW_ICONS }), theirs)
          if (difference) expect.fail(`${file}, box ${box.id}: ${difference}`)
          counts['boxes']!++
          const all = theirs?.groups.flatMap((group) => group.shapes) ?? []
          if (theirs === null) counts['none']!++
          if (all.some((shape) => shape.now)) counts['now']!++
          if (all.some((shape) => shape.problem !== undefined)) counts['problems']!++
          if (all.some((shape) => shape.shape === 'icon' && shape.icon)) counts['clouds']!++
          if (theirs?.title.startsWith('Convert')) counts['drawn']!++
        }
      })
    }
    expectFloors('kinds', counts, KIND_FLOORS)
    expect(core.sessions.kept()).toBe(0)
  })

  it('says what the tool then takes, or why it refuses', () => {
    const objects = [
      { id: 'shop', kind: 'softwareSystem', name: 'Shop' }, { id: 'api', kind: 'container', name: 'API', technology: 'Go', parent: 'shop' }, { id: 'note', kind: 'box', name: 'n', shape: 'stickyNote' },
      ...kinds.map((shape, at) => ({ id: `o${at}`, name: `o${at}`, ...shape.add })),
    ]
    const ws = { model: { objects, connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] }
    for (const box of ['shop', 'api']) {
      const menu = inSession(ws, (handle) => core.sessions.kindsOffered(handle, box, { appIcons: FEW_ICONS }))
      if (!menu || !('groups' in menu)) throw new Error(JSON.stringify(menu))
      const all = menu.groups.flatMap((group) => group.shapes)
      expect(all.length).toBeGreaterThan(190)
      expect(all.filter((shape) => shape.problem !== undefined).length).toBe(box === 'shop' ? 1 : 0)
      inSession(ws, (handle) => {
        for (const { now, problem, to, says } of all) {
          if (now) continue
          const answer = core.sessions.tool(handle, 'change_box_kind', { box_id: box, ...to }, { at: AT })
          if (problem !== undefined) expect(answer, says).toEqual({ refused: `Box ${box} cannot change its kind: ${problem}` })
          else expect(answer, says).toHaveProperty('answer')
          if (problem === undefined) core.sessions.tool(handle, 'move_history', { action: 'undo' }, { at: AT })
        }
      })
    }
    inSession(ws, (handle) => {
      expect(core.sessions.kindsOffered(handle, 'note')).toBeNull()
      expect(core.sessions.kindsOffered(handle, 'gone')).toEqual({ refused: 'There is no box gone.' })
    })
  })
})

describe('what the icon picker offers (J36, J76, #104)', () => {
  const around = libraries()
  const listed = (place: 'browser' | 'space') => ({
    place,
    sets: around[place].map(({ icons, ...details }) => ({ ...details, names: Object.keys(icons) })),
  })
  const custom = [...around.browser, ...around.space].flatMap(({ prefix, icons }) => Object.keys(icons).map((name) => `${prefix}:${name}`))
  const tabs = [...Object.keys(ICON_SETS), 'custom:acme', 'custom:zoo', 'custom:ten', 'custom:team', 'custom:empty', 'custom:gone', 'gone', 'All']
  /** Some of the sets in the workspace itself, and an icon on most boxes, now and then two of an older file. */
  const withIcons = (ws: Workspace, random: Random): Workspace => ({
    ...ws,
    iconSets: [...around.browser.slice(0, 2), around.space[1]!].filter(() => random() < 0.5).map((set) => heldSet(set, Object.keys(set.icons).filter((name) => set.icons[name] !== null && random() < 0.7))),
    model: {
      ...ws.model,
      objects: ws.model.objects.map((o): ModelObject => {
        const icons = Array.from({ length: random() < 0.2 ? 0 : random() < 0.9 ? 1 : 2 }, () => (random() < 0.7 ? pick(random, techIcons).name : pick(random, custom)))
        return { ...o, icons, ...(random() < 0.05 && { shape: 'stickyNote' }) } as ModelObject
      }),
    },
  })
  const typed = (random: Random, attached: readonly string[]): string => {
    const icon = pick(random, techIcons)
    const text = pick(random, [icon.title, icon.name, pick(random, custom), attached[0] ?? icon.title])
    const word = pick(random, text.split(' '))
    const from = Math.floor(random() * word.length)
    return pick(random, ['', '', text, word, word.toUpperCase(), word.slice(0, 1), word.slice(0, 2), word.slice(from, from + 3), ` ${word}  ${text.slice(0, 2)}\u00a0`, 'aws', 'a s', '\u0130', 'nothing has this'])
  }

  it('is the web’s, for boxes of the corpus, whatever is typed, in every tab', () => {
    inSession({ model: { objects: [], connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] }, (handle) => core.sessions.iconsOffered(handle, 'none', { appIcons: techIcons }))
    const counts: Counts = { asked: 0, notes: 0, nothing: 0, more: 0, attached: 0, custom: 0, chosen: 0, shortened: 0 }
    const seen = new Set<string>()
    for (const { file, name, ws } of workspaces(0.1)) {
      const random = drawnFor(`icons ${name}`)
      inSession(withIcons(ws, random), (handle) => {
        const shown = core.sessions.shown(handle).workspace as Workspace
        for (const box of fewOf(shown.model.objects, 3, (o) => o.id)) {
          const attached = box.icons ?? []
          const places = (['browser', 'space'] as const).filter(() => random() < 0.6).map(listed)
          const text = typed(random, attached)
          const set = random() < 0.5 ? undefined : pick(random, tabs)
          const theirs = box.shape === 'stickyNote' ? null : iconMenu(techIcons, catalogueSets(shown.iconSets, places), attached, text, set)
          const ours = core.sessions.iconsOffered(handle, box.id, { text, ...(set !== undefined && { set }), ...((places.length > 0 || random() < 0.5) && { iconSets: places }) })
          const difference = same(ours, theirs)
          if (difference) expect.fail(`${file}, box ${box.id}, "${text}" in ${set}: ${difference}`)
          counts['asked']!++
          if (theirs === null) {
            counts['notes']!++
            continue
          }
          seen.add(theirs.set ?? 'all')
          if (theirs.count === 0) counts['nothing']!++
          if (theirs.more !== undefined) counts['more']!++
          if (theirs.icons[0]?.attached) counts['attached']!++
          if (theirs.icons.some((icon) => icon.custom)) counts['custom']!++
          if (theirs.chosen) counts['chosen']!++
          if (theirs.icons.some((icon) => !icon.custom && icon.short !== icon.title)) counts['shortened']!++
        }
      })
    }
    counts['tabs'] = seen.size
    expectFloors('icons', counts, ICON_FLOORS)
    expect(core.sessions.kept()).toBe(0)
  })

  it('wants the app’s icons where it has not had them, once, and refuses what is no question', async () => {
    const fresh = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
    const base = { model: { objects: [{ id: 'api', kind: 'container', name: 'API' }], connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] }
    const handle = fresh.sessions.open({ base } as never) as number
    expect(fresh.sessions.iconsOffered(handle, 'api')).toEqual({ wants: [{ want: 'appIcons' }] })
    const offered = fresh.sessions.iconsOffered(handle, 'api', { appIcons: techIcons })
    expect(offered).toHaveProperty('count', techIcons.length)
    expect(fresh.sessions.iconsOffered(handle, 'api')).toEqual(offered)
    expect(fresh.sessions.iconsOffered(handle, 'gone')).toEqual({ refused: 'There is no box gone.' })
    const ask = fresh.sessions.iconsOffered as (handle: number, box?: unknown, asked?: unknown) => unknown
    for (const wrong of [[], ['api', { text: 5 }], ['api', { set: 5 }], ['api', { iconSets: 'mine' }]]) expect(ask(handle, ...wrong), JSON.stringify(wrong)).toHaveProperty('refused')
  })

  it('says what set_box_icons then takes: one icon in place of another, and none once it is pressed again', async () => {
    const base = { model: { objects: [{ id: 'api', kind: 'container', name: 'API' }], connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] }
    const handle = core.sessions.open({ base } as never) as number
    const iconSets = [listed('browser')]
    const client = { appIcons: () => techIcons, iconSets: () => iconSets, iconPicture: ({ prefix, name }: { prefix: string; name: string }) => around.browser.find((set) => set.prefix === prefix)?.icons[name] ?? undefined }
    const press = async (text: string) => {
      const menu = core.sessions.iconsOffered(handle, 'api', { text, iconSets, appIcons: techIcons })
      if (!menu || !('icons' in menu)) throw new Error(JSON.stringify(menu))
      const said = await core.sessions.toolLater(handle, 'set_box_icons', { box_id: 'api', icons: menu.icons[0]!.to }, { at: AT }, clientCounting(measured).measure, client)
      expect(said).toHaveProperty('answer')
      return (core.sessions.shown(handle).workspace as Workspace).model.objects[0]!.icons ?? []
    }
    expect(await press('postgresql')).toEqual(['postgresql'])
    expect(await press('acme:billing')).toEqual(['acme:billing'])
    expect(await press('acme:billing')).toEqual([])
    core.sessions.free(handle)
  })
})

// Measured on 2026-12-28, about half of it each: 1,853 views, 1,072 with a notation of their own, 1,185 with
// libraries picked before; each of the 20 libraries was first somewhere.
const SHAPE_FLOORS: Counts = { views: 920, notated: 530, picked: 590, firsts: 15 }
// 412 searches, 338 that found something, 28 a thing of a language, 325 an icon of a cloud.
const SEARCH_FLOORS: Counts = { queries: 412, found: 170, nothing: 37, variants: 14, clouds: 160 }
// 2,948 boxes: 169 notes and ports, 2,675 of a kind that is offered, 1,184 that cannot become some, 1,322 with
// a cloud's kinds, 62 kept as drawn.
const KIND_FLOORS: Counts = { boxes: 1470, none: 84, now: 1330, problems: 590, clouds: 660, drawn: 31 }
// Measured on 2026-12-28: 9,519 boxes, 971 that do not move, 2,439 that can go to the top, 7,848 with places
// to go to, 700 with none, 2,697 with a place two boxes deep or more. About half of that.
const MOVE_FLOORS: Counts = { boxes: 4700, none: 480, top: 1200, places: 3900, nowhere: 350, deep: 1300 }
// Measured on 2026-12-28: 3,001 boxes asked about, 246 of them notes, 1,069 searches that found nothing in
// their tab, 939 with more than is shown, 444 with the box's own first, 289 that show custom icons, 368 in a
// custom set's tab, 101 with the set's name left off a name; each of the 15 tabs. About half of that.
const ICON_FLOORS: Counts = { asked: 1500, notes: 120, nothing: 530, more: 460, attached: 220, custom: 140, chosen: 180, shortened: 50, tabs: 12 }
