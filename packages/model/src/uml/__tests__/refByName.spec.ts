import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  addInteraction,
  addInteractionMessage,
  addObject,
  applyEvent,
  combinedFragments,
  d2Format,
  diagramOfView,
  emptyWorkspace,
  interactionOfRef,
  mermaidCommunicationFormat,
  mermaidSequenceFormat,
  refInteractionName,
  validateWorkspace,
  xmiFormat,
} from '../../index'
import type { CombinedFragment, Diagram, Workspace } from '../../index'
import { readXmiDiagram } from '../xmiRead'

// A ref (an interaction use, UML 2.5.1, 17.7) read back from a file that says only its text (D2,
// Mermaid) is linked on import to the interaction of the workspace that its text names (#45).

const L = ROOT_VIEW_ID

/** A workspace with Clerk and Bank on the Overview and a sequence diagram of each name, each with a call; the last view open. */
function named(...names: string[]): Workspace {
  let ws = addObject(addObject(emptyWorkspace(), L, 'box', 'Clerk'), L, 'box', 'Bank')
  const [clerk, bank] = ws.model.objects.map((o) => o.id)
  for (const name of names) {
    ws = addInteraction(ws, L, name, [clerk!, bank!])
    ws = addInteractionMessage(ws, ws.views.at(-1)!.id, { kind: 'sync', from: clerk!, to: bank!, text: `${name.toLowerCase()}()` })
  }
  return ws
}

/** The interaction a view of this name draws. */
const interactionOf = (ws: Workspace, name: string) => ws.views.find((v) => v.name === name && v.interaction !== undefined)!.interaction!

/** Mermaid's sequence diagram "title" with a call and a ref of `text` over both lifelines. */
const mermaid = (title: string, ...refs: string[]) =>
  ['sequenceDiagram', `  title ${title}`, '  Clerk->>Bank: open()', ...refs.map((text) => `  Note over Clerk,Bank: ref ${text}`)].join('\n')

/** Imported on the view `on`; the refs of the interaction it went into, and that interaction's id. */
function imported(ws: Workspace, text: string, on = L): { ws: Workspace; refs: CombinedFragment[]; into: string } {
  const diagram = mermaidSequenceFormat.parse(text)
  const next = applyEvent(ws, { type: 'diagramImported', view: on, diagram })
  const into = on === L ? next.views.at(-1)!.interaction! : next.views.find((v) => v.id === on)!.interaction!
  expect(() => validateWorkspace(next)).not.toThrow()
  return { ws: next, refs: combinedFragments(next.interactions![into]!).filter((f) => f.operator === 'ref'), into }
}

describe("the name a ref's text gives its interaction", () => {
  it("is the interaction's name, without UML's arguments, return value or attribute (17.7.4)", () => {
    expect(['Fee', ' Fee ', 'Fee(30)', 'Fee (amount = 30)', 'Fee(30): 70', 'paid = Fee(30)', 'paid = Fee(30) : 70', 'Fee: 70'].map(refInteractionName)).toEqual(Array(8).fill('Fee'))
    expect(refInteractionName('Pay late')).toBe('Pay late')
    expect(refInteractionName('')).toBe('')
  })
})

describe('a ref imported from Mermaid or D2 (#45)', () => {
  it("is linked to the workspace's interaction of its name, its text kept as written", () => {
    const ws = named('Fee', 'Pay')
    const { refs } = imported(ws, mermaid('Month', 'Fee(30)', 'Pay'))
    expect(refs.map((r) => [r.text, r.interaction])).toEqual([
      ['Fee(30)', interactionOf(ws, 'Fee')],
      ['Pay', interactionOf(ws, 'Pay')],
    ])
  })

  it('names the interaction by the name of its sequence diagram, else of any view of it; exactly, its case too', () => {
    let ws = named('Fee')
    // Drawn again as a communication diagram "Fee links": its name is still the sequence diagram's.
    ws = applyEvent(ws, { type: 'viewAdded', view: ws.views.at(-1)!.id, name: 'Fee links', copy: false, interaction: interactionOf(ws, 'Fee'), notation: 'umlCommunication' })
    const { refs } = imported(ws, mermaid('Month', 'Fee', 'Fee links', 'fee'))
    expect(refs.map((r) => r.interaction)).toEqual([interactionOf(ws, 'Fee'), undefined, undefined])
  })

  it('stays unlinked when no interaction or several have its name, and says why', () => {
    const ws = named('Fee', 'Fee')
    const { ws: after, refs, into } = imported(ws, mermaid('Month', 'Fee', 'Bonus'))
    expect(refs.map((r) => r.interaction)).toEqual([undefined, undefined])
    expect(refs.map((r) => interactionOfRef(after, r.text ?? '', into))).toEqual([{ why: '2 interactions are called "Fee"' }, { why: 'no interaction is called "Bonus"' }])
    // A ref of no text (made by an agent or in XMI) names none either.
    expect(interactionOfRef(after, ' ', into)).toEqual({ why: 'its text names no interaction' })
  })

  it('never names the interaction it is in, though another has its name: it stays unlinked', () => {
    // "Fee" is open, and the file's ref Fee goes into it: the ref is in "Fee" itself.
    const ws = named('Fee')
    const into = imported(ws, mermaid('Fee', 'Fee'), ws.views.at(-1)!.id)
    expect(into.refs.map((r) => r.interaction)).toEqual([undefined])
    expect(interactionOfRef(into.ws, 'Fee', into.into)).toEqual({ why: 'it is in the interaction called "Fee"' })
    // Imported elsewhere, the file's sequence diagram is a new "Fee" beside the one there: still itself.
    const beside = imported(ws, mermaid('Fee', 'Fee'))
    expect(beside.refs.map((r) => r.interaction)).toEqual([undefined])
    expect(interactionOfRef(beside.ws, 'Fee', beside.into)).toEqual({ why: 'it is in the interaction called "Fee"' })
  })

  it("from a communication diagram's D2 and Mermaid, as from a sequence diagram", () => {
    let ws = named('Fee', 'Month')
    const month = interactionOf(ws, 'Month')
    ws = applyEvent(ws, { type: 'fragmentAdded', view: ws.views.at(-1)!.id, operator: 'ref', operands: [], text: 'Fee(30)', interaction: interactionOf(ws, 'Fee') })
    ws = applyEvent(ws, { type: 'viewAdded', view: ws.views.at(-1)!.id, name: 'Month links', copy: false, interaction: month, notation: 'umlCommunication' })
    const links = ws.views.at(-1)!.id
    for (const format of [d2Format, mermaidCommunicationFormat]) {
      const read = format.parse(format.serialize(diagramOfView(ws, links)))
      const after = applyEvent(ws, { type: 'diagramImported', view: L, diagram: read })
      const into = after.views.at(-1)!.interaction!
      expect(combinedFragments(after.interactions![into]!).map((f) => [f.text, f.interaction]), format.id).toEqual([['Fee(30)', interactionOf(ws, 'Fee')]])
    }
  })

  it("from XMI that links it to none, by its name; one the file links keeps the file's", () => {
    // Drillgram's own XMI of "Month" with a ref of its name only, read into another workspace that has "Fee".
    let from = named('Month')
    from = applyEvent(from, { type: 'fragmentAdded', view: from.views.at(-1)!.id, operator: 'ref', operands: [], text: 'Fee' })
    const read = readXmiDiagram(xmiFormat.serialize(diagramOfView(from, from.views.at(-1)!.id)), { interaction: true }).diagram
    const ws = named('Fee')
    const after = applyEvent(ws, { type: 'diagramImported', view: L, diagram: read })
    const into = after.views.at(-1)!.interaction!
    expect(combinedFragments(after.interactions![into]!).map((f) => f.interaction)).toEqual([interactionOf(ws, 'Fee')])
  })

  it('links a ref to an interaction the same file brought, by its name, when the file names it by none', () => {
    // An XMI file whose "Month" uses "Fee" by its id, and a ref "Fee" of its name only: both come to the Fee the file brought.
    let from = named('Fee', 'Month')
    const view = from.views.at(-1)!.id
    from = applyEvent(from, { type: 'fragmentAdded', view, operator: 'ref', operands: [], text: 'Fee', interaction: interactionOf(from, 'Fee') })
    from = applyEvent(from, { type: 'fragmentAdded', view, operator: 'ref', operands: [], text: 'Fee' })
    const read: Diagram = readXmiDiagram(xmiFormat.serialize(diagramOfView(from, view)), { interaction: true }).diagram
    const after = applyEvent(named(), { type: 'diagramImported', view: L, diagram: read })
    const fee = interactionOf(after, 'Fee')
    const month = after.views.find((v) => v.name === 'Month')!.interaction!
    expect(combinedFragments(after.interactions![month]!).map((f) => f.interaction)).toEqual([fee, fee])
  })

  it('is linked exactly when one interaction other than its own has its name (property)', () => {
    const NAMES = ['Fee', 'Pay', 'fee']
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...NAMES), { maxLength: 4 }), fc.constantFrom(...NAMES), fc.constantFrom('', '(30)', '(30): 70'), (there, name, args) => {
        const ws = named(...there)
        const { refs } = imported(ws, mermaid('Month', `${name}${args}`))
        const same = ws.views.filter((v) => v.interaction !== undefined && v.name === name)
        expect(refs).toHaveLength(1)
        expect(refs[0]!.text).toBe(`${name}${args}`)
        expect(refs[0]!.interaction).toBe(same.length === 1 ? same[0]!.interaction : undefined)
      }),
    )
  })
})
