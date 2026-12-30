import { describe, expect, it } from 'vitest'
import type { Connection } from '@drillgram/model'
import { lineFormMenu, lineKindPicked, lineSaved, lineSaysNow, lineSysmlKindPicked } from '../lineFormMenu'
import type { LineFormAsked } from '../lineFormMenu'

// What the form of a line asks and saves (J2, J37, J89, J117, J140, J176). LineForm.vue shows it; the core's answer
// is compared with it (packages/core/js/__tests__/lineFields.spec.ts).

const asked = (more: Partial<LineFormAsked> = {}): LineFormAsked => ({ kind: '', sysmlKind: '', technology: '', ...more })
const ids = (more?: Partial<LineFormAsked>) => lineFormMenu(asked(more)).fields.map((field) => field.id)
const line = (more: Partial<Connection> = {}): Connection => ({ id: 'l', from: 'a', to: 'b', ...more })
const ENDS = ['source', 'target'].flatMap((end) => ['multiplicity', 'role', 'navigable'].map((part) => `uml.${end}.${part}`))

describe('what the form of a line asks', () => {
  it('asks what for and how, and what it is where UML or SysML is in use, under Style', () => {
    expect(lineFormMenu(asked())).toEqual({
      fields: [
        { id: 'label', as: 'text', label: 'Label', hint: 'What for? e.g. Sends orders to' },
        { id: 'technology', as: 'text', label: 'Technology', hint: 'How? e.g. HTTPS' },
      ],
      open: [],
    })
    expect(ids({ umlShown: true })).toEqual(['label', 'technology', 'uml.kind'])
    expect(ids({ umlShown: true, sysmlShown: true, kind: 'Dependency' })).toEqual(['label', 'technology', 'uml.kind', 'sysml.kind'])
    const kind = lineFormMenu(asked({ umlShown: true })).fields.at(-1)!
    expect(kind).toMatchObject({ as: 'choice', label: 'UML relationship', under: 'Style', asks: 'save' })
    expect(kind.choices!.slice(0, 2)).toEqual([{ value: '', label: 'UML kind: none' }, { value: 'Association', label: 'Association' }])
  })

  it('asks an association for its ends, and a link and a communication path, which have them too', () => {
    for (const kind of ['Association', 'Aggregation', 'Composition', 'CommunicationPath'] as const) expect(ids({ umlShown: true, kind })).toEqual(['label', 'technology', 'uml.kind', ...ENDS])
    expect(ids({ umlShown: true, kind: 'Link' })).toEqual(['label', 'technology', 'uml.kind', ...ENDS, 'uml.association'])
    expect(ids({ umlShown: true, kind: 'Generalization' })).toEqual(['label', 'technology', 'uml.kind'])
    const [multiplicity, role, navigable] = lineFormMenu(asked({ umlShown: true, kind: 'Association' })).fields.slice(3)
    expect(multiplicity).toEqual({ id: 'uml.source.multiplicity', as: 'text', label: 'Source multiplicity', hint: '1', title: 'Multiplicity at the source', under: 'Style' })
    expect(role).toEqual({ id: 'uml.source.role', as: 'text', label: 'Source role', hint: 'role', title: 'Role at the source', under: 'Style' })
    expect(navigable).toMatchObject({ as: 'choice', title: 'Can the target reach the source?', choices: [{ value: '', label: 'Unsaid' }, { value: 'yes', label: 'Navigable' }, { value: 'no', label: 'Not navigable' }] })
  })

  it('asks a SysML line for its name alone (J176), and one that has a technology for that too', () => {
    expect(lineFormMenu(asked({ sysmlShown: true })).fields[0]).toEqual({ id: 'label', as: 'text', label: 'Name', hint: 'e.g. fuelLine' })
    expect(ids({ sysmlShown: true })).toEqual(['label', 'sysml.kind'])
    expect(ids({ sysmlShown: true, technology: 'HTTPS' })).toEqual(['label', 'technology', 'sysml.kind'])
    // What says its parts has them for its label.
    expect(ids({ umlShown: true, kind: 'Transition' })).toEqual(['trigger', 'guard', 'effect', 'uml.kind'])
    expect(ids({ sysmlShown: true, sysmlKind: 'Transition' })).toEqual(['trigger', 'guard', 'effect', 'sysml.kind'])
    expect(ids({ sysmlShown: true, sysmlKind: 'Succession' })).toEqual(['guard', 'sysml.kind'])
    // In UML too it has its label: what it is there comes first.
    expect(ids({ umlShown: true, kind: 'Dependency', sysmlShown: true, sysmlKind: 'Transition' })).toEqual(['label', 'technology', 'uml.kind', 'sysml.kind'])
  })

  it('asks an extend for its extension point, and a flow of an activity for its guard and whether it interrupts (J104, J106)', () => {
    expect(lineFormMenu(asked({ umlShown: true, kind: 'Extend' })).fields.at(-1)).toEqual({ id: 'uml.extensionPoint', as: 'text', label: 'Extension point', hint: 'Extension point', title: 'Where it extends the use case, e.g. Discount', under: 'Style' })
    for (const kind of ['ControlFlow', 'ObjectFlow'] as const) {
      expect(lineFormMenu(asked({ umlShown: true, kind })).fields.slice(3)).toEqual([
        { id: 'guard', as: 'text', label: 'Guard', hint: '[guard]', title: 'The guard: when the flow is taken', under: 'Style' },
        { id: 'uml.interrupting', as: 'check', label: 'Interrupting', title: 'It stops what runs in the region it leaves', under: 'Style' },
      ])
    }
  })

  it('asks a SysML line for the parts its kind has, and a connection and an interface for what they carry (J143, J147)', () => {
    const parts = (sysmlKind: LineFormAsked['sysmlKind']) => ids({ sysmlShown: true, sysmlKind }).slice(2)
    expect(parts('FlowUsage')).toEqual(['sysml.item', 'sysml.type', 'sysml.sourceChain', 'sysml.targetChain'])
    expect(parts('ConnectionUsage')).toEqual(['sysml.type', 'sysml.sourceChain', 'sysml.targetChain', 'sysml.flows'])
    expect(parts('InterfaceUsage')).toEqual(parts('ConnectionUsage'))
    expect(parts('Require')).toEqual(['sysml.multiplicity'])
    expect(parts('Specialization')).toEqual([])
    const flows = lineFormMenu(asked({ sysmlShown: true, sysmlKind: 'ConnectionUsage' })).fields.at(-1)!
    expect(flows).toMatchObject({ as: 'entries', label: 'Flows it carries', row: 'Flow', adds: { label: 'Add flow', focus: 'item' }, under: 'Style' })
    // One that is added says nothing yet, and what it says is what it is asked.
    expect(flows.adds!.entry).toEqual({ kind: 'flow', name: '', type: '', item: '', runs: 'forward' })
    expect(flows.parts!.map(({ id }) => id)).toEqual(Object.keys(flows.adds!.entry))
  })

  it('opens Style where a look or a kind was picked, and on a view in UML or SysML (#57)', () => {
    for (const more of [{ styled: true }, { modelled: true }, { kind: 'Dependency' }, { sysmlKind: 'Dependency' }] as const) expect(lineFormMenu(asked(more)).open).toEqual(['Style'])
  })
})

describe('what the form of a line saves', () => {
  it('saves nothing where nothing was changed', () => {
    const lines = [line(), line({ label: 'Pays', technology: 'HTTPS' }), line({ uml: { metaclass: 'Association', source: { aggregation: 'shared', multiplicity: '1' }, target: { navigable: true } } }), line({ uml: { metaclass: 'Transition', trigger: 'tick' } }), line({ sysml: { metaclass: 'Transition', guard: 'x' } }), line({ sysml: { metaclass: 'FlowUsage', item: 'Fuel' } })]
    for (const one of lines) expect(lineSaved(one, lineSaysNow(one)), JSON.stringify(one)).toEqual([])
    // Space around it is no change.
    expect(lineSaved(line({ label: 'Pays' }), { ...lineSaysNow(line()), label: ' Pays ' })).toEqual([])
  })

  it('saves its label and technology as one change, its ends as another', () => {
    const one = line({ uml: { metaclass: 'Association' } })
    const said = lineSaysNow(one)
    expect(lineSaved(one, { ...said, label: 'places', ends: { ...said.ends, targetMultiplicity: ' * ', targetNavigable: 'yes' } })).toEqual([
      { type: 'connectionLabelled', connection: 'l', label: 'places', technology: '' },
      { type: 'connectionTyped', connection: 'l', uml: { metaclass: 'Association', source: {}, target: { multiplicity: '*', navigable: true } } },
    ])
  })

  it('makes it another kind at once, with the ends typed so far; a transition keeps what the line said as its parts', () => {
    const { ends } = lineSaysNow(line())
    const typed = { label: '', ends: { ...ends, sourceRole: 'buyer' } }
    expect(lineKindPicked(line(), typed, 'Composition').events).toEqual([{ type: 'connectionTyped', connection: 'l', uml: { metaclass: 'Association', source: { role: 'buyer', aggregation: 'composite' }, target: {} } }])
    expect(lineKindPicked(line({ uml: { metaclass: 'Dependency' } }), typed, '').events).toEqual([{ type: 'connectionTyped', connection: 'l' }])
    const label = 'tick [ready] / go'
    expect(lineKindPicked(line(), { label, ends }, 'Transition')).toMatchObject({ ends: { trigger: 'tick', guard: 'ready', effect: 'go' }, events: [{ uml: { metaclass: 'Transition', trigger: 'tick', guard: 'ready', effect: 'go' } }] })
    expect(lineSysmlKindPicked(line(), { label, ends }, 'Succession')).toMatchObject({ ends: { trigger: '', guard: 'ready', effect: '' }, events: [{ sysml: { metaclass: 'Succession', guard: 'ready' } }] })
    expect(lineSysmlKindPicked(line({ sysml: { metaclass: 'Satisfy' } }), { label, ends }, '').events).toEqual([{ type: 'connectionTyped', connection: 'l', sysml: null }])
  })

  it('changes nothing for a kind it is already, with the ends it has', () => {
    const one = line({ uml: { metaclass: 'Association', source: { role: 'buyer', aggregation: 'shared' } }, sysml: { metaclass: 'Satisfy' } })
    const { label, ends } = lineSaysNow(one)
    expect(lineKindPicked(one, { label, ends }, 'Aggregation').events).toEqual([])
    expect(lineSysmlKindPicked(one, { label, ends }, 'Satisfy').events).toEqual([])
    expect(lineKindPicked(line(), { label, ends }, '').events).toEqual([])
    expect(lineSysmlKindPicked(line(), { label, ends }, '').events).toEqual([])
    expect(lineKindPicked(one, { label, ends: { ...ends, sourceRole: 'payer' } }, 'Aggregation').events).toHaveLength(1)
  })
})
