// The session in the core against the reference (#119, sessionWorld.ts), slice 4c: icons, the app's
// own (J7) and custom ones (#104).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { emptyWorkspace, startHistory } from '@drillgram/model'
import type { WorkspaceEvent } from '@drillgram/model'
import { canonical, firstDifference } from '../canonical'
import type { ToolOptions } from '../index'
import { clientCounting } from './coreMeasure'
import { heldSet, outsideClient } from './outside'
import type { Outside, OutsideSet } from './outside'
import techIcons from 'virtual:tech-icons'
import { library } from '../../../../apps/web/tech-icons.vite'
import { ICON_NAMES, iconifyText, libraries, svgText } from './pictures'
import { seeded } from './byName'
import { core, measured, AT, bothOf, coreSaid, historyOf, pick, someOf, runFamilies, inBoth, coreUnported, boxAdded } from './sessionWorld'
import type { Said, FamilyOf, Prepare, Answered } from './sessionWorld'
import { around, earlier } from './sessionFamilies'

// Slice 4c: icons, the app's own (J7) and custom ones (#104).

const importSet = (set: OutsideSet, names: readonly string[]) => {
  const { icons, ...details } = heldSet(set, names)
  return { type: 'iconsImported', set: details, icons } as WorkspaceEvent
}
const APP_ICONS = techIcons.map((icon) => icon.name)

/** The families of slice 4c, mixed with those of the slices before. */
const ICONS = {
  /** Icons searched, put on cards from everywhere they can be had, brought in by the agent, undone and put on again. */
  icons: (random, ws, open, length, reference) => {
    const roll = random()
    const { browser, space } = reference.outside.icons as Required<NonNullable<Outside['icons']>>
    const held = (ws.iconSets ?? []).flatMap((set) => Object.keys(set.icons).map((name) => `${set.prefix}:${name}`))
    const listed = [...browser, ...space].flatMap((set) => Object.keys(set.icons).map((name) => `${set.prefix}:${name}`))
    if (roll < 0.24) {
      const query = () => pick(random, ['acme', 'ACME', ' lion ', 'a', 'post', 'Amazon', 'aws', ':', 'ledger', 'k8s', 'é', 'team:crown', 'nothing has this', '12', ...pick(random, APP_ICONS).split('-')])
      const args = { query: query(), ...(random() < 0.5 && { limit: pick(random, [1, 2, 5, 50]) }) }
      return { name: 'search_icons', args: random() < 0.93 ? args : pick(random, [{}, { query: '' }, { query: '  ' }, { query: 5 }, { query: 'x'.repeat(201) }, { query: 'a', limit: 0 }, { query: 'a', limit: 51 }, { query: 'a', limit: 1.5 }, { query: 'a', limit: 'x' }]) }
    }
    if (roll < 0.52) {
      const from = pick(random, [APP_ICONS, APP_ICONS, listed, listed, listed, held.length > 0 ? held : listed, ['nope', 'acme:nope', 'nobody:billing', 'acme:constructor', 'constructor']])
      const icons = random() < 0.1 ? [] : random() < 0.94 ? [pick(random, from)] : pick(random, [['a', 'b'], ['A'], ['a:b:c'], [':a'], ['a:'], ['-a'], [5], ['a'.repeat(201)], 'acme:billing', undefined, [''], ['a\n']])
      return { name: 'set_box_icons', args: { box_id: around(random, ws, open).box(), icons } }
    }
    if (roll < 0.7) {
      const set = pick(random, [undefined, { prefix: 'mine', name: 'Mine', licence: 'MIT' }, { prefix: 'mine', name: ' Mine ', licence: 'MIT', author: ' ' }, { prefix: 'mine', name: 'Mine', licence: 'Own work' }, { prefix: 'acme', name: 'Acme symbols', licence: 'Own work', author: 'Acme Ltd' }, { prefix: 'aws', name: 'Aws', licence: 'MIT' }])
      if (random() < 0.4) return { name: 'import_icons', args: { ...(set && { set }), iconify: iconifyText(random) } }
      const names = someOf(random, ICON_NAMES, 4)
      return { name: 'import_icons', args: { ...((set ?? random() < 0.5) && { set: set ?? { prefix: 'mine', name: 'Mine', licence: 'MIT' } }), icons: names.map((name) => ({ name, svg: random() < 0.5 ? `<svg viewBox="0 0 9 9"><path d="M${Math.floor(random() * 3)} 0h1"/></svg>` : svgText(random) })) } }
    }
    if (roll < 0.74) {
      // Somebody adds to a library while the session goes on: its next answer is another.
      const set = pick(random, [...browser, ...space])
      set.icons[`new-${Object.keys(set.icons).length}`] = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1"/></svg>'
      return { name: 'search_icons', args: { query: 'new-', limit: 50 } }
    }
    if (roll < 0.84) return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
    if (roll < 0.88) return { name: 'read_diagram', args: {} }
    if (roll < 0.9) {
      const prefixes = [...(ws.iconSets ?? []).map((set) => set.prefix), 'acme', 'zoo', 'mine', 'nobody', 'aws']
      return { name: 'remove_icon_set', args: random() < 0.9 ? { prefix: pick(random, prefixes) } : pick(random, [{}, { prefix: '' }, { prefix: 5 }, { prefix: 'Acme' }, { prefix: 'a'.repeat(41) }, { prefix: ' acme ' }]) }
    }
    if (roll < 0.93) {
      const icon = pick(random, [pick(random, APP_ICONS), pick(random, APP_ICONS), pick(random, held.length > 0 ? held : listed), 'nope'])
      const shape = random() < 0.8 ? 'icon' : pick(random, ['cylinder', 'stickyNote'])
      if (random() < 0.5) return { name: 'add_box', args: { name: 'Orders', shape, ...(random() < 0.9 && { icons: [icon] }) } }
      return { name: 'change_box_kind', args: { box_id: around(random, ws, open).box(), kind: 'box', shape, ...(random() < 0.9 && { icon }) } }
    }
    return earlier(random, ws, open, length, reference)
  },
} satisfies Record<string, FamilyOf>
/** Half the workspaces hold some icons of a set the libraries have as well, a few of one they do not. */
const ICON_STARTS: Partial<Record<keyof typeof ICONS, Prepare>> = {
  icons: (random) => {
    const { browser, space } = libraries()
    return [
      ...(random() < 0.5 ? [importSet(pick(random, [browser[0]!, space[0]!]), ['billing'])] : []),
      ...(random() < 0.3 ? [importSet(browser[1]!, ['lion'])] : []),
      ...(random() < 0.3 ? [importSet({ prefix: 'own', name: 'Zebra', licence: 'MIT', icons: { crown: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1"/></svg>' } }, ['crown'])] : []),
    ]
  },
}
const ICON_TOOLS = ['search_icons', 'set_box_icons', 'import_icons', 'remove_icon_set'] as const
/** The fewest calls compared, a little below what was measured on 2026-12-23 (3998 of 4000), and the fewest each tool answered, well below (1061, 664, 362, and 24 sets removed on 2026-12-29), as they come by luck: never lowered. */
const ICON_FLOOR = 3970
const ICON_ANSWERS: Record<(typeof ICON_TOOLS)[number], number> = { search_icons: 690, set_box_icons: 375, import_icons: 200, remove_icon_set: 12 }
/** Why a picture does not come, as svgIcon.ts and iconFiles.ts say it, and the fewest seeded calls that say each. */
const SKIPPED = ['This is no SVG.', 'It declares entities of its own', 'Nothing of it can be shown', 'It has no size', 'Another file makes the same name', 'It has no picture.', 'It is turned or mirrored', 'Its name is not lower-case'] as const
const SKIPPED_FLOOR = 180
const PICTURES = 3700
const APP_PICTURES = 6000

/** Each of these calls on a session of its own, nothing in it, in both; what the core said. */
async function eachAlone(calls: Iterable<{ name: string; args: unknown }>, seen: (said: Said) => void): Promise<number> {
  let compared = 0
  for (const call of calls) {
    const client = clientCounting(measured)
    const { reference, handle } = bothOf(startHistory(emptyWorkspace()), client.measure)
    try {
      const theirs = await reference.call(call.name, call.args)
      const ours = coreSaid(await core.sessions.toolLater(handle, call.name, call.args, { at: AT }, client.measure, {}))
      if (canonical(ours) !== canonical(theirs)) expect.fail(`call ${compared} ${firstDifference(ours, theirs)}\n${JSON.stringify(call.args)}`)
      const [now, want] = [core.sessions.state(handle).workspace, reference.state().workspace]
      if (canonical(now) !== canonical(want)) expect.fail(`call ${compared}, the workspace: ${firstDifference(now, want)}\n${JSON.stringify(call.args)}`)
      compared++
      seen(ours)
    } finally {
      core.sessions.free(handle)
    }
  }
  return compared
}

describe('the session in the core against sessionEditor, slice 4c: icons (#119)', () => {
  it('runs seeded sequences of icons searched, picked and brought in, mixed with the earlier slices, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(ICONS, 1199, 400, ICON_STARTS, { outside: () => ({ icons: libraries() }) })
    console.log(`session icons: ${JSON.stringify(Object.fromEntries(compared))} calls compared; answered: ${JSON.stringify(Object.fromEntries(ICON_TOOLS.map((tool) => [tool, answered.get(tool)])))}; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    expect(compared.get('icons')).toBeGreaterThan(ICON_FLOOR)
    for (const tool of ICON_TOOLS) expect(answered.get(tool), tool).toBeGreaterThan(ICON_ANSWERS[tool])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)

  it('cleans seeded pictures, files and sets of Iconify\'s, as the reference does, and says what it left out in its words', async () => {
    const random = seeded(1200)
    const calls = function* () {
      for (let call = 0; call < 6000; call++) {
        const set = { prefix: 'mine', name: 'Mine', licence: 'MIT' }
        yield { name: 'import_icons', args: random() < 0.4 ? { ...(random() < 0.5 && { set }), iconify: iconifyText(random) } : { set, icons: someOf(random, ICON_NAMES, 5).map((name) => ({ name, svg: svgText(random) })) } }
      }
    }
    const said = new Map<string, number>()
    let brought = 0
    const compared = await eachAlone(calls(), (ours) => {
      const text = JSON.stringify(ours)
      for (const why of SKIPPED) if (text.includes(why)) said.set(why, (said.get(why) ?? 0) + 1)
      if ('answer' in ours) brought += ((ours as Answered).answer['icons'] as string[]).length
    })
    console.log(`session pictures: ${compared} calls compared, ${brought} pictures brought in; left out: ${JSON.stringify(Object.fromEntries(said))}`)
    expect(brought).toBeGreaterThan(PICTURES)
    expect(SKIPPED.filter((why) => (said.get(why) ?? 0) < SKIPPED_FLOOR), 'reasons seen too seldom').toEqual([])
  }, 600_000)

  it('cleans every picture of the app\'s own library as the reference does', async () => {
    const { file } = library()
    const icons = [...file].map(([name, path]) => ({ name, svg: readFileSync(path, 'utf8') })).filter(({ svg }) => svg.length <= 200_000)
    const calls = function* () {
      for (let at = 0; at < icons.length; ) {
        const batch: typeof icons = []
        for (let size = 0; at < icons.length && batch.length < 200 && size + icons[at]!.svg.length <= 256 * 1024; at++) (batch.push(icons[at]!), (size += icons[at]!.svg.length))
        yield { name: 'import_icons', args: { set: { prefix: 'app', name: 'App', licence: 'MIT' }, icons: batch } }
      }
    }
    let brought = 0
    await eachAlone(calls(), (ours) => void ('answer' in ours && (brought += ((ours as Answered).answer['icons'] as string[]).length)))
    console.log(`session library: ${icons.length} pictures of the app's cleaned alike, ${brought} brought in`)
    expect(brought).toBeGreaterThan(APP_PICTURES)
  }, 600_000)
})

describe('each tool of slice 4c by hand, with its refusals (#119)', () => {
  const box = [boxAdded('softwareSystem', 'Shop', 0)]
  const Shop = 'Shop'
  const svg = (inside: string, root = 'viewBox="0 0 24 24"') => `<svg xmlns="http://www.w3.org/2000/svg" ${root}>${inside}</svg>`
  const path = svg('<path d="M0 0h1"/>')
  const mine = { prefix: 'mine', name: 'Mine', licence: 'Own work' }
  const found = (said: Said | undefined) => (said as Answered).answer['icons'] as { name: string; where: string; set: string; licence: string; author?: string }[]
  const refusedAs = (said: Said | undefined) => (said as { refused: string }).refused
  const set = (icon: string | undefined, box_id = Shop) => ({ name: 'set_box_icons', args: { box_id, icons: icon === undefined ? [] : [icon] } })

  it('finds icons by name and title: custom ones first, each where it can be had, the workspace\'s details before a library\'s', async () => {
    const outside = { icons: libraries() }
    const events = [...box, importSet(libraries().browser[0]!, ['billing', '12'])]
    const search = (query: string, limit?: number) => ({ name: 'search_icons', args: { query, ...(limit !== undefined && { limit }) } })
    const said = await inBoth(emptyWorkspace(), events, [search('acme:', 50), search('LION'), search('Postgresql', 50), search('gone'), search('nothing has this'), search('a', 50), search('a')], outside)
    expect(found(said[0]).map(({ name, where, set, author }) => [name, where, set, author])).toEqual([
      ['acme:12', 'workspace', 'Acme symbols', 'Acme Ltd'], ['acme:billing', 'workspace', 'Acme symbols', 'Acme Ltd'], ['acme:gone', 'browser', 'Acme symbols', 'Acme Ltd'],
      ['acme:ledger', 'browser', 'Acme symbols', 'Acme Ltd'], ['acme:safe', 'browser', 'Acme symbols', 'Acme Ltd'],
    ])
    expect(found(said[1]).map((icon) => icon.name).slice(0, 2)).toEqual(['zoo:aws-lion', 'zoo:lion'])
    // Not how wide its picture is, which the library's list says too: an agent has no use for it.
    expect(found(said[2])).toContainEqual({ name: 'postgresql', title: 'PostgreSQL', set: 'brands', licence: 'CC0-1.0', where: 'app' })
    expect(found(said[3]).map(({ name, where }) => [name, where])).toEqual([['acme:gone', 'browser'], ['team:gone', 'space']])
    expect(found(said[4])).toEqual([])
    // By the sets' names, whatever their case: "10 marks", "Acme symbols" and, by prefix after it, "acme Symbols", "Team & friends".
    expect([...new Set(found(said[5]).filter((icon) => icon.name.includes(':')).map((icon) => icon.name.split(':')[0]))]).toEqual(['ten', 'acme', 'zoo', 'team'])
    expect([found(said[5]).length, found(said[6]).length]).toEqual([50, 20])
  })

  it('has the app\'s icons alone where the client has no custom ones, and refuses what is no query', async () => {
    const said = await inBoth(emptyWorkspace(), [...box, importSet(libraries().browser[0]!, ['billing'])], [
      { name: 'search_icons', args: { query: 'acme:billing' } }, set('acme:billing'), set('acme:ledger'),
      { name: 'search_icons', args: { query: ' ' } }, { name: 'search_icons', args: { query: 'a', limit: 0.5 } }, { name: 'search_icons', args: undefined },
    ])
    expect(said[0]).toEqual({ answer: { icons: [] } })
    expect(said[1]).toEqual({ answer: { changed: true } })
    expect(refusedAs(said[2])).toBe('Unknown icon. Use search_icons to find its name.')
    expect(said.slice(3).every((one) => 'refused' in one)).toBe(true)
  })

  it('puts sets in the order of their names as a reader\'s language has it, and says where it does not know it', async () => {
    const named = (names: string[]): { icons: NonNullable<Outside['icons']> } => ({ icons: { browser: names.map((name, i) => ({ prefix: `s${9 - i}`, name, licence: 'MIT', icons: { lion: path } })) } })
    const search = { name: 'search_icons', args: { query: 'lion', limit: 50 } }
    const order = async (names: string[]) => found((await inBoth(emptyWorkspace(), [], [search], named(names)))[0]).filter((icon) => icon.name.includes(':')).map((icon) => icon.set)
    expect(await order(['b', 'B', 'a-b', 'ab', 'a b', '_a', '(a)', '10', '9', 'A', 'a.b', '$', 'z'])).toEqual(['_a', '(a)', '$', '10', '9', 'A', 'a b', 'a-b', 'a.b', 'ab', 'B', 'b', 'z'])
    expect(await order(['Zebra', 'Ämter', 'Beta', 'Élan', 'Eber'])).toEqual(['Ämter', 'Beta', 'Eber', 'Élan', 'Zebra'])
    // Sets named in another script: ICU's order of its letters is not in the core.
    const empty = core.sessions.open() as number
    const asked = coreSaid(await core.sessions.toolLater(empty, 'search_icons', { query: 'lion' }, { at: AT }, clientCounting(measured).measure, outsideClient(named(['日本', 'Иконки', 'a']))))
    core.sessions.free(empty)
    expect(asked).toEqual({ unported: 'the order of icon sets by names the core cannot compare as ICU does' })
  })

  it('puts an icon of the app\'s, one the workspace holds and one of a library on a card, each as one change, and takes it off', async () => {
    const outside = { icons: libraries() }
    const events = [...box, importSet(libraries().browser[0]!, ['billing'])]
    const said = await inBoth(emptyWorkspace(), events, [
      set('postgresql'), set('postgresql'), set('acme:billing'), set('zoo:lion'), set('acme:safe'), set('team:crown'), set(undefined), set('acme:ledger'), { name: 'move_history', args: { action: 'undo' } }, { name: 'read_workspace', args: {} },
    ], outside)
    expect(said.slice(0, 7)).toEqual([true, false, true, true, true, true, true].map((changed) => ({ answer: { changed } })))
    // Both libraries have the set and this browser's alone the icon: the reference asks the space's for it.
    expect(refusedAs(said[7])).toBe('Unknown icon. Use search_icons to find its name.')
  })

  it('adds a box with an icon and makes a box one, of the app\'s icons and those the workspace holds (J76, J122)', async () => {
    const outside = { icons: libraries() }
    const events = [...box, importSet(libraries().browser[0]!, ['billing'])]
    const add = (icons: unknown) => ({ name: 'add_box', args: { name: 'Orders', shape: 'icon', icons } })
    const make = (icon: unknown, box_id = Shop) => ({ name: 'change_box_kind', args: { box_id, kind: 'box', shape: 'icon', icon } })
    const said = await inBoth(emptyWorkspace(), events, [
      add(['postgresql']), add(['acme:billing']), add([]), make('postgresql'), make('acme:billing'), { name: 'read_workspace', args: {} },
      make('acme:billing'), add(['nope']), make('nope'), add(['acme:ledger']), make('zoo:lion'), make('nope', 'nobody'), add(['a', 'b']), add(['A']), make('A'), make(['a']), { name: 'edit_box', args: { box_id: Shop, icons: ['postgresql'] } },
    ], outside)
    expect(said.slice(0, 6).every((one) => 'answer' in one)).toBe(true)
    expect(said[3]).toEqual({ answer: { id: Shop, kind: 'box', shape: 'icon', icon: 'postgresql', dropped: [] } })
    expect(said.slice(6, 12).map(refusedAs)).toEqual([
      expect.stringContaining('already'), ...Array(2).fill('Unknown icon. Use search_icons to find its name.'),
      'This workspace holds no icon acme:ledger. set_box_icons brings one in from a library.', 'This workspace holds no icon zoo:lion. set_box_icons brings one in from a library.',
      expect.stringContaining('nobody'),
    ])
    expect(said.slice(12, 16).every((one) => 'refused' in one)).toBe(true)
  })

  it('takes a set out of the workspace, its icons with it, as one change, and refuses one it does not hold (J183)', async () => {
    const outside = { icons: libraries() }
    const events = [...box, importSet(libraries().browser[0]!, ['billing'])]
    const remove = (prefix: unknown) => ({ name: 'remove_icon_set', args: { prefix } })
    const search = { name: 'search_icons', args: { query: 'acme:billing' } }
    const read = { name: 'read_history', args: {} }
    const said = await inBoth(emptyWorkspace(), events, [
      set('acme:billing'), search, remove('acme'), search, read, remove('acme'), remove('zoo'), remove('aws'), { name: 'move_history', args: { action: 'undo' } }, search, remove('Acme!'), remove(''), remove(undefined),
    ], outside)
    expect(said[2]).toEqual({ answer: { changed: true } })
    // The library keeps the set.
    expect([1, 3, 9].map((n) => found(said[n])[0]!.where)).toEqual(['workspace', 'browser', 'workspace'])
    expect(JSON.stringify(said[4])).toContain('Removed the icon set \\"Acme symbols\\" from the workspace')
    expect([5, 6, 7].map((n) => refusedAs(said[n]))).toEqual(['acme', 'zoo', 'aws'].map((prefix) => `This workspace holds no icon set with the prefix "${prefix}". search_icons says where an icon is.`))
    expect(said.slice(10).every((one) => 'refused' in one)).toBe(true)
  })

  it('sets and imports icons on a view that opening completes', async () => {
    const inside = { name: 'open_view', args: { inside_box_id: Shop } }
    const files = { name: 'import_icons', args: { set: mine, icons: [{ name: 'a', svg: path }] } }
    const said = await inBoth(emptyWorkspace(), box, [
      inside, set('postgresql'), set('nope'), set(undefined), files, { name: 'import_icons', args: { icons: files.args.icons } }, { name: 'search_icons', args: { query: 'postgresql' } },
      // A change made on it keeps the view.
      { name: 'add_box', args: { name: 'Web app', kind: 'container', at: { x: 0, y: 0 } } }, set('postgresql'), files,
    ])
    expect([1, 3, 4].map((n) => said[n])).toEqual([{ answer: { changed: true } }, { answer: { changed: true } }, { answer: { icons: ['mine:a'] } }])
    expect([refusedAs(said[2]), refusedAs(said[5])]).toEqual(['Unknown icon. Use search_icons to find its name.', 'Name the set: give set with its prefix, name and licence.'])
    // The icon it has by then is in already.
    expect(said.slice(8)).toEqual([{ answer: { changed: true } }, { answer: { changed: false } }])
  })

  it('refuses an icon that is none, one that is gone, one of a set nobody has, a box that is none and what is no name', async () => {
    const said = await inBoth(emptyWorkspace(), box, [
      set('nope'), set('acme:nope'), set('acme:gone'), set('nobody:billing'), set('postgresql', 'nobody'), set('constructor'), set('acme:constructor'),
      { name: 'set_box_icons', args: { box_id: Shop, icons: ['a', 'b'] } }, { name: 'set_box_icons', args: { box_id: Shop, icons: ['A'] } }, { name: 'set_box_icons', args: { box_id: Shop } },
    ], { icons: libraries() })
    expect(said.slice(0, 7).map(refusedAs)).toEqual([...Array(4).fill('Unknown icon. Use search_icons to find its name.'), expect.stringContaining('nobody'), ...Array(2).fill('Unknown icon. Use search_icons to find its name.')])
    expect(refusedAs(said[8])).toContain('must match pattern')
  })

  it('takes no icon of a library the workspace has no room or no name for', async () => {
    const crooked = (icons: Record<string, string>, details: Partial<OutsideSet> = {}): Outside => ({ icons: { browser: [{ prefix: 'odd', name: 'Odd', licence: 'MIT', ...details, icons }] } })
    const long = 'n'.repeat(81)
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set(`odd:${long}`)], crooked({ [long]: path })))[0])).toBe(`"${long}" is no name of an icon: lower-case letters, digits and hyphens.`)
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set('odd:a')], crooked({ a: '<svg/>' })))[0])).toBe('The icon odd:a is no cleaned SVG.')
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set('odd:a')], crooked({ a: path }, { name: ' ' })))[0])).toBe('An icon set needs a name.')
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set('odd:a')], crooked({ a: path }, { name: `x${'n'.repeat(120)}` })))[0])).toBe(`What the set "x${'n'.repeat(120)}" says of itself is too long.`)
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set('aws:a')], crooked({ a: path }, { prefix: 'aws' })))[0])).toBe('The prefix "aws" is that of one of the app\'s own sets.')
    const wide = 'p'.repeat(41)
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set(`${wide}:a`)], crooked({ a: path }, { prefix: wide })))[0])).toBe(`"${wide}" is no prefix of an icon set: lower-case letters, digits and hyphens.`)
  })

  it('brings icons in by name and as a set of Iconify\'s, with what it left out and why', async () => {
    const files = [{ name: 'b', svg: path }, { name: 'a--b', svg: path }, { name: '7', svg: svg('<circle r="4" fill="red" onclick="x()"/>', 'width="16px" height="16"') }, { name: 'a-b', svg: path }, { name: 'bad', svg: 'words' }]
    const iconify = JSON.stringify({ prefix: 'demo', info: { name: 'Demo', license: { title: 'MIT' }, author: { name: 'Studio' } }, width: 24, icons: { b: { body: '<path d="M0 0h1"/>' }, '7': { body: '<script/>' }, turned: { body: '<path/>', rotate: 1 }, 'Bad Name': {}, none: {} } })
    const said = await inBoth(emptyWorkspace(), box, [
      { name: 'import_icons', args: { set: mine, icons: files } }, { name: 'import_icons', args: { set: mine, icons: files.slice(0, 1) } }, set('mine:7'),
      { name: 'import_icons', args: { iconify } }, { name: 'import_icons', args: { set: { ...mine, author: ' ' }, iconify } }, { name: 'read_workspace', args: {} }, { name: 'move_history', args: { action: 'undo' } },
    ])
    expect(said[0]).toEqual({ answer: { icons: ['mine:7', 'mine:b'], skipped: ['a--b.svg: Another file makes the same name, a-b.', 'a-b.svg: Another file makes the same name, a-b.', 'bad.svg: This is no SVG.'] } })
    expect(said[1]).toEqual({ answer: { changed: false } })
    expect(said[3]).toEqual({ answer: { icons: ['demo:b'], skipped: ['7: Nothing of it can be shown once it is cleaned.', 'turned: It is turned or mirrored, which the import does not take.', 'Bad Name: Its name is not lower-case letters, digits and hyphens.', 'none: It has no picture.'] } })
    expect(said[4]).toEqual({ refused: 'The workspace holds another picture under the name mine:b.' })
  })

  it('refuses a set that is not named, one the workspace holds under other words, one of the app\'s and icons that cannot be cleaned', async () => {
    const one = [{ name: 'a', svg: path }]
    const by = (args: object) => ({ name: 'import_icons', args })
    const said = await inBoth(emptyWorkspace(), [importSet({ ...mine, author: 'Me', icons: { a: path } }, ['a'])], [
      by({ icons: one }), by({ set: mine, icons: one }), by({ set: { ...mine, author: 'Me' }, icons: [{ name: 'a', svg: svg('<path d="M9 9"/>') }] }), by({ set: { ...mine, prefix: 'aws' }, icons: one }),
      by({ set: mine, icons: [{ name: 'a', svg: 'words' }, { name: 'b', svg: svg('') }] }), by({ iconify: 'words' }), by({ iconify: '{"prefix":"A","icons":{}}' }), by({ iconify: '{"prefix":"a","icons":{"a":{"body":"<path/>"}}}' }),
      by({ set: { ...mine, prefix: 'other' }, icons: [{ name: 'n'.repeat(81), svg: path }] }),
      by({}), by({ icons: one, iconify: '{}' }), by({ set: mine, icons: [...one, ...one] }), by({ set: mine, icons: [] }), by({ set: { ...mine, prefix: 'A' }, icons: [{ name: 'B', svg: '' }] }), by({ set: { prefix: 'a' }, icons: one }),
    ])
    expect(said.slice(0, 9).map(refusedAs)).toEqual([
      'Name the set: give set with its prefix, name and licence.', 'The workspace holds another set with the prefix "mine": Mine, Own work, by Me.', 'The workspace holds another picture under the name mine:a.',
      'The prefix "aws" is that of one of the app\'s own sets.', 'No icon could be cleaned. a.svg: This is no SVG. b.svg: Nothing of it can be shown once it is cleaned.',
      'set.json: This is no Iconify set: it has no prefix and no icons.', 'set.json: Its prefix "A" is not lower-case letters, digits and hyphens.', 'Name the set: give set with its prefix, name and licence.',
      `"${'n'.repeat(81)}" is no name of an icon: lower-case letters, digits and hyphens.`,
    ])
    expect(refusedAs(said[9])).toContain('Give icons or iconify, one of them.')
    expect(refusedAs(said[10])).toContain('Give icons or iconify, one of them.')
    expect(refusedAs(said[11])).toContain('Use each name once.')
    expect(said.slice(12).every((one) => 'refused' in one)).toBe(true)
  })

  it('keeps to the room there is: 32 KB an icon, 256 KB a call, 2 MB a workspace', async () => {
    // As wide as an icon may be to the byte, and one more.
    const shell = svg('<path d=""/>').length
    const drawn = (length: number, seed = 'M') => svg(`<path d="${seed}${'1'.repeat(length - shell - seed.length)}"/>`)
    const by = (icons: { name: string; svg: string }[], prefix = 'mine') => ({ name: 'import_icons', args: { set: { ...mine, prefix }, icons } })
    const many = (count: number, seed: string) => Array.from({ length: count }, (_, i) => ({ name: `i${i}`, svg: drawn(32 * 1024, seed) }))
    const said = await inBoth(emptyWorkspace(), box, [
      by([{ name: 'most', svg: drawn(32 * 1024) }]), by([{ name: 'more', svg: drawn(32 * 1024 + 1) }]), by(many(9, 'M')), by([{ name: 'a', svg: `<svg viewBox="0 0 1 1">${'\u{1f600}'.repeat(131_000)}<path/></svg>` }]),
      ...Array.from({ length: 8 }, (_, i) => by(many(8, 'M'), `set${i}`)),
    ])
    expect(said[0]).toEqual({ answer: { icons: ['mine:most'] } })
    expect(said[1]).toEqual({ refused: 'No icon could be cleaned. more.svg: It is larger than 32 KB once cleaned.' })
    expect(refusedAs(said[2])).toContain('Send at most 256 KB of icons a call.')
    expect(said[3]).toEqual({ answer: { icons: ['mine:a'] } })
    // 32 KB held and 7 times 256 KB: the eighth is too much.
    expect(said.slice(4).map((one) => ('refused' in one ? one.refused : 'came'))).toEqual([...Array(7).fill('came'), 'The icons of the workspace would be larger than 2 MB together.'])
  })

  it('says what of a set of Iconify\'s it cannot read as JavaScript does, and of a picture nested as deep as no editor nests', () => {
    const unread = (iconify: string) => coreUnported(emptyWorkspace(), 'import_icons', { iconify })
    const icons = '"icons":{"a":{"body":"<path/>"}}'
    expect(unread(`{"prefix":"a","width":1e999,${icons}}`)).toBe('a set of icons that says a number or a text the core cannot read as JavaScript does')
    expect(unread(`{"prefix":"a","info":{"name":"\\ud800"},${icons}}`)).toBe('a set of icons that says a number or a text the core cannot read as JavaScript does')
    expect(unread(`{"prefix":"a","x":${'['.repeat(200)}${']'.repeat(200)},${icons}}`)).toBe('a set of icons that says a number or a text the core cannot read as JavaScript does')
    expect(coreUnported(emptyWorkspace(), 'import_icons', { set: mine, icons: [{ name: 'a', svg: svg(`${'<g>'.repeat(2000)}<path/>`) }] })).toBe('a picture whose elements stand more than 500 deep in each other')
  })

  it('wants the app\'s icons once and keeps them for every session, and a library\'s sets and one picture only where it needs them', () => {
    const handle = core.sessions.open({ history: historyOf(emptyWorkspace(), box) }) as number
    const asked = (name: string, args: unknown, options: ToolOptions = {}) => core.sessions.tool(handle, name, args, { at: AT, ...options })
    const appIcons = [{ name: 'lion', title: 'Lion', set: 'brands', licence: 'MIT' }]
    const iconSets = [{ place: 'browser' as const, sets: [{ prefix: 'zoo', name: 'Zoo', licence: 'MIT', names: ['lion'] }] }]
    try {
      const before = core.sessions.state(handle).length
      const wants = asked('search_icons', { query: 'lion' })
      // Another test may have given the app's icons already: then only the sets are wanted.
      expect([[{ want: 'appIcons' }, { want: 'iconSets' }], [{ want: 'iconSets' }]]).toContainEqual((wants as { wants: unknown }).wants)
      expect(asked('search_icons', { query: 'lion' }, { appIcons, iconSets })).toEqual({ answer: { icons: [{ name: 'zoo:lion', title: 'lion', where: 'browser', set: 'Zoo', licence: 'MIT' }, { ...appIcons[0], where: 'app' }] } })
      expect(asked('search_icons', { query: 'lion' }, { iconSets: null })).toEqual({ answer: { icons: [{ ...appIcons[0], where: 'app' }] } })
      expect(asked('set_box_icons', { box_id: Shop, icons: ['zoo:lion'] })).toEqual({ wants: [{ want: 'iconSets' }] })
      expect(asked('set_box_icons', { box_id: Shop, icons: ['zoo:lion'] }, { iconSets })).toEqual({ wants: [{ want: 'iconPicture', place: 'browser', prefix: 'zoo', name: 'lion' }] })
      expect(asked('set_box_icons', { box_id: Shop, icons: ['zoo:tiger'] }, { iconSets })).toEqual({ refused: 'Unknown icon. Use search_icons to find its name.' })
      expect(asked('set_box_icons', { box_id: 'nobody', icons: ['zoo:lion'] })).toHaveProperty('refused')
      expect(core.sessions.state(handle).length).toBe(before)
      expect(asked('set_box_icons', { box_id: Shop, icons: ['lion'] })).toEqual({ answer: { changed: true } })
      expect(asked('add_box', { name: 'Zoo', shape: 'icon', icons: ['lion'] })).toHaveProperty('answer')
      expect(asked('set_box_icons', { box_id: Shop, icons: ['zoo:lion'] }, { iconSets, iconPictures: { 'zoo:lion': null } })).toHaveProperty('refused')
      expect(asked('set_box_icons', { box_id: Shop, icons: ['zoo:lion'] }, { iconSets, iconPictures: { 'zoo:lion': path } })).toEqual({ answer: { changed: true } })
    } finally {
      core.sessions.free(handle)
    }
  })
})
