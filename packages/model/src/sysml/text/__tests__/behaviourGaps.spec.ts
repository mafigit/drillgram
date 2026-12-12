import { describe, expect, it } from 'vitest'
import { parseSysml } from '../index'
import { sysmlFormat } from '../../format'
import { sysmlShape } from '../../model'
import type { Diagram, DiagramElement, Relationship } from '../../../diagram/model'

// SysML 6/10's last gaps (#98): the `then` after an entry action that says more than `entry;`, an
// else succession from a start that is no element of the text, an else in a state's body, and the
// style of a line to a box of no name of its own.

const named = (diagram: Diagram, name: string, inside?: string): DiagramElement => {
  const owner = inside === undefined ? undefined : named(diagram, inside)
  const found = diagram.elements.find((element) => element.name === name && (owner === undefined || element.inside === owner.id))
  if (found === undefined) throw new Error(`no ${name}`)
  return found
}
const nameOf = (diagram: Diagram) => (id: string) => diagram.elements.find((element) => element.id === id)?.name
const lines = (diagram: Diagram): string[] =>
  diagram.relationships.map((line) => {
    const { metaclass: kind, ...parts } = (line.sysml ?? {}) as { metaclass: string }
    return `${nameOf(diagram)(line.from)} -> ${nameOf(diagram)(line.to)} ${kind}${Object.keys(parts).length > 0 ? ` ${JSON.stringify(parts)}` : ''}`
  })
const lineOf = (diagram: Diagram, from: DiagramElement, to: DiagramElement): Relationship => {
  const found = diagram.relationships.find((line) => line.from === from.id && line.to === to.id)
  if (found === undefined) throw new Error(`no line ${from.name} -> ${to.name}`)
  return found
}
/** The lines of a text that differ from another's, as `-old` and `+new`, in order. */
function changed(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return [...a.slice(start, a.length - end).map((line) => `-${line}`), ...b.slice(start, b.length - end).map((line) => `+${line}`)]
}
/** The text written from a diagram edited by `edit`, which must read. */
function edited(text: string, edit: (diagram: Diagram) => void): string {
  const diagram = sysmlFormat.parse(text)
  edit(diagram)
  const written = sysmlFormat.serialize(diagram)
  expect(() => parseSysml(written)).not.toThrow()
  return written
}

describe('the `then` after an entry action that says more than `entry;`', () => {
  const MACHINE = `state def Machine {
    entry action init {
        doc /* Lamps on. */
    } then Off;
    state Off;
    state On;
}
state def Lamp {
    entry action warm; then Dark;
    state Dark;
    state Lit;
}
`
  it('is the state machine’s initial transition: a line from its start, the entry action kept as it is', () => {
    const diagram = sysmlFormat.parse(MACHINE)
    expect(lines(diagram)).toEqual(['start -> Off Succession', 'start -> Dark Succession'])
    expect(named(diagram, 'start', 'Machine').sysml).toEqual({ metaclass: 'StartNode' })
    expect(named(diagram, 'Machine').sysml?.unmapped).toEqual(['entry action init {\n        doc /* Lamps on. */\n    }'])
    expect(named(diagram, 'Lamp').sysml).toMatchObject({ entry: 'action warm' })
    expect(named(diagram, 'Lamp').sysml?.unmapped).toBeUndefined()
    expect(sysmlFormat.serialize(diagram)).toBe(MACHINE)
  })

  it('is written back where it was when its target changes, taken out with its line, and written after the entry action when drawn anew', () => {
    const retarget = edited(MACHINE, (diagram) => {
      lineOf(diagram, named(diagram, 'start', 'Machine'), named(diagram, 'Off')).to = named(diagram, 'On').id
      lineOf(diagram, named(diagram, 'start', 'Lamp'), named(diagram, 'Dark')).to = named(diagram, 'Lit').id
    })
    expect(retarget).toBe(MACHINE.replace('} then Off;', '} then On;').replace('entry action warm; then Dark;', 'entry action warm; then Lit;'))
    expect(lines(sysmlFormat.parse(retarget))).toEqual(['start -> On Succession', 'start -> Lit Succession'])
    const gone = edited(MACHINE, (diagram) => {
      diagram.relationships.splice(diagram.relationships.indexOf(lineOf(diagram, named(diagram, 'start', 'Lamp'), named(diagram, 'Dark'))), 1)
    })
    expect(changed(MACHINE, gone)).toEqual(['-    entry action warm; then Dark;', '+    entry action warm;'])
    const drawn = edited(gone, (diagram) => {
      const start = diagram.elements.find((element) => element.inside === named(diagram, 'Lamp').id && element.sysml?.metaclass === 'StartNode')
      // The start went with its line: the import of `gone` has none in Lamp. Drawn anew, it is the state's start.
      const id = start?.id ?? 'start2'
      if (start === undefined) diagram.elements.push({ id, kind: 'box', name: 'start', inside: named(diagram, 'Lamp').id, sysml: { metaclass: 'StartNode' } })
      diagram.relationships.push({ from: id, to: named(diagram, 'Lit').id, sysml: { metaclass: 'Succession' } })
    })
    expect(changed(gone, drawn)).toEqual(['+    then Lit;'])
    expect(lines(sysmlFormat.parse(drawn))).toContain('start -> Lit Succession')
  })

  it('is written right after a drawn state’s entry action, with no `entry;` of its own, and reads back the same', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlStateTransition',
      elements: [
        { id: 'm', kind: 'box', name: 'Lamp', sysml: { metaclass: 'StateDefinition', entry: 'action warm' } },
        { id: 's', kind: 'box', name: 'start', inside: 'm', sysml: { metaclass: 'StartNode' } },
        { id: 'd', kind: 'box', name: 'Dark', inside: 'm', sysml: { metaclass: 'StateUsage' } },
      ],
      relationships: [{ from: 's', to: 'd', sysml: { metaclass: 'Succession' } }],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text.startsWith('state def Lamp {\n    entry action warm;\n    then Dark;\n    state Dark;\n}\n')).toBe(true)
    const back = sysmlFormat.parse(text)
    expect(lines(back)).toEqual(['start -> Dark Succession'])
    expect(back.elements.map((element) => [element.name, element.sysml?.metaclass])).toEqual([['Lamp', 'StateDefinition'], ['start', 'StartNode'], ['Dark', 'StateUsage']])
  })
})

describe('an else succession from a start that is no element of the text', () => {
  const FLOW = `action def Wash {
    action soak;
    action rinse;
    first start then soak;
}
`
  it('is written after a `first start;` of its own at the end of the action, and reads back as the same lines', () => {
    const text = edited(FLOW, (diagram) => {
      const start = named(diagram, 'start', 'Wash')
      diagram.relationships.push({ from: start.id, to: named(diagram, 'rinse').id, label: '[else]', sysml: { metaclass: 'Succession', guard: 'else' } })
    })
    expect(changed(FLOW, text)).toEqual(['+    first start;', '+    else rinse;'])
    const back = sysmlFormat.parse(text)
    expect(lines(back)).toEqual(['start -> soak Succession', 'start -> rinse Succession {"guard":"else"}'])
    expect(back.elements.filter((element) => element.sysml?.metaclass === 'StartNode')).toHaveLength(1)
  })
})

describe('an else in a state’s body', () => {
  const STATES = `state def Heater {
    attribute warm : ScalarValues::Boolean;
    entry; then Off;
    state Off;
    state On;
    state Idle;
    transition first Off if warm then On;
}
`
  it('is a transition guarded by none of the other guards from its state, as SysML has no else there', () => {
    const text = edited(STATES, (diagram) => {
      diagram.relationships.push({ from: named(diagram, 'Off').id, to: named(diagram, 'Idle').id, label: '[else]', sysml: { metaclass: 'Succession', guard: 'else' } })
    })
    expect(changed(STATES, text)).toEqual(['+    transition first Off if not warm then Idle;'])
  })

  it('is written so in a fresh text too, and with no other guard as a transition of no guard', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlStateTransition',
      elements: [
        { id: 'h', kind: 'box', name: 'Heater', sysml: { metaclass: 'StateDefinition' } },
        { id: 'o', kind: 'box', name: 'Off', inside: 'h', sysml: { metaclass: 'StateUsage' } },
        { id: 'n', kind: 'box', name: 'On', inside: 'h', sysml: { metaclass: 'StateUsage' } },
        { id: 'i', kind: 'box', name: 'Idle', inside: 'h', sysml: { metaclass: 'StateUsage' } },
      ],
      relationships: [
        { from: 'o', to: 'n', label: 'Go [warm and ready]', sysml: { metaclass: 'Transition', trigger: 'Go', guard: 'warm and ready' } },
        { from: 'o', to: 'i', label: '[cold]', sysml: { metaclass: 'Transition', guard: 'cold' } },
        { from: 'o', to: 'o', label: '[else]', sysml: { metaclass: 'Succession', guard: 'else' } },
        { from: 'n', to: 'i', label: '[else]', sysml: { metaclass: 'Succession', guard: 'else' } },
      ],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text).not.toMatch(/^\s*else /m)
    expect(text).toContain('    transition first Off if not ((warm and ready) or cold) then Off;\n')
    expect(text).toContain('    transition first On then Idle;\n')
  })
})

describe('a line to or from a box of no name of its own', () => {
  const CHECK = `action def CheckFuel {
    first start;
    then decide;
        if fuelOk then done;
        else refuel;
    action refuel;
}
`
  it('keeps its colour and line style, by the name the import gives the box in the layout', () => {
    const diagram = sysmlFormat.parse(CHECK)
    const decide = named(diagram, 'decide')
    Object.assign(lineOf(diagram, decide, named(diagram, 'refuel')), { colour: 'red', line: 'dashed' })
    Object.assign(lineOf(diagram, named(diagram, 'start'), decide), { line: 'dotted' })
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('source = "CheckFuel::decide";')
    const back = sysmlFormat.parse(text)
    const again = named(back, 'decide')
    expect([lineOf(back, again, named(back, 'refuel')), lineOf(back, named(back, 'start'), again)].map((line) => [line.colour, line.line])).toEqual([
      ['red', 'dashed'],
      [undefined, 'dotted'],
    ])
    // Read and written again unedited: the same text.
    expect(sysmlFormat.serialize(sysmlFormat.parse(text))).toBe(text)
  })

  it('keeps its style for a second box of the same name in one owner, numbered in the layout', () => {
    const TWICE = `action def Route {
    first start;
    then decide;
        if near then walk;
        else ride;
    action walk;
    then decide;
        if wet then ride;
        else done;
    action ride;
    action decide2;
}
`
    const diagram = sysmlFormat.parse(TWICE)
    const [first, second] = diagram.elements.filter((element) => element.name === 'decide')
    Object.assign(lineOf(diagram, first!, named(diagram, 'ride')), { colour: 'teal' })
    Object.assign(lineOf(diagram, second!, named(diagram, 'ride')), { colour: 'red', line: 'dashed' })
    const text = sysmlFormat.serialize(diagram)
    // `decide2` is an action of the text: the second decision is the third of the name.
    expect(text).toContain('source = "Route::decide";')
    expect(text).toContain('source = "Route::decide3";')
    const back = sysmlFormat.parse(text)
    const [one, two] = back.elements.filter((element) => element.name === 'decide')
    expect([lineOf(back, one!, named(back, 'ride')), lineOf(back, two!, named(back, 'ride'))].map((line) => [line.colour, line.line])).toEqual([
      ['teal', undefined],
      ['red', 'dashed'],
    ])
    expect(sysmlFormat.serialize(sysmlFormat.parse(text))).toBe(text)
  })

  it('keeps its place in the layout too', () => {
    const diagram = sysmlFormat.parse(CHECK)
    const inside = diagram.elements.filter((element) => element.inside === named(diagram, 'CheckFuel').id)
    diagram.layout = { boxes: Object.fromEntries(inside.map((element, at) => [element.id, { x: 10 * at, y: 20 * at, width: 60, height: 60 }])), lines: [] }
    const back = sysmlFormat.parse(sysmlFormat.serialize(diagram))
    expect(back.layout?.boxes[named(back, 'decide').id]).toEqual(diagram.layout.boxes[named(diagram, 'decide').id])
  })
})

describe('a send and an accept', () => {
  const SIGNALS = `action def Drive {
    first start;
    then accept go : Go via p;
    then send Stop() to driver;
}
`
  it('are drawn as SysML draws them: a send a box pointed at its right, an accept one with a notch at its left', () => {
    expect([sysmlShape({ metaclass: 'SendActionUsage' }), sysmlShape({ metaclass: 'AcceptActionUsage' }), sysmlShape({ metaclass: 'ActionUsage' })]).toEqual(['tag', 'odd', undefined])
    const diagram = sysmlFormat.parse(SIGNALS)
    expect([named(diagram, 'accept').shape, named(diagram, 'send').shape]).toEqual(['odd', 'tag'])
    expect(sysmlFormat.serialize(diagram)).toBe(SIGNALS)
  })

  it('drawn in their outlines are written fresh with nothing about it in the package at the end', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlActionFlow',
      elements: [
        { id: 'a', kind: 'box', name: 'Drive', sysml: { metaclass: 'ActionDefinition' } },
        { id: 's', kind: 'box', name: 'notify', inside: 'a', shape: 'tag', sysml: { metaclass: 'SendActionUsage', payload: 'Stop()' } },
        { id: 'g', kind: 'box', name: 'wait', inside: 'a', shape: 'odd', sysml: { metaclass: 'AcceptActionUsage', payload: 'go : Go' } },
      ],
      relationships: [],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text).not.toContain('shape')
    expect(sysmlFormat.parse(text).elements.map((element) => element.shape)).toEqual([undefined, 'tag', 'odd'])
  })
})
