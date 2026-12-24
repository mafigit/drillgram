// The session in the core against the reference (#119, sessionWorld.ts): `import_sysml`, SysML v2
// text brought onto a view (J141, J150).
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, emptyWorkspace } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { sysmlLayoutText } from '@drillgram/model/sysml-text'
import { broken as brokenText, importedViews, piecesOf, placedText, sysmlTexts } from './sysmlTexts'
import { fewOf, picker, seeded } from './byName'
import { chainOf } from './corpus'
import { core, arranged, pick, runFamilies, inBoth, shop, answerOf } from './sessionWorld'
import type { FamilyOf } from './sessionWorld'
import { around } from './sessionFamilies'

describe('SysML v2 text brought onto a view (J141, J150, #119)', () => {
  // The reader of the reference here is the app's own for a session with no page (`inPlaceReaders`
  // of session/readers.ts); the cards a text places nowhere are arranged by the engine in both.
  const texts = sysmlTexts().filter((text) => text.length < 6000)
  const recordedText = picker(texts)
  const piece = picker(piecesOf(fewOf(texts, 400).map((text) => ({ text, kerml: false }))))

  const texted = (random: () => number) => {
    const text = recordedText(random)
    const roll = random()
    if (roll < 0.08) return brokenText(random, { text, kerml: false }, piece).text
    if (roll < 0.16) return text
    return placedText(random, text, roll < 0.4 ? 1 : 0)
  }
  const imports: FamilyOf = (random, ws, open) => {
    const { all, box, boxes } = around(random, ws, open)
    const roll = random()
    if (roll < 0.5) {
      if (random() < 0.8) return { name: 'import_sysml', args: { text: texted(random) } }
      const names = ['a.sysml', 'B.sysml', 'src/b.sysml', '😀.sysml']
      const files = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, n) => ({ name: names[n]!, text: random() < 0.6 ? texted(random) : piece(random) }))
      return { name: 'import_sysml', args: { files } }
    }
    if (roll < 0.62) return { name: 'open_view', args: random() < 0.6 && all.length > 0 ? { inside_box_id: box() } : { view_id: pick(random, ws.views).id } }
    if (roll < 0.7) return { name: 'add_box', args: { name: 'Beside', kind: pick(random, ['box', 'container', 'person']), at: { x: 20 * Math.floor(random() * 60), y: 20 * Math.floor(random() * 40) } } }
    if (roll < 0.76) return { name: 'delete_boxes', args: { box_ids: boxes() } }
    if (roll < 0.8) return { name: 'edit_box', args: { box_id: box(), name: pick(random, ['Engine', 'Renamed']) } }
    if (roll < 0.9) return { name: 'read_diagram', args: {} }
    return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
  }

  /** Arguments the schema refuses, mixed with ones it takes. */
  const importArguments: FamilyOf = (random) => {
    const odd = [undefined, null, '', ' ', 5, [], {}, 'part a;', 'part a', '😀', [{ name: 'a.sysml', text: 'part a;' }], [{ name: 'a.sysml', text: 'part a;' }, { name: 'a.sysml', text: '' }], [{ name: '', text: '' }], [{ name: 'x'.repeat(501), text: '' }], [{ text: 'part a;' }], [{ name: 'a' }], [{ name: 'b.sysml', text: 'part b' }, { name: 'a.sysml', text: 'part a;' }], [{ name: 'a.sysml', text: '', more: 1 }], ['part a;'], 'x'.repeat(2_000_001)]
    const args: Record<string, unknown> = {}
    for (const key of ['text', 'files', 'extra']) if (random() < 0.6) args[key] = pick(random, odd)
    return { name: 'import_sysml', args: random() < 0.03 ? undefined : args }
  }

  const IMPORTS = { ontoNothing: imports, ontoCorpus: imports, ontoViews: imports, importArguments } satisfies Record<string, FamilyOf>
  type Imports = keyof typeof IMPORTS
  /**
   * Every call of the four families is compared (3000 each) since the engine is in the core. Of what the
   * imports did, about four fifths of what was measured on 2026-12-22 (3354 imports made 12051 boxes, 8669 of
   * them in others, and kept 4840 members as text), and half of the 629 times the engine was asked, which a
   * new text of the model's tests moves most: never lowered.
   */
  const IMPORT_FLOORS: Record<Imports, number> = { ontoNothing: 2980, ontoCorpus: 2980, ontoViews: 2980, importArguments: 2980 }
  const DID_FLOORS = { imports: 2700, boxes: 9600, nested: 6900, kept: 3850, arranged: 310 }
  it('runs seeded sequences that import SysML texts and folders of them, among other changes, as the reference does', async () => {
    const did = { boxes: 0, imports: 0, kept: 0, nested: 0, arranged: -arranged.asked }
    const bases = { ontoNothing: [chainOf('nothing', emptyWorkspace())], ontoViews: importedViews('imported onto').map((base) => chainOf('imported', base)) }
    const { compared, answered, unported, report } = await runFamilies(IMPORTS, 141, 1200, {}, {
      bases,
      saw: (name, answer) => {
        if (name !== 'import_sysml') return
        const boxes = answer['boxes'] as { parent?: string }[]
        did.imports++
        did.boxes += boxes.length
        did.nested += boxes.filter((one) => one.parent !== undefined).length
        did.kept += answer['kept'] as number
      },
    })
    did.arranged += arranged.asked
    console.log(`session imports of SysML: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session imports of SysML answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}; ${JSON.stringify(did)}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(IMPORT_FLOORS)) expect(compared.get(family as Imports), family).toBeGreaterThan(floor)
    for (const [what, floor] of Object.entries(DID_FLOORS)) expect(did[what as keyof typeof did], what).toBeGreaterThan(floor)
    expect(Object.fromEntries(unported), 'texts not brought').toEqual({})
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)

  const layout = (views: Record<string, [string, number, number, number, number][]>) =>
    `\n${sysmlLayoutText(Object.entries(views).map(([view, boxes]) => ({ view, boxes: boxes.map(([element, x, y, width, height]) => ({ element, x, y, width, height })) })))}\n`
  const positionsOf = (state: Workspace, view: string = ROOT_VIEW_ID) => state.views.find((one) => one.id === view)!.positions

  it('brings a text onto an empty view and one with cards: each box as large as it needs, right of what is there, on the first free place', async () => {
    const one = 'part def Engine {\n    part piston : Piston[4];\n    attribute mass : Real;\n}\n'
    const two = 'package Car {\n    part engine;\n    part seat;\n}\npart wheel;\n' + layout({ Overview: [['Car', 0, 0, 200, 100], ['wheel', 300, 20, 10, 10]], Car: [['Car::engine', 5, 5, 160, 80], ['Car::seat', 5, 400, 160, 80]] })
    const close = 'part a;\npart b;\npart c;\n' + layout({ Overview: [['a', 0, 0, 100, 60], ['b', 60, 10, 100, 60], ['c', 10, 50, 100, 60]] })
    await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: one } },
      { name: 'read_diagram', args: {} },
      { name: 'import_sysml', args: { text: two } },
      { name: 'import_sysml', args: { text: close } },
      { name: 'import_sysml', args: { text: two } },
      { name: 'read_diagram', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'import_sysml', args: { text: one } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    // A card far below on the right pushes the block down to the first free place.
    await inBoth(emptyWorkspace(), [
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'A', at: { x: 0, y: 500 } } as WorkspaceEvent,
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'B', at: { x: 300, y: -40 } } as WorkspaceEvent,
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'C', at: { x: 160, y: 80 } } as WorkspaceEvent,
    ], [{ name: 'import_sysml', args: { text: close } }, { name: 'import_sysml', args: { text: two } }, { name: 'read_diagram', args: {} }])
  })

  it('puts the one box the layout leaves out beside the placed ones, level with the highest, and makes a card as tall as its ports need', async () => {
    const ports = (n: number) => `part def Hub {\n${Array.from({ length: n }, (_, at) => `    ${at % 2 === 0 ? 'in' : 'out'} port p${at} : Plug;\n`).join('')}}\nport def Plug;\n`
    await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: `part a;\npart b;\npart c;${layout({ Overview: [['a', 10, 300, 100, 60], ['c', 400, 220, 500, 60]] })}` } },
      ...[1, 2, 3, 8, 9].map((n) => ({ name: 'import_sysml', args: { text: ports(n) + layout({ Overview: [['Hub', 0, 0, 100, 60]], Hub: [['Hub::p0', -20, 30, 24, 24]] }) } })),
      { name: 'read_diagram', args: {} },
      { name: 'read_workspace', args: {} },
    ])
  })

  it('brings the views of a text with the boxes they expose placed, and the text itself, which a second text finds names in', async () => {
    const car = 'package Car {\n    metadata def Safety { attribute isMandatory : Boolean; }\n    part engine { @Safety { isMandatory = true; } }\n    part seat;\n    view safe {\n        expose Car::*;\n        filter @Safety;\n    }\n}\n' + layout({ Overview: [['Car', 0, 0, 200, 100]], Car: [['Car::engine', 0, 0, 160, 80], ['Car::seat', 300, 0, 160, 80], ['Car::Safety', 600, 0, 160, 80]], 'Car::safe': [['Car::engine', 40, 40, 200, 90]] })
    const more = 'package More {\n    part radio { @Car::Safety { isMandatory = false; } }\n    view all {\n        expose More::*;\n        filter @Car::Safety;\n    }\n}\n'
    const said = await inBoth(emptyWorkspace(), [], [{ name: 'import_sysml', args: { text: car } }, { name: 'import_sysml', args: { text: more } }, { name: 'read_workspace', args: {} }, { name: 'read_diagram', args: {} }])
    expect(answerOf(said[0])['boxes']).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'engine', metaclass: 'PartUsage' })]))
  })

  it('brings a text written by the export with what the diagram draws beyond SysML: kinds, frames, shapes and their sizes', async () => {
    const drawn = sysmlTexts().filter((text) => /metadata DiagramBox/.test(text) && text.length < 6000)
    expect(drawn.length).toBeGreaterThan(20)
    let brought = 0
    for (const text of drawn.slice(0, 60)) {
      const placed = placedText(seeded(7), text)
      brought++
      await inBoth(emptyWorkspace(), shop, [{ name: 'import_sysml', args: { text: placed } }, { name: 'read_diagram', args: {} }])
    }
    expect(brought).toBeGreaterThan(20)
  })

  it('brings a text on its own that grows round its middle, and as many characters as the tool takes however many bytes they are', async () => {
    const drawn = (shape: string) => `part a;\npart words;\npart c;\npackage DiagramLayouts {\n    metadata def DiagramLayout;\n    metadata DiagramBox { element = "words"; id = "words"; kind = "box"; description = "${'What a box says of itself. '.repeat(20)}"; ${shape} }\n    metadata DiagramLayout { viewName = "Overview"; boxes = (("a", 0, 0, 200, 100), ("words", 500, 300, 2, 2), ("c", 1000, 600, 200, 100)); }\n}\n`
    const at = async (shape: string) => {
      const said = await inBoth(emptyWorkspace(), [], [{ name: 'import_sysml', args: { text: drawn(shape) } }, { name: 'read_diagram', args: {} }])
      return (answerOf(said[1])['positions'] as Record<string, { x: number; y: number }>)['words']!
    }
    const [card, words] = [await at(''), await at('shape = "text";')]
    // As wide as every card is, so it moves up alone, by half of what it grew.
    expect([words.x, words.y < card.y], JSON.stringify([card, words])).toEqual([card.x, true])
    const long = `part a; //${'😀'.repeat(600_000)}`
    const said = await inBoth(emptyWorkspace(), [], [{ name: 'import_sysml', args: { files: [{ name: 'a.sysml', text: long }] } }])
    expect(said[0]).toHaveProperty('answer')
  })

  it('refuses in the reference\'s words and order, and brings nothing', async () => {
    const file = (name: string, text = '') => ({ name, text })
    const both = 'Input validation error: Invalid arguments for tool import_sysml: '
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'import_sysml', args: {} },
      { name: 'import_sysml', args: { text: 'part a;', files: [file('a')] } },
      { name: 'import_sysml', args: { text: '' } },
      { name: 'import_sysml', args: { text: 'x'.repeat(2_000_001) } },
      { name: 'import_sysml', args: { files: [] } },
      { name: 'import_sysml', args: { files: [file('')] } },
      { name: 'import_sysml', args: { files: [file('a', 'x'.repeat(1_000_001)), file('b', '😀'.repeat(500_000))] } },
      { name: 'import_sysml', args: { files: [file('a'), file('b'), file('a')] } },
      { name: 'import_sysml', args: { files: Array.from({ length: 2001 }, (_, n) => file(`f${n}`)) } },
      { name: 'import_sysml', args: { text: 'part a' } },
      { name: 'import_sysml', args: { text: 'package P {\n  part 😀;\n}' } },
      { name: 'import_sysml', args: { files: [file('b.sysml', 'part b;'), file('a.sysml', 'part a;\npart ;;')] } },
      { name: 'import_sysml', args: { files: [file('b.sysml', '}'), file('a.sysml', 'package P {')] } },
      { name: 'import_sysml', args: { text: ' ' } },
      { name: 'import_sysml', args: { text: 'import A::*;' } },
      { name: 'import_sysml', args: { files: [file('a.sysml')] } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: `${both}Supply either text or files.` })
    expect(said[1]).toEqual({ refused: `${both}Supply either text or files.` })
    expect(said[6]).toEqual({ refused: `${both}The files hold more than 2,000,000 characters together.` })
  })

  it('brings a text onto a view that opening completes', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: 'part car { part engine; }' } },
      { name: 'add_box', args: { name: 'Driver', at: { x: 600, y: 40 } } },
      (before) => ({ name: 'add_relationship', args: { from: answerOf(before[1])['id'], to: 'car', label: 'drives' } }),
      { name: 'import_sysml', args: { text: 'part wheel;' } },
      // The driver comes onto the view inside the car as it is opened.
      { name: 'open_view', args: { inside_box_id: 'car' } },
      { name: 'import_sysml', args: { text: 'part piston;' } },
      { name: 'import_sysml', args: { text: 'part a;\npart b;' } },
      { name: 'import_sysml', args: { text: 'part piston' } },
      { name: 'add_box', args: { name: 'Beside', at: { x: 0, y: 0 } } },
      { name: 'import_sysml', args: { text: 'part piston;' } },
      { name: 'read_history', args: {} },
    ])
    for (const n of [3, 5, 6]) expect(said[n]).toHaveProperty('answer')
    expect(said[7]).toMatchObject({ refused: expect.stringMatching(/^Line 1, column 12: /) })
  })

  it('brings boxes in boxes, each on the view inside the one around it, however deep', async () => {
    await inBoth(emptyWorkspace(), [], [120, 40].map((deep) => ({ name: 'import_sysml', args: { text: `${'part a { '.repeat(deep)}part b;${' }'.repeat(deep)}` } })))
  })

  it('arranges the cards of a view that a text places nowhere: on the open view, inside a box, on a view, with lines between what is in them, and beside those it places', async () => {
    const text = (said: string) => ({ name: 'import_sysml', args: { text: said } })
    const hub = (names: readonly string[]) => `part def Hub { ${names.map((name) => `port ${name} : Plug;`).join(' ')} }`
    const said = await inBoth(emptyWorkspace(), shop, [
      text('part a;\npart b;'),
      { name: 'move_history', args: { action: 'undo' } },
      text('package P { part a; part b; part c; }'),
      text('part a { part b; }\npart c;\nview v { expose a; expose a::b; expose c; }'),
      // Lines between parts of the cards are lines between the cards, each pair once.
      text('part a { part x; part y; }\npart b { part z; }\npart c;\nconnection : A connect a::x to b::z;\nconnection : B connect a::y to b;\nconnection : C connect b to a;\nconnect c to c;'),
      // Lines only between what is in them, which bring the third card before the second.
      text('part a { part x; }\npart b;\npart c { part y { part z; } }\nconnect a.x to c.y.z;'),
      // Some with a place, the rest beside them.
      text(`part a;\npart b;\npart c;\npart d;\nconnect c to d;${layout({ Overview: [['a', 0, 40, 200, 100], ['b', 300, 0, 600, 300]] })}`),
      // Room for the names of ports, the longest of them; a name of one port or none.
      text(`${hub(['a', 'theVeryLongNameOfAPortThatNeedsItsRoom', 'b'])}\n${hub(['c']).replace('Hub', 'Small')}\nport def Plug;\npart hub : Hub;`),
      { name: 'read_diagram', args: {} },
      { name: 'read_workspace', args: {} },
    ])
    expect(said.every((one) => 'answer' in one)).toBe(true)
    // On the grid of the places the engine gives: none lies on another.
    const places = Object.entries(answerOf(said[8])['positions'] as Record<string, { x: number; y: number }>)
    expect(new Set(places.map(([, at]) => `${at.x} ${at.y}`)).size).toBe(places.length)
  })

  it('arranges ports alone at the top of a text as cards, with the lines between them and what these say', async () => {
    for (const text of [
      'port one;\nport two;\nport three;\ninterface : Plug connect one to two;\nflow of Fuel from two to three;\nconnect one to three;\nconnect three to one;\nport def Plug;',
      'port one;\nport two;',
      'port one;\nport two;\nport three;\nport four;\nport five;\nconnection takesTheOrdersOfTheShop connect one to five;',
      'port four;',
    ]) {
      for (const before of [[], shop]) {
        const said = await inBoth(emptyWorkspace(), before, [{ name: 'import_sysml', args: { text } }, { name: 'read_diagram', args: {} }])
        expect(said.filter((one) => !('answer' in one)), text).toEqual([])
      }
    }
  })

  it('tells the lines of headers left out as their name finds nothing, a line for each of the first five, then how many more', async () => {
    const buses = Array.from({ length: 7 }, (_, at) => `part def B${at + 1} :> Motor, Parts::Part;`).join('\n')
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: `part def Car { part def <m> Motor; }\npart def Bus :> m::\n  Motor;` } },
      { name: 'import_sysml', args: { text: `part def Car { part def Motor; }\n${buses}` } },
      { name: 'import_sysml', args: { text: 'part def Car :> Parts::Part { part engine :>> engine; }' } },
    ])
    expect(answerOf(said[0])['left_out']).toEqual(['Bus refers to m:: Motor, which could not be found; the line was left out.'])
    expect(answerOf(said[1])['left_out']).toEqual([...[1, 2, 3, 4, 5].map((n) => `B${n} refers to Motor, which could not be found; the line was left out.`), 'And 2 more.'])
    expect(answerOf(said[2])).not.toHaveProperty('left_out')
  })

  it('asks for the widths of names no font of the core draws before it arranges, and brings the text once', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: "part 'Ωμέγα';\npart 'Иконки' { part 'Чай' { attribute 'Ω' : Real; } part b; }\nconnect 'Ωμέγα' to 'Иконки';" } },
      { name: 'read_history', args: {} },
    ])
    expect(answerOf(said[1])['total']).toBe(1)
  })
})
