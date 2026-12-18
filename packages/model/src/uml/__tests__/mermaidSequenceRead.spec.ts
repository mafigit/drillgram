import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { mermaidSequenceFormat, readMermaidSequence } from '../mermaidSequence'
import { validateDiagram } from '../../diagram/model'

// A Mermaid sequence diagram comes in with its lifelines, messages and fragments; what has no place
// in Drillgram's interaction (notes, boxes round participants, highlighted stretches, numbers,
// activations of its own, menus of participants) is said, counted, never dropped without a word.

const ORDER = [
  '---',
  'title: Ordering',
  'config:',
  '  mirrorActors: false',
  '---',
  'sequenceDiagram',
  '  autonumber',
  '  accTitle: How an order goes',
  '  box Shop',
  '    participant W as Web',
  '    participant A as API',
  '  end',
  '  link A: Docs @ https://example.org/api',
  '  W->>+A: place order',
  '  Note right of A: checks stock',
  '  rect rgb(200, 220, 255)',
  '    A-->>-W: confirmed',
  '  end',
  '  activate W',
  '  Note over W,A: done',
  '  deactivate W',
].join('\n')

describe('a Mermaid sequence diagram read as it is written', () => {
  const read = readMermaidSequence(ORDER)

  it('reads its lifelines, messages and title', () => {
    expect(read.diagram.title).toBe('Ordering')
    expect(read.diagram.elements.map((e) => e.name)).toEqual(['Web', 'API'])
    expect(read.diagram.interaction?.fragments.map((f) => ('text' in f ? f.text : undefined))).toEqual(['place order', 'confirmed'])
  })

  it('says, counted, what it leaves out', () => {
    expect(read.left).toEqual([
      '2 notes',
      '1 box round participants',
      '1 highlighted stretch (rect)',
      'the numbers of the messages (autonumber)',
      '4 activations, drawn as the messages give them',
      '1 menu of a participant',
      'the accessible title',
      'the settings of its front matter',
    ])
  })

  it('reads as the format reads, the format giving only the diagram', () => {
    expect(mermaidSequenceFormat.parse(ORDER)).toEqual(read.diagram)
  })
})

describe('a sequence diagram read as Mermaid reads it', () => {
  const read = (...lines: string[]) => readMermaidSequence(['sequenceDiagram', ...lines].join('\n'))
  const messages = (text: ReturnType<typeof read>) => text.diagram.interaction!.fragments.map((m) => ('kind' in m ? [m.kind, m.from, m.to, m.text] : [m.operator]))
  const lifelines = (text: ReturnType<typeof read>) => text.diagram.elements.map((e) => [e.id, e.name])

  it('reads an arrow with a head at both ends as a message, and says its second head is left out', () => {
    const text = read('  Cook<<->>Waiter: talk', '  Cook<<-->>Waiter: answer')
    expect(lifelines(text)).toEqual([['Cook', 'Cook'], ['Waiter', 'Waiter']])
    expect(messages(text)).toEqual([['sync', 'Cook', 'Waiter', 'talk'], ['reply', 'Cook', 'Waiter', 'answer']])
    expect(text.left).toEqual(['2 messages with a head at both ends, drawn with one'])
  })

  it('counts what an arrow says that a message has no place for', () => {
    const text = read('  Cook-xWaiter: lost', '  Cook--xWaiter: lost reply', '  Cook--)Waiter: later', '  Cook->Waiter: open', '  Cook-->Waiter: open dotted')
    expect(messages(text).map((m) => m[0])).toEqual(['sync', 'reply', 'reply', 'sync', 'reply'])
    expect(text.left).toEqual([
      '2 messages ending in a cross, drawn with an arrowhead',
      '1 dotted asynchronous message, read as a reply',
      '2 messages without an arrowhead, drawn with one',
    ])
  })

  it('keeps a destroy when the lifeline is the receiver, and says so when it sends', () => {
    expect(messages(read('  Cook->>Runner: go', '  destroy Runner', '  Cook-xRunner: done'))).toEqual([['sync', 'Cook', 'Runner', 'go'], ['destroy', 'Cook', 'Runner', 'done']])
    const sends = read('  Cook->>Runner: go', '  destroy Runner', '  Runner->>Cook: bye')
    expect(messages(sends)).toEqual([['sync', 'Cook', 'Runner', 'go'], ['sync', 'Runner', 'Cook', 'bye']])
    expect(sends.left).toEqual(['1 lifeline destroyed as it sends'])
  })

  it('names a participant as a later declaration says', () => {
    expect(lifelines(read('  Cook->>Waiter: x', '  participant Waiter as Head waiter'))).toEqual([['Cook', 'Cook'], ['Waiter', 'Head waiter']])
  })

  it('reads a central connection as a plain message and counts the mark', () => {
    const one = read('  Baker()->>Courier: loaves')
    expect(messages(one)).toEqual([['sync', 'Baker', 'Courier', 'loaves']])
    expect(one.left).toEqual(['1 central connection, drawn as a plain message'])
    const more = read('  Baker->>()Courier: rolls', '  Courier()-)()Baker: paid', '  Baker -->> () Courier: thanks')
    expect(messages(more)).toEqual([
      ['sync', 'Baker', 'Courier', 'rolls'],
      ['async', 'Courier', 'Baker', 'paid'],
      ['reply', 'Baker', 'Courier', 'thanks'],
    ])
    expect(lifelines(more)).toEqual([['Baker', 'Baker'], ['Courier', 'Courier']])
    expect(more.left).toEqual(['4 central connections, drawn as plain messages'])
  })

  it('names a participant by an alias in quotes, without them', () => {
    expect(lifelines(read('  participant B as "Night baker"', '  actor C as "The courier"', '  B->>C: crates'))).toEqual([['B', 'Night baker'], ['C', 'The courier']])
  })

  it('reads statements split by semicolons, an entity code no end of one', () => {
    expect(messages(read('  Cook->>Waiter: one; Waiter->>Cook: two', '  Cook->>Waiter: a#59; b'))).toEqual([
      ['sync', 'Cook', 'Waiter', 'one'],
      ['sync', 'Waiter', 'Cook', 'two'],
      ['sync', 'Cook', 'Waiter', 'a; b'],
    ])
  })

  it("counts a setting of Mermaid's in a directive, on one line or over several", () => {
    expect(readMermaidSequence('%%{init: {"mirrorActors": false}}%%\nsequenceDiagram\n  Cook->>Waiter: x').left).toEqual(["1 setting of Mermaid's"])
    expect(readMermaidSequence('%%{\n  init: { "theme": "dark" }\n}%%\nsequenceDiagram\n  Cook->>Waiter: x').left).toEqual(["1 setting of Mermaid's"])
  })

  it('gives a participant the shape its type says, where Drillgram has one, and counts the others', () => {
    const text = read('  participant Store@{ "type": "database" }', '  participant Line@{ "type": "queue" }', '  participant Guest@{ "type": "actor" }', '  participant Desk@{ "type": "boundary" }', '  Guest->>Desk: order')
    expect(text.diagram.elements.map((e) => [e.id, e.kind, e.shape])).toEqual([
      ['Store', 'box', 'cylinder'],
      ['Line', 'box', 'queue'],
      ['Guest', 'person', undefined],
      ['Desk', 'box', undefined],
    ])
    expect(text.left).toEqual(['1 type of participant it has no place for (boundary)'])
  })

  it('reads participants named with spaces', () => {
    const text = read('  participant Hot kiln', '  Hot kiln->>Mold: fire')
    expect(lifelines(text)).toEqual([['Hot_kiln', 'Hot kiln'], ['Mold', 'Mold']])
    expect(messages(text)).toEqual([['sync', 'Hot_kiln', 'Mold', 'fire']])
  })

  it('reads texts and names without their markup', () => {
    const text = read('  participant C as Head<br/>Cook', '  C->>Waiter: plate<br/>ready #quot;hot#quot; **now**', '  alt <i>hungry</i>', '    Waiter->>C: order', '  end')
    expect(lifelines(text)).toEqual([['C', 'Head\nCook'], ['Waiter', 'Waiter']])
    expect(messages(text)[0]).toEqual(['sync', 'C', 'Waiter', 'plate\nready "hot" now'])
    expect(text.diagram.interaction!.fragments[1]).toMatchObject({ operator: 'alt', operands: [{ guard: 'hungry' }] })
  })

  it('reads every arrow of Mermaid as one message between the two lifelines it names', () => {
    const arrow = fc.constantFrom('->', '-->', '->>', '-->>', '<<->>', '<<-->>', '-x', '--x', '-)', '--)')
    const name = fc.constantFrom('Cook', 'Head cook', 'front-end', 'Käse', 'W')
    fc.assert(
      fc.property(name, arrow, name, fc.boolean(), (from, sign, to, spaced) => {
        fc.pre(from !== to)
        const text = readMermaidSequence(`sequenceDiagram\n  ${from}${spaced ? ' ' : ''}${sign}${spaced ? ' ' : ''}${to}: hi`)
        validateDiagram(text.diagram)
        expect(text.diagram.elements.map((e) => e.name)).toEqual([from, to])
        expect(text.diagram.interaction!.fragments).toHaveLength(1)
      }),
    )
  })
})
