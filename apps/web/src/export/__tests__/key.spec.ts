import { describe, it, expect } from 'vitest'
import { keyList } from '../key'
import { diagramSvg } from '../svg'
import { LIFTED_DASHES, LINE_DASHES } from '../../components/canvas/lineStyles'
import type { Scene } from '../svg'

// The key explains every colour, shape, icon and line on the diagram (J92), on the canvas
// (CanvasKey.vue) and in the export alike: one list, each entry with an ID that a meaning is kept
// under for the whole workspace.

const measure = (text: string) => text.length * 6
const parse = (svg: string) => new DOMParser().parseFromString(svg, 'image/svg+xml')

const KEY: Scene['key'] = {
  kinds: ['container'],
  external: true,
  relationships: true,
  shapes: [{ kind: 'container', shape: 'cylinder' }],
  icons: [{ name: 'postgresql', title: 'PostgreSQL' }],
  fills: ['blue'],
  lineColours: ['orange'],
  lineStyles: ['dashed'],
  notes: true,
  lifted: true,
  instances: '3',
}

describe('keyList', () => {
  it('lists each thing on the diagram once, by an ID and in words', () => {
    expect(keyList(KEY).map(({ id, words }) => [id, words])).toEqual([
      ['kind:container', 'Container'],
      ['shape:container:cylinder', 'Container, Database shape'],
      ['icon:postgresql', 'PostgreSQL'],
      ['fill:blue', 'Card, blue'],
      ['instances', 'Number of instances'],
      ['external', 'External: not ours'],
      ['note', 'Sticky note'],
      ['relationship', 'Relationship'],
      ['line-colour:orange', 'Relationship, orange'],
      ['line:dashed', 'Relationship, dashed'],
      ['lifted', 'Relationship of their parts, one level down'],
    ])
  })

  it('gives every entry an ID of its own', () => {
    const all = keyList({
      ...KEY,
      groups: true,
      groupStyles: [{ label: 'Region', cloud: 'AWS', colour: '#00a4a6', dashed: true }, { label: 'Region', cloud: 'Google Cloud', colour: '#4285f4', dashed: true }],
      groupColours: [{ colour: 'blue' }, { style: { label: 'Region', cloud: 'AWS', colour: '#00a4a6', dashed: true }, colour: 'blue' }],
      toFrame: true,
      steps: true,
      uml: {
        classifiers: true,
        abstract: true,
        relationships: ['Association', 'Generalization', 'Realization', 'Dependency', 'Include', 'Extend', 'Transition'],
        multiplicities: true,
        actors: true,
        useCases: true,
        states: true,
        pseudostates: ['initial', 'final', 'choice', 'fork', 'join'],
      },
      // Each diagram of UML has its entries too: an activity's (J106), a sequence diagram's (J107).
      activity: { nodes: ['Action', 'CallBehaviorAction', 'ObjectNode', 'InitialNode', 'DecisionNode', 'ForkNode'], flows: ['ControlFlow', 'ObjectFlow'], guards: true, interrupting: true },
      interaction: { messages: ['sync', 'async', 'create', 'destroy'], activations: true, fragments: true },
      // A communication diagram (J112): its links, the messages numbered by nesting.
      communication: true,
      // A timing diagram (J115): its state lines, value lifelines and constraints.
      timing: { states: true, values: true, constraints: true },
    })
    expect(new Set(all.map((entry) => entry.id)).size).toBe(all.length)
  })

  it('draws a sign as the diagram draws the thing', () => {
    const signs = Object.fromEntries(keyList(KEY).map((entry) => [entry.id, entry.sign]))
    expect(signs['fill:blue']).toEqual({ type: 'fill', colour: 'blue' })
    expect(signs['shape:container:cylinder']).toEqual({ type: 'shape', shape: 'cylinder' })
    expect(signs['icon:postgresql']).toEqual({ type: 'icon', name: 'postgresql', title: 'PostgreSQL' })
    expect(signs['line-colour:orange']).toEqual({ type: 'line', colour: 'orange' })
    expect(signs['instances']).toEqual({ type: 'instances', count: '3' })
  })

  it('draws a line of their parts, one level down, with a stroke of its own (F6)', () => {
    const signs = Object.fromEntries(keyList(KEY).map((entry) => [entry.id, entry.sign]))
    expect(signs['lifted']).toEqual({ type: 'line', lifted: true })
    expect(signs['relationship']).toEqual({ type: 'line' })
    // Not one a person can give a line: a dashed or dotted line is theirs (J85).
    expect(Object.values(LINE_DASHES)).not.toContain(LIFTED_DASHES)
  })
})

describe('the exported key', () => {
  const scene: Scene = { title: 'Container View: Online Shop', cards: [], connectors: [], key: KEY, meanings: { 'fill:blue': 'Changes in this release' } }

  it('lists every entry, and a meaning beside its entry', () => {
    const svg = diagramSvg(scene, { measure, icons: new Map([['postgresql', 'data:image/svg+xml;base64,PHN2Zy8+']]) })
    const text = [...parse(svg).querySelectorAll('text')].map((t) => t.textContent)
    for (const words of keyList(KEY).map((entry) => entry.words)) expect(text).toContain(words)
    expect(text).toContain('Changes in this release')
    expect(parse(svg).querySelector('image[href="data:image/svg+xml;base64,PHN2Zy8+"]')).not.toBeNull()
  })

  it('draws the sample of a line one level down as the line is drawn (F6)', () => {
    const svg = diagramSvg(scene, { measure })
    const samples = [...parse(svg).querySelectorAll('[data-key-sign="lifted"] path[stroke-dasharray]')]
    expect(samples.map((path) => path.getAttribute('stroke-dasharray'))).toEqual([LIFTED_DASHES])
  })

  it('wraps a long meaning and makes room for it', () => {
    const long = 'The one database every container of the shop keeps its orders, customers and stock in'
    const short = diagramSvg(scene, { measure })
    const wrapped = diagramSvg({ ...scene, meanings: { 'fill:blue': long } }, { measure })
    const lines = [...parse(wrapped).querySelectorAll('[data-key-meaning] text, text[data-key-meaning]')]
    expect(lines.length).toBeGreaterThan(1)
    expect(Number(parse(wrapped).documentElement.getAttribute('height'))).toBeGreaterThan(Number(parse(short).documentElement.getAttribute('height')))
    expect(Number(parse(wrapped).documentElement.getAttribute('width'))).toBeLessThan(measure(long))
  })
})

describe('the key of a communication diagram (J112)', () => {
  it('says a link carries its messages, numbered by nesting', () => {
    expect(keyList({ ...KEY, communication: true }).find((entry) => entry.id === 'uml:link')).toEqual({
      id: 'uml:link',
      words: 'Link: its messages, numbered by nesting (1, 1.1, 2)',
      sign: { type: 'line' },
    })
  })
})

describe('the key of a timing diagram (J115)', () => {
  it('says what a state line, a value lifeline and a constraint are, each with its own sign', () => {
    const timing = (key: Scene['key']) => keyList(key).filter((entry) => entry.id.startsWith('uml:timing'))
    expect(timing({ ...KEY, timing: { states: true, values: true, constraints: true } })).toEqual([
      { id: 'uml:timing-state', words: 'State line: the state it is in over time', sign: { type: 'timing', sign: 'state' } },
      { id: 'uml:timing-value', words: 'Value lifeline: its value between the crossings', sign: { type: 'timing', sign: 'value' } },
      { id: 'uml:timing-constraint', words: 'Duration or time constraint: {t..t+3}', sign: { type: 'timing', sign: 'constraint' } },
    ])
    expect(timing({ ...KEY, timing: { states: true, values: false, constraints: false } }).map((entry) => entry.id)).toEqual(['uml:timing-state'])
  })

  it('draws each sign in the exported key', () => {
    const svg = diagramSvg({ title: 'Timing', cards: [], connectors: [], key: { kinds: [], external: false, relationships: false, timing: { states: true, values: true, constraints: true } } }, { measure })
    expect([...parse(svg).querySelectorAll('[data-timing-sign]')].map((sign) => sign.getAttribute('data-timing-sign'))).toEqual(['state', 'value', 'constraint'])
  })
})

describe('the device shape (#51)', () => {
  it('has an entry of its own in the key, for each kind drawn in it', () => {
    const entries = keyList({ kinds: ['container', 'box'], external: false, relationships: false, shapes: [{ kind: 'container', shape: 'device' }, { kind: 'box', shape: 'device' }] })
    expect(entries.filter((entry) => entry.id.startsWith('shape:')).map(({ id, words, sign }) => [id, words, sign])).toEqual([
      ['shape:container:device', 'Container, Device shape', { type: 'shape', shape: 'device' }],
      ['shape:box:device', 'Box, Device shape', { type: 'shape', shape: 'device' }],
    ])
  })
})
