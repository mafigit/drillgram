import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { parseSysml, readSysmlLayout, readSysmlMembers, sysmlLayoutMember, SysmlEditError, SysmlTextEditor, writeSysml, writeSysmlLayout } from '../index'
import type { SysmlEditTarget, SysmlMemberDescription, SysmlSpan, SysmlTextDocument, SysmlViewLayout, SysmlWrittenMetaclass } from '../index'

// Properties of the writer (SysML 3/10): fresh text reads back to its description, and any
// sequence of edits changes only the text of what it touched and leaves a text that reads.

const DEFINITIONS: SysmlWrittenMetaclass[] = [
  'AttributeDefinition', 'EnumerationDefinition', 'OccurrenceDefinition', 'ItemDefinition', 'PartDefinition', 'PortDefinition', 'ConnectionDefinition', 'FlowDefinition',
  'InterfaceDefinition', 'AllocationDefinition', 'ActionDefinition', 'CalculationDefinition', 'StateDefinition', 'ConstraintDefinition', 'RequirementDefinition',
  'ConcernDefinition', 'CaseDefinition', 'AnalysisCaseDefinition', 'VerificationCaseDefinition', 'UseCaseDefinition', 'ViewDefinition', 'ViewpointDefinition',
  'RenderingDefinition', 'MetadataDefinition',
]
const USAGES: SysmlWrittenMetaclass[] = [
  'AttributeUsage', 'EnumerationUsage', 'OccurrenceUsage', 'ItemUsage', 'PartUsage', 'PortUsage', 'ConnectionUsage', 'InterfaceUsage', 'AllocationUsage', 'ActionUsage',
  'CalculationUsage', 'StateUsage', 'ConstraintUsage', 'RequirementUsage', 'ConcernUsage', 'CaseUsage', 'AnalysisCaseUsage', 'VerificationCaseUsage', 'UseCaseUsage',
  'ViewUsage', 'ViewpointUsage', 'RenderingUsage',
]

const name = fc.constantFrom('a', 'Car', 'engine', 'Sports Car', 'part', "it's", 'x1', 'Größe')
const qualified = fc.constantFrom('A', 'Vehicles::Car', "P::'Front Wheel'", 'ISQ::MassValue', 'Real')
const chain = fc.oneof(qualified, fc.constantFrom('a.b', 'engine.fuelIn', "v::w.'x y'"))
const value = fc.constantFrom('1', '1500 [kg]', '"s"', 'a.b + 2', 'true', '-0.5')
const multiplicity = fc.constantFrom('[1]', '[0..*]', '[*]', '[2..4]')
const doc = fc.constantFrom('A thing.', 'Two\nlines.', 'Three\n\n  indented lines.')
const text = fc.constantFrom(
  'import ISQ::*;',
  'private part a;',
  'alias C for Vehicles::Car;',
  'comment /* note */',
  '#Safety part s;',
  'private action a {\n    first start;\n\n    then done;\n}',
)

const relationship = fc.oneof(
  fc.record({
    kind: fc.constant('relationship' as const),
    relationship: fc.constantFrom('connect' as const, 'bind' as const, 'allocate' as const, 'flow' as const, 'succession' as const),
    source: chain,
    target: chain,
  }),
  fc.record({ kind: fc.constant('relationship' as const), relationship: fc.constant('satisfy' as const), source: chain, target: qualified }),
  fc.record({ kind: fc.constant('relationship' as const), relationship: fc.constant('dependency' as const), source: qualified, target: qualified }),
)

const { member, inPackage } = fc.letrec<{ member: SysmlMemberDescription; inPackage: SysmlMemberDescription; package: SysmlMemberDescription; definition: SysmlMemberDescription; usage: SysmlMemberDescription }>((tie) => {
  const members = (of: 'member' | 'inPackage') => fc.array(tie(of), { minLength: 1, maxLength: 3 })
  return {
    member: fc.oneof({ depthSize: 'small', withCrossShrink: true }, tie('usage'), relationship, fc.record({ kind: fc.constant('text' as const), text }), tie('definition')),
    inPackage: fc.oneof({ depthSize: 'small', withCrossShrink: true }, tie('definition'), tie('usage'), relationship, tie('package')),
    package: fc.record(
      { kind: fc.constant('element' as const), metaclass: fc.constant('Package' as const), name, doc, members: members('inPackage') },
      { requiredKeys: ['kind', 'metaclass', 'name'] },
    ),
    definition: fc.record(
      {
        kind: fc.constant('element' as const),
        metaclass: fc.constantFrom(...DEFINITIONS),
        name,
        shortName: fc.constantFrom('d1', 'D 2'),
        isAbstract: fc.constant(true),
        specializes: fc.array(qualified, { minLength: 1, maxLength: 2 }),
        doc,
        members: members('member'),
      },
      { requiredKeys: ['kind', 'metaclass', 'name'] },
    ),
    usage: fc.record(
      {
        kind: fc.constant('element' as const),
        metaclass: fc.constantFrom(...USAGES),
        name,
        shortName: fc.constantFrom('u1'),
        isAbstract: fc.constant(true),
        direction: fc.constantFrom('in' as const, 'out' as const, 'inout' as const),
        type: qualified,
        multiplicity,
        specializes: fc.array(chain, { minLength: 1, maxLength: 2 }),
        redefines: fc.array(chain, { minLength: 1, maxLength: 2 }),
        value,
        doc,
        members: members('member'),
      },
      { requiredKeys: ['kind', 'metaclass'] },
    ).map((usage) => {
      // An allocation's declaration has no value (SysML 2.0, 8.2.2.14).
      if (usage.metaclass !== 'AllocationUsage' || usage.value === undefined) return usage
      const { value: _, ...rest } = usage
      return rest
    }),
  }
})

const model = fc.array(fc.oneof(inPackage, member), { minLength: 1, maxLength: 3 })

const layout: fc.Arbitrary<SysmlViewLayout[]> = fc.array(
  fc.record({
    view: fc.string({ maxLength: 8 }),
    boxes: fc.array(
      fc.record({
        element: fc.string({ maxLength: 12 }),
        x: fc.integer({ min: -100_000, max: 100_000 }).map((n) => n / 100),
        y: fc.integer({ min: -100_000, max: 100_000 }).map((n) => n / 100),
        width: fc.integer({ min: 0, max: 100_000 }).map((n) => n / 4),
        height: fc.integer({ min: 0, max: 1000 }),
      }),
      { maxLength: 4 },
    ),
  }),
  { maxLength: 3 },
)

describe('fresh text', () => {
  it('reads back to the description it was written from, and writes the same again', () => {
    fc.assert(
      fc.property(model, (members) => {
        const text = writeSysml(members)
        const read = readSysmlMembers(parseSysml(text))
        expect(read).toEqual(members)
        expect(writeSysml(read)).toBe(text)
      }),
      { numRuns: 150 },
    )
  })

  it('keeps a layout that reads back to the same positions, apart from the model', () => {
    fc.assert(
      fc.property(model, layout, (members, views) => {
        const document = parseSysml(writeSysml([...members, sysmlLayoutMember(views)]))
        expect(readSysmlLayout(document)).toEqual(views)
        expect(readSysmlMembers(document)).toEqual(members)
      }),
      { numRuns: 60 },
    )
  })
})

// --- edits

type Edit =
  | { op: 'rename'; pick: number; name: string }
  | { op: 'references'; pick: number; role: 'typing' | 'specialization' | 'redefinition'; names: string[] }
  | { op: 'multiplicity'; pick: number; multiplicity: string | undefined }
  | { op: 'abstract'; pick: number; isAbstract: boolean }
  | { op: 'direction'; pick: number; direction: 'in' | 'out' | 'inout' | undefined }
  | { op: 'doc'; pick: number; doc: string | undefined }
  | { op: 'value'; pick: number; value: string | undefined }
  | { op: 'add'; pick: number; top: boolean; member: SysmlMemberDescription }
  | { op: 'remove'; pick: number }
  | { op: 'move'; pick: number; to: number; top: boolean }
  | { op: 'layout'; views: SysmlViewLayout[] }

const pick = fc.nat()
const edit: fc.Arbitrary<Edit> = fc.oneof(
  fc.record({ op: fc.constant('rename' as const), pick, name }),
  fc.record({ op: fc.constant('references' as const), pick, role: fc.constantFrom('typing' as const, 'specialization' as const, 'redefinition' as const), names: fc.array(qualified, { maxLength: 2 }) }),
  fc.record({ op: fc.constant('multiplicity' as const), pick, multiplicity: fc.option(multiplicity, { nil: undefined }) }),
  fc.record({ op: fc.constant('abstract' as const), pick, isAbstract: fc.boolean() }),
  fc.record({ op: fc.constant('direction' as const), pick, direction: fc.option(fc.constantFrom('in' as const, 'out' as const, 'inout' as const), { nil: undefined }) }),
  fc.record({ op: fc.constant('doc' as const), pick, doc: fc.option(doc, { nil: undefined }) }),
  fc.record({ op: fc.constant('value' as const), pick, value: fc.option(value, { nil: undefined }) }),
  fc.record({ op: fc.constant('add' as const), pick, top: fc.boolean(), member }),
  fc.record({ op: fc.constant('remove' as const), pick }),
  fc.record({ op: fc.constant('move' as const), pick, to: pick, top: fc.boolean() }),
  fc.record({ op: fc.constant('layout' as const), views: layout }),
)

/** A text of the model, with notes and blank lines put between its lines. */
const sourceText = fc.tuple(model, fc.array(fc.tuple(fc.nat(), fc.constantFrom('', '// note')), { maxLength: 4 })).map(([members, extras]) => {
  const lines = writeSysml(members).split('\n')
  for (const [at, extra] of extras) {
    const index = at % lines.length
    const indent = /^[ \t]*/.exec(lines[index]!)![0]
    lines.splice(index, 0, extra === '' ? '' : indent + extra)
  }
  return lines.join('\n')
})

/** The whole lines a span is on, with the line end after them. */
function lines(text: string, span: SysmlSpan): SysmlSpan {
  const start = text.lastIndexOf('\n', span.start - 1) + 1
  const lineEnd = text.indexOf('\n', span.end)
  return { start, end: lineEnd < 0 ? text.length : lineEnd + 1 }
}

/** What changed between two texts: a stretch of the first. */
function changed(before: string, after: string): SysmlSpan | undefined {
  if (before === after) return undefined
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let end = 0
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  return { start, end: before.length - end }
}

const within = (inner: SysmlSpan, outer: SysmlSpan) => inner.start >= outer.start && inner.end <= outer.end

function at(document: SysmlTextDocument, start: number) {
  return document.all().find((element) => element.span.start === start && element.metaclass !== 'Documentation')
}

describe('edits', () => {
  it('leave an unedited text as it was', () => {
    fc.assert(
      fc.property(sourceText, (text) => {
        expect(new SysmlTextEditor(parseSysml(text)).print()).toBe(text)
      }),
      { numRuns: 100 },
    )
  })

  it('change only the text of what they touch, each leaves a text that reads, and one refused changes nothing', () => {
    fc.assert(
      fc.property(sourceText, fc.array(edit, { minLength: 1, maxLength: 8 }), (text, edits) => {
        const document = parseSysml(text)
        const fresh = new SysmlTextEditor(document)
        let live: SysmlEditTarget[] = document.all().filter((element) => element.metaclass !== 'Documentation')
        let before = text
        for (const step of edits) {
          live = live.filter((target) => {
            try {
              fresh.span(target)
              return true
            } catch {
              return false
            }
          })
          const target = step.op === 'layout' || live.length === 0 ? undefined : live[step.pick % live.length]!
          if (step.op !== 'layout' && step.op !== 'add' && target === undefined) continue
          const scope = (of: SysmlEditTarget | undefined): SysmlSpan => (of === undefined ? { start: 0, end: before.length } : lines(before, fresh.span(of)))
          let allowed = target === undefined ? scope(undefined) : scope(target)
          let check: ((document: SysmlTextDocument) => void) | undefined
          try {
            switch (step.op) {
              case 'rename':
                fresh.rename(target!, step.name)
                check = (document) => expect(at(document, fresh.span(target!).start)?.name).toBe(step.name)
                break
              case 'references':
                fresh.setReferences(target!, step.role, step.names)
                break
              case 'multiplicity':
                fresh.setMultiplicity(target!, step.multiplicity)
                check = (document) => expect(at(document, fresh.span(target!).start)?.multiplicity?.text).toBe(step.multiplicity)
                break
              case 'abstract':
                fresh.setAbstract(target!, step.isAbstract)
                check = (document) => expect(at(document, fresh.span(target!).start)?.modifiers.isAbstract).toBe(step.isAbstract)
                break
              case 'direction':
                fresh.setDirection(target!, step.direction)
                check = (document) => expect(at(document, fresh.span(target!).start)?.modifiers.direction).toBe(step.direction)
                break
              case 'doc':
                fresh.setDoc(target!, step.doc)
                if (step.doc !== undefined) check = (document) => expect(at(document, fresh.span(target!).start)?.documentation[0]).toBe(step.doc!.trim())
                break
              case 'value':
                fresh.setValue(target!, step.value)
                check = (document) => expect(at(document, fresh.span(target!).start)?.value?.text).toBe(step.value)
                break
              case 'add': {
                const owner = step.top ? undefined : target
                allowed = scope(owner)
                const added = fresh.addMember(owner, step.member)
                live.push(added)
                check = (document) => expect(at(document, fresh.span(added).start)).toBeDefined()
                break
              }
              case 'remove':
                allowed = scope(fresh.owner(target!))
                fresh.removeMember(target!)
                break
              case 'move': {
                const to = step.top ? undefined : live[step.to % live.length]
                const from = scope(fresh.owner(target!))
                const into = scope(to)
                allowed = { start: Math.min(from.start, into.start), end: Math.max(from.end, into.end) }
                fresh.moveMember(target!, to)
                check = (document) => expect(at(document, fresh.span(target!).start)).toBeDefined()
                break
              }
              case 'layout':
                writeSysmlLayout(fresh, step.views)
                check = (document) => expect(readSysmlLayout(document)).toEqual(step.views)
                break
            }
          } catch (error) {
            if (!(error instanceof SysmlEditError)) throw error
            expect(fresh.print()).toBe(before)
            continue
          }
          const after = fresh.print()
          const document = parseSysml(after)
          const region = changed(before, after)
          if (region !== undefined && step.op !== 'layout') expect(within(region, allowed), `${step.op} changed ${JSON.stringify(before.slice(region.start, region.end))} outside ${JSON.stringify(before.slice(allowed.start, allowed.end))}`).toBe(true)
          check?.(document)
          before = after
        }
      }),
      { numRuns: 150 },
    )
  })

  it('set the same twice as once', () => {
    fc.assert(
      fc.property(sourceText, fc.array(edit, { minLength: 1, maxLength: 4 }), (text, edits) => {
        const document = parseSysml(text)
        const targets = document.all().filter((element) => element.metaclass !== 'Documentation')
        const once = new SysmlTextEditor(document)
        const twice = new SysmlTextEditor(document)
        for (const step of edits) {
          if (step.op === 'add' || step.op === 'remove' || step.op === 'move' || targets.length === 0) continue
          const apply = (editor: SysmlTextEditor) => {
            const target = step.op === 'layout' ? undefined : targets[step.pick % targets.length]!
            try {
              editor.span(target ?? targets[0]!)
            } catch {
              return
            }
            try {
              switch (step.op) {
                case 'rename': return editor.rename(target!, step.name)
                case 'references': return editor.setReferences(target!, step.role, step.names)
                case 'multiplicity': return editor.setMultiplicity(target!, step.multiplicity)
                case 'abstract': return editor.setAbstract(target!, step.isAbstract)
                case 'direction': return editor.setDirection(target!, step.direction)
                case 'doc': return editor.setDoc(target!, step.doc)
                case 'value': return editor.setValue(target!, step.value)
                case 'layout': return writeSysmlLayout(editor, step.views)
              }
            } catch (error) {
              if (!(error instanceof SysmlEditError)) throw error
            }
          }
          apply(once)
          apply(twice)
          apply(twice)
        }
        expect(twice.print()).toBe(once.print())
      }),
      { numRuns: 100 },
    )
  })
})
