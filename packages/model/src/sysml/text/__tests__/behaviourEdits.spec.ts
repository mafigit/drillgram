import { describe, expect, it } from 'vitest'
import { parseSysml, readSysmlDiagram } from '../index'
import { sysmlFormat } from '../../format'
import { sysmlTitle } from '../../features'
import type { Diagram, DiagramElement, Relationship } from '../../../diagram/model'

// SysML 6/10 (#98), the gaps its first slice left: edits it refused are written into the text (a
// change of `parallel`, of what a send or an accept says, of a perform's target, a header's `then`
// taken out), `else b;` is a line, the names of successions and transitions stay when their parts
// change, and the places of a start and a done are kept in the layout annotation.

const DRIVE = `package Driving {
    action def Drive {
        first start;
        then action waitGo accept go : Go via p;
        then send Stop() to driver;
        then perform steer;
        then decide check;
            if fast then sprint;
            else crawl;
        action sprint;
        action crawl;
        succession feed first sprint then done;
        first crawl then done;
    }
    state def Machine {
        entry; then Off;
        state Off;
        state On parallel;
        state Busy parallel {
            state a;
        }
        transition toOn first Off accept Go then On;
    }
}
`

const named = (diagram: Diagram, name: string): DiagramElement => {
  const found = diagram.elements.find((element) => element.name === name)
  if (found === undefined) throw new Error(`no ${name}`)
  return found
}
const nameOf = (diagram: Diagram) => (id: string) => diagram.elements.find((element) => element.id === id)?.name
const lines = (diagram: Diagram): string[] =>
  diagram.relationships.map((line) => {
    const { metaclass: kind, ...parts } = (line.sysml ?? {}) as { metaclass: string }
    return `${nameOf(diagram)(line.from)} -> ${nameOf(diagram)(line.to)} ${kind}${Object.keys(parts).length > 0 ? ` ${JSON.stringify(parts)}` : ''}${line.label === undefined ? '' : ` "${line.label}"`}`
  })
/** The lines of a text that differ from another's, as `-old` and `+new`, in order. */
function changed(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return [...a.slice(start, a.length - end).map((line) => `-${line}`), ...b.slice(start, b.length - end).map((line) => `+${line}`)]
}
const lineOf = (diagram: Diagram, from: string, to: string): Relationship => {
  const found = diagram.relationships.find((line) => line.from === named(diagram, from).id && line.to === named(diagram, to).id)
  if (found === undefined) throw new Error(`no line ${from} -> ${to}`)
  return found
}
/** The text written from a diagram edited by `edit`, which must read. */
function edited(text: string, edit: (diagram: Diagram) => void): string {
  const diagram = sysmlFormat.parse(text)
  edit(diagram)
  const written = sysmlFormat.serialize(diagram)
  expect(() => parseSysml(written)).not.toThrow()
  return written
}

describe('edits of behaviour written into an imported text', () => {
  it('writes `parallel` in and out of a state’s header', () => {
    expect(
      changed(DRIVE, edited(DRIVE, (diagram) => {
        const on = named(diagram, 'On')
        const { isParallel: _parallel, ...sysml } = on.sysml!
        on.sysml = sysml
        named(diagram, 'Off').sysml = { ...named(diagram, 'Off').sysml!, isParallel: true }
      })),
    ).toEqual(['-        state Off;', '-        state On parallel;', '+        state Off parallel { }', '+        state On;'])
    expect(
      changed(DRIVE, edited(DRIVE, (diagram) => {
        const busy = named(diagram, 'Busy')
        const { isParallel: _parallel, ...sysml } = busy.sysml!
        busy.sysml = sysml
      })),
    ).toEqual(['-        state Busy parallel {', '+        state Busy {'])
  })

  it('writes what a send and an accept say, each part in its place', () => {
    const text = edited(DRIVE, (diagram) => {
      const send = named(diagram, 'send')
      send.sysml = { ...send.sysml!, payload: 'Halt()', via: 'q', receiver: 'pilot' }
      const accept = named(diagram, 'waitGo')
      const { via: _via, ...sysml } = accept.sysml!
      accept.sysml = { ...sysml, payload: 'stop : Stop' }
    })
    expect(changed(DRIVE, text)).toEqual([
      '-        then action waitGo accept go : Go via p;',
      '-        then send Stop() to driver;',
      '+        then action waitGo accept stop : Stop;',
      '+        then send Halt() via q to pilot;',
    ])
    const back = readSysmlDiagram(text).diagram
    expect(named(back, 'send').sysml).toMatchObject({ payload: 'Halt()', via: 'q', receiver: 'pilot' })
    expect(named(back, 'waitGo').sysml).toMatchObject({ payload: 'stop : Stop' })
    expect(named(back, 'waitGo').sysml?.via).toBeUndefined()
  })

  it('reads a perform’s target, and writes it changed or taken out', () => {
    const diagram = sysmlFormat.parse(DRIVE)
    expect(named(diagram, 'perform action').sysml).toMatchObject({ metaclass: 'PerformActionUsage', performs: 'steer' })
    expect(changed(DRIVE, edited(DRIVE, (one) => {
      const perform = named(one, 'perform action')
      perform.sysml = { ...perform.sysml!, performs: 'Steering::steerHard' }
    }))).toEqual(['-        then perform steer;', '+        then perform Steering::steerHard;'])
    expect(changed(DRIVE, edited(DRIVE, (one) => {
      const perform = named(one, 'perform action')
      const { performs: _performs, ...sysml } = perform.sysml!
      perform.sysml = sysml
    }))).toEqual(['-        then perform steer;', '+        then perform action;'])
    // Its card says what it performs.
    expect(sysmlTitle('perform action', named(diagram, 'perform action').sysml)).toBe('steer')
    // A perform declared with a name gets its target after its type.
    const declared = 'action def A {\n    perform action park : Park;\n}\n'
    expect(changed(declared, edited(declared, (one) => {
      const perform = named(one, 'park')
      perform.sysml = { ...perform.sysml!, performs: 'parking' }
    }))).toEqual(['-    perform action park : Park;', '+    perform action park : Park ::> parking;'])
  })

  it('takes the `then` out of a box’s header when its succession is gone, and writes one changed after it', () => {
    const gone = edited(DRIVE, (diagram) => {
      diagram.relationships.splice(diagram.relationships.indexOf(lineOf(diagram, 'send', 'perform action')), 1)
    })
    expect(changed(DRIVE, gone)).toEqual(['-        then perform steer;', '+        perform steer;'])
    const guarded = edited(DRIVE, (diagram) => {
      const line = lineOf(diagram, 'start', 'waitGo')
      line.sysml = { metaclass: 'Succession', guard: 'ready' }
      line.label = '[ready]'
    })
    expect(changed(DRIVE, guarded)).toEqual(['-        then action waitGo accept go : Go via p;', '+        first start if ready then waitGo;', '+        action waitGo accept go : Go via p;'])
    expect(lines(sysmlFormat.parse(guarded))[0]).toBe('start -> waitGo Succession {"guard":"ready"} "[ready]"')
  })
})

describe('an else after a decision', () => {
  it('is a line with the guard `else`, written back as it was', () => {
    const diagram = sysmlFormat.parse(DRIVE)
    expect(lines(diagram)).toContain('check -> crawl Succession {"guard":"else"} "[else]"')
    expect(named(diagram, 'Drive').sysml?.unmapped).toBeUndefined()
    expect(sysmlFormat.serialize(diagram)).toBe(DRIVE)
  })

  it('is taken out, drawn anew after its decision’s other successions, and written for a guard that says `else`', () => {
    expect(changed(DRIVE, edited(DRIVE, (diagram) => {
      diagram.relationships.splice(diagram.relationships.indexOf(lineOf(diagram, 'check', 'crawl')), 1)
    }))).toEqual(['-            else crawl;'])
    const moved = edited(DRIVE, (diagram) => {
      lineOf(diagram, 'check', 'crawl').to = named(diagram, 'done').id
    })
    expect(changed(DRIVE, moved)).toEqual(['-            else crawl;', '+            else done;'])
    const swapped = edited(DRIVE, (diagram) => {
      const fast = lineOf(diagram, 'check', 'sprint')
      fast.sysml = { metaclass: 'Succession', guard: 'else' }
      fast.label = '[else]'
      const slow = lineOf(diagram, 'check', 'crawl')
      slow.sysml = { metaclass: 'Succession', guard: 'slow' }
      slow.label = '[slow]'
    })
    expect(changed(DRIVE, swapped)).toEqual(['-            if fast then sprint;', '-            else crawl;', '+            if slow then crawl;', '+            else sprint;'])
    expect(lines(sysmlFormat.parse(swapped))).toEqual(expect.arrayContaining(['check -> sprint Succession {"guard":"else"} "[else]"', 'check -> crawl Succession {"guard":"slow"} "[slow]"']))
  })

  it('is written right after its decision in a fresh text, and reads back the same', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlActionFlow',
      elements: [
        { id: 'a', kind: 'box', name: 'Check', sysml: { metaclass: 'ActionDefinition' } },
        { id: 'd', kind: 'box', name: 'enough', inside: 'a', sysml: { metaclass: 'DecisionNode' } },
        { id: 'r', kind: 'box', name: 'refuel', inside: 'a', sysml: { metaclass: 'ActionUsage' } },
        { id: 'g', kind: 'box', name: 'go', inside: 'a', sysml: { metaclass: 'ActionUsage' } },
      ],
      relationships: [
        { from: 'd', to: 'g', label: '[full]', sysml: { metaclass: 'Succession', guard: 'full' } },
        { from: 'd', to: 'r', label: '[else]', sysml: { metaclass: 'Succession', guard: 'else' } },
      ],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text.slice(0, text.indexOf('package DiagramLayouts'))).toBe(`action def Check {
    decide enough;
    else refuel;
    action refuel;
    action go;
    first enough if full then go;
}

`)
    expect(lines(sysmlFormat.parse(text)).sort()).toEqual(lines(drawn).sort())
  })
})

describe('a line to a box of no name of its own', () => {
  const UNNAMED = `action def Drive {
    first start;
    then accept go : Go via p;
    then send Stop() to driver;
    then perform steer;
    action sprint;
    action crawl;
}
action def Other {
    action far;
}
`
  it('names the box in the text, and the line by that name', () => {
    const text = edited(UNNAMED, (diagram) => {
      diagram.relationships.push(
        { from: named(diagram, 'sprint').id, to: named(diagram, 'accept').id, sysml: { metaclass: 'Succession' } },
        { from: named(diagram, 'perform action').id, to: named(diagram, 'crawl').id, sysml: { metaclass: 'Succession' } },
        { from: named(diagram, 'send').id, to: named(diagram, 'sprint').id, label: '[late]', sysml: { metaclass: 'Succession', guard: 'late' } },
      )
    })
    const [was, now] = [UNNAMED.split('\n'), text.split('\n')]
    expect(was.filter((line) => !now.includes(line))).toEqual(['    then accept go : Go via p;', '    then send Stop() to driver;', '    then perform steer;'])
    expect(now.filter((line) => !was.includes(line))).toEqual([
      '    then action accept1 accept go : Go via p;',
      '    then action send1 send Stop() to driver;',
      '    then perform action perform1 ::> steer;',
      '    first sprint then accept1;',
      '    first perform1 then crawl;',
      '    first send1 if late then sprint;',
    ])
    const back = sysmlFormat.parse(text)
    expect(lines(back)).toEqual(expect.arrayContaining(['sprint -> accept1 Succession', 'perform1 -> crawl Succession', 'send1 -> sprint Succession {"guard":"late"} "[late]"']))
    expect(named(back, 'perform1').sysml).toMatchObject({ metaclass: 'PerformActionUsage', performs: 'steer' })
    // A box renamed in the app is named so in the text, and by its lines.
    const renamed = edited(UNNAMED, (diagram) => {
      named(diagram, 'send').name = 'notify'
      diagram.relationships.push({ from: named(diagram, 'notify').id, to: named(diagram, 'crawl').id, sysml: { metaclass: 'Succession' } })
    })
    expect(renamed).toContain('    then action notify send Stop() to driver;\n')
    expect(renamed).toContain('    first notify then crawl;\n')
  })

  it('names a drawn box named by its keyword in a fresh text', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlActionFlow',
      elements: [
        { id: 'a', kind: 'box', name: 'Wait', sysml: { metaclass: 'ActionDefinition' } },
        { id: 'g', kind: 'box', name: 'accept', inside: 'a', sysml: { metaclass: 'AcceptActionUsage', payload: 'go : Go' } },
        { id: 'd', kind: 'box', name: 'decide', inside: 'a', sysml: { metaclass: 'DecisionNode' } },
        { id: 'r', kind: 'box', name: 'run', inside: 'a', sysml: { metaclass: 'ActionUsage' } },
      ],
      relationships: [
        { from: 'g', to: 'd', sysml: { metaclass: 'Succession' } },
        { from: 'd', to: 'r', label: '[fast]', sysml: { metaclass: 'Succession', guard: 'fast' } },
      ],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text).toContain('    action accept1 accept go : Go;\n    decide decide1;\n')
    expect(text).toContain('    first accept1 then decide1;\n    first decide1 if fast then run;\n')
    expect(lines(sysmlFormat.parse(text)).sort()).toEqual(['accept1 -> decide1 Succession', 'decide1 -> run Succession {"guard":"fast"} "[fast]"'])
  })

  it('is refused in words where the box stands in another owner', () => {
    const diagram = sysmlFormat.parse(UNNAMED)
    diagram.relationships.push({ from: named(diagram, 'far').id, to: named(diagram, 'accept').id, sysml: { metaclass: 'Succession' } })
    expect(() => sysmlFormat.serialize(diagram)).toThrow('The succession to "accept" could not be written into its SysML v2 text: "accept" has no name there and stands in "Drive", not in "Other", where the succession is written')
  })
})

describe('the styles of lines of behaviour (#95)', () => {
  it('survive for an else line, a named succession to a done and a named transition', () => {
    const diagram = sysmlFormat.parse(DRIVE)
    Object.assign(lineOf(diagram, 'check', 'crawl'), { colour: 'red', line: 'dashed' })
    Object.assign(lineOf(diagram, 'sprint', 'done'), { colour: 'teal' })
    Object.assign(lineOf(diagram, 'Off', 'On'), { line: 'dotted' })
    const back = sysmlFormat.parse(sysmlFormat.serialize(diagram))
    expect([lineOf(back, 'check', 'crawl'), lineOf(back, 'sprint', 'done'), lineOf(back, 'Off', 'On')].map((line) => [line.colour, line.line])).toEqual([
      ['red', 'dashed'],
      ['teal', undefined],
      [undefined, 'dotted'],
    ])
  })
})

describe('a name given to a box of no name (#95)', () => {
  it('is none that SysML finds there already, an inherited one neither, and the line names the box by it', () => {
    const text = `action def Base {
    action accept1;
}
action def Drive :> Base {
    action sprint;
    then accept go : Go;
}
`
    const written = edited(text, (diagram) => {
      diagram.relationships.push({ from: named(diagram, 'sprint').id, to: diagram.elements.find((one) => one.name === 'accept' && one.sysml?.metaclass === 'AcceptActionUsage')!.id, sysml: { metaclass: 'Succession' } })
    })
    // accept1 is inherited from Base: the new accept is accept2, and the line names it.
    expect(written).toContain('    then action accept2 accept go : Go;\n')
    expect(written).toContain('    first sprint then accept2;\n')
  })
})

describe('the names of successions and transitions', () => {
  it('stay when their parts change', () => {
    expect(changed(DRIVE, edited(DRIVE, (diagram) => {
      const toOn = lineOf(diagram, 'Off', 'On')
      toOn.sysml = { metaclass: 'Transition', trigger: 'Go', guard: 'warm' }
    }))).toEqual(['-        transition toOn first Off accept Go then On;', '+        transition toOn first Off accept Go if warm then On;'])
    expect(changed(DRIVE, edited(DRIVE, (diagram) => {
      const feed = lineOf(diagram, 'sprint', 'done')
      feed.sysml = { metaclass: 'Succession', guard: 'tired' }
    }))).toEqual(['-        succession feed first sprint then done;', '+        succession feed first sprint if tired then done;'])
  })
})

describe('the places of a start and a done', () => {
  it('are kept in the layout annotation, named after their owner, and read back', () => {
    const diagram = sysmlFormat.parse(DRIVE)
    const drive = named(diagram, 'Drive')
    const inside = diagram.elements.filter((element) => element.inside === drive.id)
    diagram.layout = { boxes: Object.fromEntries(inside.map((element, at) => [element.id, { x: 10 * at, y: 20 * at, width: 40, height: 40 }])), lines: [] }
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('("Driving::Drive::start", 0, 0, 40, 40)')
    expect(text).toContain('("Driving::Drive::done", ')
    const back = sysmlFormat.parse(text)
    const start = back.elements.find((element) => element.inside === named(back, 'Drive').id && element.sysml?.metaclass === 'StartNode')!
    const done = back.elements.find((element) => element.inside === named(back, 'Drive').id && element.sysml?.metaclass === 'DoneNode')!
    const was = (metaclass: string) => diagram.layout!.boxes[inside.find((element) => element.sysml?.metaclass === metaclass)!.id]
    expect(back.layout?.boxes[start.id]).toEqual(was('StartNode'))
    expect(back.layout?.boxes[done.id]).toEqual(was('DoneNode'))
    // Read and written again unedited: the same text.
    expect(sysmlFormat.serialize(sysmlFormat.parse(text))).toBe(text)
  })

  it('are kept for a drawn action flow and a state machine’s start, written fresh', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlActionFlow',
      elements: [
        { id: 'a', kind: 'box', name: 'Brew', sysml: { metaclass: 'ActionDefinition' } },
        { id: 's', kind: 'box', name: 'start', inside: 'a', sysml: { metaclass: 'StartNode' } },
        { id: 'f', kind: 'box', name: 'fill', inside: 'a', sysml: { metaclass: 'ActionUsage' } },
        { id: 'd', kind: 'box', name: 'done', inside: 'a', sysml: { metaclass: 'DoneNode' } },
        { id: 'm', kind: 'box', name: 'Machine', sysml: { metaclass: 'StateDefinition' } },
        { id: 'i', kind: 'box', name: 'start', inside: 'm', sysml: { metaclass: 'StartNode' } },
        { id: 'o', kind: 'box', name: 'Off', inside: 'm', sysml: { metaclass: 'StateUsage' } },
      ],
      relationships: [
        { from: 's', to: 'f', sysml: { metaclass: 'Succession' } },
        { from: 'f', to: 'd', sysml: { metaclass: 'Succession' } },
        { from: 'i', to: 'o', sysml: { metaclass: 'Succession' } },
      ],
      layout: {
        boxes: { s: { x: 1, y: 2, width: 40, height: 40 }, f: { x: 60, y: 2, width: 160, height: 80 }, d: { x: 240, y: 2, width: 40, height: 40 }, i: { x: 5, y: 6, width: 40, height: 40 }, o: { x: 80, y: 6, width: 160, height: 80 } },
        lines: [],
      },
    }
    const back = sysmlFormat.parse(sysmlFormat.serialize(drawn))
    const place = (name: string, owner: string) => back.layout?.boxes[back.elements.find((element) => element.name === name && element.inside === named(back, owner).id)!.id]
    expect([place('start', 'Brew'), place('done', 'Brew'), place('start', 'Machine')]).toEqual([drawn.layout!.boxes.s, drawn.layout!.boxes.d, drawn.layout!.boxes.i])
  })
})
