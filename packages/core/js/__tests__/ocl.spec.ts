// OCL in the core (src/ocl, #119 slice 3d) against the reference's own code, `@drillgram/model/ocl`:
// the parser (Chevrotain's, with its words and places), the evaluator and the checks of a
// workspace's constraints. The reference runs here as it is: it needs nothing of a browser (in the
// web app its hints run in a worker, but the agent's tools call it in the page).
//
// The check: every text and every workspace the model's own tests give it, every workspace of the
// corpus with a constraint, and texts made at random from the grammar, whole and broken, parsed,
// evaluated on each world and put in the place of the constraints of a workspace. Every answer is
// compared as JSON text, key for key. The core is asked first: where it stops (src/ocl/limits.rs),
// it says so and the reference is not asked, whose answer may never come (a closure that finds
// something new for ever). The floors keep every kind of answer in the comparison.
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { checkConstraints, elementWorld, evaluateOcl, instanceWorld, oclTruth, parseOcl, parseOclExpression, printOcl } from '@drillgram/model/ocl'
import type { ConstraintCheck, OclObject, OclWorld } from '@drillgram/model/ocl'
import { emptyWorkspace } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { loadCore } from '../index'
import type { Core, OclAnswer, OclAsk } from '../index'
import { corpusCases } from './corpus'
import { among, drawnFor, numberOf, picker, seeded } from './byName'
import { broken, maker, recordedOcl, vocabulary, written } from './oclTexts'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const json = (value: unknown) => JSON.stringify(value)
const unported = (answer: unknown): string | undefined => (typeof answer === 'object' && answer !== null && 'unported' in answer ? String(answer.unported) : undefined)

/** The workspace the reference checks before each other one, so that what it kept of the last model answers for none (`last`, oclCheck.ts). */
let forgets = 0
function referenceChecks(ws: Workspace): ConstraintCheck[] {
  const other = emptyWorkspace()
  other.model.objects.push({ id: `forget-${++forgets}`, kind: 'box', name: 'forget', uml: { metaclass: 'Constraint' } } as Workspace['model']['objects'][number])
  checkConstraints(other)
  return checkConstraints(structuredClone(ws))
}

type World = 'instances' | 'elements'
function referenceWorld(ws: Workspace, world: World): { objects: ReadonlyMap<string, OclObject>; world: OclWorld } {
  if (world === 'instances') return instanceWorld(ws.model)
  const { elements, world: of } = elementWorld(ws.model)
  return { objects: elements, world: of }
}
function referenceEvaluates(of: ReturnType<typeof referenceWorld>, ask: OclAsk): Exclude<OclAnswer, { unported: string }> {
  const parsed = parseOclExpression(ask.expression)
  if (!parsed.ok) return { error: parsed.error }
  const value = evaluateOcl(parsed.value, { self: ask.self === undefined ? null : of.objects.get(ask.self)!, world: of.world })
  return { value: printOcl(value), ...oclTruth(value) }
}

/** What was compared, by kind of answer. */
interface Counts {
  valid: number
  invalid: number
  true: number
  false: number
  /** No Boolean: a value of another type, or one that cannot be worked out. */
  undecided: number
  /** Of the undecided, those that are `invalid`. */
  undefined: number
  unported: Record<string, number>
}
const counts = (): Counts => ({ valid: 0, invalid: 0, true: 0, false: 0, undecided: 0, undefined: 0, unported: {} })
const stopped = (count: Counts, why: string) => (count.unported[why] = (count.unported[why] ?? 0) + 1)
const answeredShare = (count: Counts) => {
  const stops = Object.values(count.unported).reduce((sum, one) => sum + one, 0)
  return (count.valid + count.invalid) / (count.valid + count.invalid + stops)
}

function sameDocument(text: string, count: Counts) {
  const said = core.ocl.parse(text)
  const why = unported(said)
  if (why !== undefined) return stopped(count, why)
  const expected = parseOcl(text)
  if (json(said) !== json(expected)) expect({ text, said }).toEqual({ text, said: JSON.parse(json(expected)) })
  expect(json(said), text).toBe(json(expected))
  count[expected.ok ? 'valid' : 'invalid']++
}
function sameExpression(text: string, count: Counts) {
  const said = core.ocl.parseExpression(text)
  const why = unported(said)
  if (why !== undefined) return stopped(count, why)
  const expected = parseOclExpression(text)
  if (json(said) !== json(expected)) expect({ text, said }).toEqual({ text, said: JSON.parse(json(expected)) })
  expect(json(said), text).toBe(json(expected))
  count[expected.ok ? 'valid' : 'invalid']++
}
function sameValues(ws: Workspace, world: World, asks: readonly OclAsk[], count: Counts) {
  const said = core.ocl.evaluate(ws, world, asks)
  expect(said).toHaveLength(asks.length)
  const of = referenceWorld(ws, world)
  asks.forEach((ask, at) => {
    const mine = said[at]!
    const why = unported(mine)
    if (why !== undefined) return stopped(count, why)
    const expected = referenceEvaluates(of, ask)
    expect(`${json(ask)} ${json(mine)}`).toBe(`${json(ask)} ${json(expected)}`)
    if ('error' in expected) count.invalid++
    else {
      count.valid++
      if (expected.truth === true) count.true++
      else if (expected.truth === false) count.false++
      else count.undecided++
      if (expected.value === 'invalid') count.undefined++
    }
  })
}
interface CheckCounts {
  workspaces: number
  constraints: number
  problems: number
  holds: number
  breaks: number
  undecided: number
  atCalls: number
  unchecked: number
  conflicts: number
  unported: Record<string, number>
}
const checkCounts = (): CheckCounts => ({ workspaces: 0, constraints: 0, problems: 0, holds: 0, breaks: 0, undecided: 0, atCalls: 0, unchecked: 0, conflicts: 0, unported: {} })
function sameChecks(ws: Workspace, count: CheckCounts, from: string) {
  const said = core.ocl.check(ws)
  const why = unported(said)
  if (why !== undefined) {
    count.unported[why] = (count.unported[why] ?? 0) + 1
    return
  }
  const expected = referenceChecks(ws)
  if (json(said) !== json(expected)) expect({ from, said }).toEqual({ from, said: JSON.parse(json(expected)) })
  expect(json(said), from).toBe(json(expected))
  count.workspaces++
  for (const one of expected) {
    count.constraints++
    if (one.problem) count.problems++
    count.unchecked += one.unchecked?.length ?? 0
    count.conflicts += one.conflicts?.length ?? 0
    for (const result of one.results) {
      count[result.outcome]++
      if (result.call) count.atCalls++
    }
  }
}

/** The floors: a little below what was measured where each case of the corpus is asked, to which a new one only adds, about half where it is picked from (docs/agents/core.md): never lowered. */
function atLeast<T extends object>(count: T, floors: Partial<Record<keyof T, number>>) {
  for (const [kind, floor] of Object.entries(floors)) expect(count[kind as keyof T], kind).toBeGreaterThanOrEqual(floor as number)
}
/** Why the core stops where the reference's answer is its engine's TypeError. */
const NO_ITEM = "OCL that reads an iterator's variable no item is given to, which the reference answers in its engine's words"

const report = (what: string, count: object) => process.env.OCL_COUNTS && console.log(what, json(count))
const recorded = recordedOcl()
const constraintsIn = (ws: Workspace) => ws.model.objects.filter((o) => o.uml?.metaclass === 'Constraint')

/** Every workspace of the corpus with a constraint, once each by its model and interactions. */
function corpusWorkspaces(): Workspace[] {
  const seen = new Map<string, Workspace>()
  for (const { line } of corpusCases()) {
    if (!line.includes('"Constraint"')) continue
    const { workspace } = JSON.parse(line) as { workspace: Workspace }
    if (constraintsIn(workspace).length > 0) seen.set(json(workspace), workspace)
  }
  return [...seen.values()]
}
/** The recorded workspaces with something to speak of: objects of an object diagram, calls, boxes. */
const starts = recorded.flatMap((one) => one.workspaces)

describe('OCL in the core and in the reference (#119)', () => {
  it('has the recording of the model tests, which `pnpm corpus:record` makes', () => {
    expect(recorded.flatMap((one) => one.documents).length).toBeGreaterThanOrEqual(900)
    expect(recorded.flatMap((one) => one.expressions).length).toBeGreaterThanOrEqual(360)
    expect(starts.length).toBeGreaterThanOrEqual(240)
  })

  it('reads every text the model tests read, as a constraint and as an expression, valid or not', () => {
    const count = counts()
    for (const text of new Set(recorded.flatMap((one) => [...one.documents, ...one.expressions]))) {
      sameDocument(text, count)
      sameExpression(text, count)
    }
    report('recorded texts', count)
    expect(count.unported).toEqual({})
    atLeast(count, { valid: 930, invalid: 1550 })
  })

  it('gives every expression of the model tests the same value on their workspaces, in both worlds', () => {
    const count = counts()
    // The expressions of the tests, and those of the clauses of their constraints.
    const texts = new Set(recorded.flatMap((one) => one.expressions))
    for (const text of recorded.flatMap((one) => one.documents)) {
      const parsed = parseOcl(text)
      if (parsed.ok) for (const context of parsed.value.contexts) for (const clause of context.clauses) texts.add(clause.source)
    }
    for (const ws of starts.filter((start) => among(json(start), 1 / 12))) {
      for (const world of ['instances', 'elements'] as const) {
        const ids = [...referenceWorld(ws, world).objects.keys()]
        const asks = [...texts].map((expression) => {
          const random = seeded(numberOf(`${world} ${expression}`))
          return ids.length === 0 || random() < 0.1 ? { expression } : { expression, self: ids[Math.floor(random() * ids.length)]! }
        })
        sameValues(ws, world, asks, count)
      }
    }
    report('recorded expressions evaluated', count)
    expect(count.unported).toEqual({})
    atLeast(count, { valid: 18_800, true: 3350, false: 2010, undecided: 13_400, undefined: 3440 })
  })

  it('checks every workspace the model tests check, and every one of the corpus with a constraint', () => {
    const count = checkCounts()
    for (const one of recorded) one.workspaces.forEach((ws, at) => sameChecks(ws, count, `${one.file} ${at}`))
    corpusWorkspaces().forEach((ws, at) => sameChecks(ws, count, `corpus ${at}`))
    report('recorded checks', count)
    expect(count.unported).toEqual({})
    atLeast(count, { workspaces: 280, constraints: 390, problems: 55, holds: 1100, breaks: 110, undecided: 235, atCalls: 1300, unchecked: 5, conflicts: 6 })
  })

  const SEEDS = 80
  it('reads and evaluates expressions made from the grammar, whole and broken', () => {
    const count = counts()
    const parses = counts()
    const start = picker(starts)
    for (let seed = 1; seed <= SEEDS; seed++) {
      const random = drawnFor(`expressions ${seed}`)
      const ws = start(random)
      for (const world of ['instances', 'elements'] as const) {
        const ids = [...referenceWorld(ws, world).objects.keys()]
        const make = maker(random, vocabulary(ws), world === 'elements')
        const asks: OclAsk[] = Array.from({ length: 250 }, () => {
          const words = make.words(1 + Math.floor(random() * 4), random() < 0.6 ? 'bool' : 'any')
          const expression = random() < 0.25 ? broken(random, words) : written(random, words)
          return ids.length === 0 || random() < 0.05 ? { expression } : { expression, self: ids[Math.floor(random() * ids.length)]! }
        })
        for (const ask of asks) sameExpression(ask.expression, parses)
        sameValues(ws, world, asks, count)
      }
    }
    report('random expressions parsed', parses)
    report('random expressions evaluated', count)
    expect(Object.keys(count.unported), 'the one reason a text of these stops for').toEqual([NO_ITEM])
    expect(answeredShare(count)).toBeGreaterThanOrEqual(0.998)
    atLeast(parses, { valid: 16_300, invalid: 5400 })
    atLeast(count, { valid: 16_250, invalid: 5400, true: 2330, false: 2800, undecided: 10_850, undefined: 7850 })
  })

  it('checks workspaces whose constraints say something made from the grammar, or the text of another broken', () => {
    const count = checkCounts()
    const parses = counts()
    const recordedText = picker([...new Set(recorded.filter((one) => one.workspaces.length > 0).flatMap((one) => one.documents))])
    for (let seed = 1; seed <= 8; seed++) {
      starts.forEach((start, at) => {
        const random = drawnFor(`constraints ${seed} ${json(start)}`)
        const ws = structuredClone(start)
        const make = maker(random, vocabulary(ws), random() < 0.4)
        for (const constraint of constraintsIn(ws)) {
          const kind = random()
          // One in a hundred reads a variable that has no item, for which a check stops: made from the grammar that is rare.
          const specification =
            kind < 0.55
              ? written(random, make.document(1 + Math.floor(random() * 3)))
              : kind < 0.56
                ? 'inv: Set{1}->select(a, b | b.size() > 0)->notEmpty()'
                : kind < 0.65
                  ? broken(random, make.document(2))
                  : kind < 0.75
                    ? broken(random, recordedText(random).split(/(\s+|\b)/).filter((word) => word.trim() !== ''))
                    : kind < 0.9
                      ? recordedText(random)
                      : constraint.uml!.specification
          if (specification !== undefined) sameDocument(specification, parses)
          constraint.uml = { ...constraint.uml!, ...(specification !== undefined && { specification }) }
        }
        sameChecks(ws, count, `seed ${seed}, workspace ${at}`)
      })
    }
    report('random documents parsed', parses)
    report('random checks', count)
    expect(Object.keys(count.unported), 'the one reason a check of these stops for').toEqual([NO_ITEM])
    atLeast(parses, { valid: 2100, invalid: 655 })
    atLeast(count, { workspaces: 2100, constraints: 2800, problems: 740, holds: 960, breaks: 540, undecided: 1980, atCalls: 2100, unchecked: 480, conflicts: 82 })
  })
})

describe('OCL at its edges', () => {
  const shop = () => {
    const ws = emptyWorkspace()
    const add = (one: object) => ws.model.objects.push(one as Workspace['model']['objects'][number])
    add({ id: 'c', kind: 'box', name: 'Person', uml: { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }, { name: 'name', type: 'String' }] } })
    add({ id: 'ann', kind: 'box', name: 'Ann', uml: { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: '30' }, { feature: 'name', value: '"Ann"' }] } })
    add({ id: 'bob', kind: 'box', name: 'Bob', uml: { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: '-1' }] } })
    return ws
  }
  /** Each evaluated for Ann, alike in both and worked out by both. */
  const alike = (...expressions: string[]) => {
    const count = counts()
    sameValues(shop(), 'instances', expressions.map((expression) => ({ expression, self: 'ann' })), count)
    expect(count.unported).toEqual({})
  }
  const values = (...expressions: string[]) => core.ocl.evaluate(shop(), 'instances', expressions.map((expression) => ({ expression, self: 'ann' }))).map((one) => ('value' in one ? one.value : json(one)))

  it('prints and computes numbers as JavaScript does', () => {
    alike('1/3', '0.1+0.2', '1e21', '1.5e-7', '123456789012345678901234567890', '1e400', '-1e400', '1e400-1e400', '0-0', '-0', '1/(0-0)', '7 div -2', '-7 div 2', '7 mod -2', '-7 mod 2', '7.5 mod 2', '1e400 mod 2', '5 mod 1e400', '(0-2.5).round()', '2.5.round()', '(0-2.5).floor()', '1e400.abs()', '(1e400-1e400).max(1)', '1.max(1e400)', '(0/5).toString()', '1e400 div 3', '9007199254740993', '0.1e1.oclIsTypeOf(Integer)', '1e400.oclIsKindOf(UnlimitedNatural)', '(-1).oclIsKindOf(UnlimitedNatural)', '1e400 > 5', '(1e400-1e400) = (1e400-1e400)', '1.0 = 1', '1.div(0)', '1 / 0', "'a'.max(1)", '1.max()', '1.max(null)', "1.max('a')", '4.sqrt()')
    expect(values('0.1+0.2', '1e400', '7 mod -2')).toEqual(['0.30000000000000004', '*', '1'])
  })

  it('counts and cuts strings as the reference does, by code points in some places and by UTF-16 in others', () => {
    alike("'a😀b'.size()", "'a😀b'.indexOf('b')", "'a😀b'.at(2)", "'a😀b'.at(4)", "'a😀b'.substring(2, 3)", "'a😀b'.substring(3, 2)", "'a😀b'.substring(4, 3)", "'a😀b'.substring(5, 4)", "'a😀b'.substring(0, 1)", "'a😀b'.characters()", "'abc'.at(1.5)", "'abc'.at('x')", "'abc'.at(null)", "'abc'.at()", "'abc'.at(Set{1, 2})", "'abc'.at(self)", "'abc'.at(Person)", "'abc'.at(Tuple{a = 1})", "'abc'.substring(1)", "'ß'.toUpper()", "'ΑΣ ΟΔΟΣ'.toLower()", "'İ'.toLower()", "'ŉﬀ'.toUpper()", "'STRASSE'.equalsIgnoreCase('straße')", "'😀' < '�'", "'a' < 'B'", "'' < 'a'", "'a' + 'b'", "'a' + 1", "'a'.concat(1)", "'a'.concat()", "'abc'.indexOf('')", "'a'.indexOf()", "'it''s' + '\\n\\t\\q\\''", "'a' = 'a'")
    alike("' 12 '.toInteger()", "'+7'.toInteger()", "'1.5'.toInteger()", "'99999999999999999999'.toInteger()", "'-0'.toInteger()", "'0x1F'.toReal()", "'0b11'.toReal()", "'0o17'.toReal()", "'0x'.toReal()", "'0x20000000000001'.toReal()", "'0x20000000000003'.toReal()", "'0x200000000000010'.toReal()", "'0x200000000000011'.toReal() = 144115188075855904", "'0x200000000000030'.toReal()", "'-0x1'.toReal()", "' 1e3 '.toReal()", "'.5'.toReal()", "'5.'.toReal()", "'.'.toReal()", "'1e'.toReal()", "'1_0'.toReal()", "'Infinity'.toReal()", "''.toReal()", "' 1﻿'.toReal()", "'inf'.toReal()", "'nan'.toReal()", "'1e400'.toReal()", "'+.5e-2'.toReal()", "'true'.toBoolean()", "'True'.toBoolean()")
    alike("'a\\bc'.size()", "'a\\bc' = 'abc'", "'\\b\\t\\n\\f\\r'", "'\\b\\t\\n\\f\\r'.characters()", "'\\q\\\\'", "'\\'' = ''''")
    expect(values("'a😀b'.size()", "'a😀b'.indexOf('b')")).toEqual(['3', '4'])
  })

  it('keeps items, sets and tuples in the order and with the identity the reference gives them', () => {
    alike('Set{3,1,3,2}', 'Bag{1,1} = Bag{1,1}', 'Bag{1,2,2} = Bag{2,1,1}', 'Set{1,2} = Set{2,1}', 'Sequence{1,2} = Sequence{2,1}', 'Set{1} = Bag{1}', 'Set{} ', 'Set{Set{1,2},Set{2,1}}', 'Set{0, -0}', 'Set{-0, 0}->size()', 'OrderedSet{1, 0 * -1, 0}', 'Set{0, -0}->sum()', "Set{1, 1.0, '1'}", 'OrderedSet{2,1,2}->prepend(1)', 'OrderedSet{2,1}->append(2)', 'Set{1,2}->union(Set{2,3})', 'Bag{1}->union(Set{1})', 'Set{1}->union(Bag{1,1})', 'Bag{1,1,2}->intersection(Set{1})', 'Bag{1,1,3}->symmetricDifference(Bag{2,2})', 'Sequence{1,2,1}->excluding(1)', 'Sequence{1,2}->reverse()', 'Set{1,2}->reverse()', 'Sequence{Set{1},2,Set{3,4}}->flatten()', 'Set{Set{1},Set{1,2}}->flatten()', 'Sequence{5,6}->indexOf(6)', 'Sequence{5,6}->indexOf(7)', 'Sequence{5}->at(0)', 'Sequence{5}->at(1.5)', 'Set{}->first()', 'Set{}->max()', "Sequence{'b','a'}->max()", 'Set{1,2} - Set{2}', 'Set{}->sum()', "Set{'a'}->sum()", 'Set{1,2}->including()', 'Set{1}->includesAll(1)', 'Set{1..0}', 'Set{1..1.5}', 'Set{1,invalid}', 'Set{1..200000}', 'null->size()', '1->size()', 'Person->size()', 'Set{1}.size()', 'Set{1}->frob()', 'Set{1}->frob(x|x)', 'Set{1}->forAll()', 'Set{1}->forAll(1,2)')
    alike('Tuple{a=1,b=2,a=3}', 'Tuple{a=1,b=2} = Tuple{b=2,a=1}', 'Tuple{a=1} = Tuple{a=1,b=2}', 'Tuple{a=invalid}', 'Tuple{a=invalid}.a', 'Tuple{a=1}.b', 'Tuple{__proto__=1}', 'Tuple{__proto__=1,a=2}.__proto__', 'Tuple{constructor=1}.constructor', 'Tuple{a=1}.constructor', 'Tuple{a=invalid} = Tuple{a=invalid}', 'let t = Tuple{a=invalid} in t = t', 'Set{Tuple{a=invalid},Tuple{a=invalid}}', 'let __proto__ = 5 in __proto__', 'Set{4}->collect(__proto__ | __proto__)', 'let toString = 1 in toString', 'constructor', 'self.constructor', 'Sequence{Tuple{a=2},Tuple{a=1}}->sortedBy(a)', 'Sequence{Tuple{a=2}}->collect(a)')
  })

  it('iterates, sorts and closes as the reference does', () => {
    alike('Set{1,2,3}->forAll(a,b|a+b<6)', 'Set{1,2}->exists(a,b|a>b)', 'Set{}->forAll(false)', 'Set{}->exists(true)', 'Set{1}->forAll(1)', 'Set{1}->forAll(null)', 'Set{1,2}->forAll(x|if x=1 then invalid else false endif)', 'Set{1,2}->exists(x|if x=1 then invalid else true endif)', 'Set{1,2}->forAll(x|x.frob())', 'Set{1,2}->select(x|null)', 'Set{1}->collect(null)', 'Set{1}->collect(x|Set{x,x})', 'Set{1}->collectNested(x|Set{x})', 'Sequence{1,2}->collect(x|x=1)', 'Set{1,2}->any(x|x=3)', 'Set{1,2}->one(x|x>0)', 'Set{1,2}->isUnique(x|0)', 'Set{3,1,2}->sortedBy(x|-x)', "Bag{'b','B','a'}->sortedBy(x|x)", 'Sequence{3,1,2}->sortedBy(x|0)', 'Sequence{1,2}->sortedBy(x|null)', 'Set{1}->closure(x|if x<5 then x+1 else x endif)', 'Sequence{1}->closure(x|Sequence{3,x,2})', 'Set{1}->closure(x|null)', 'Set{1,2}->iterate(x;acc:Integer=0|acc+x)', 'Set{1,2}->iterate(x|x)', 'Set{1}->iterate(x;x=5|x)', 'Set{1,2}->iterate(x;a=invalid|a)', 'Set{1,2}->iterate(x;a=invalid|1)', 'self->closure(s|s.age)', 'self->select(age>0)', "Sequence{3,'2',1}->sortedBy(x|x)", "Sequence{2,'10',9}->sortedBy(x|x)")
  })

  it('answers where the evaluation meets an engine word or a variable without a value', () => {
    alike('Set{1,2}->select(a,b|b=null)', 'Set{1,2}->select(a,b|a>1)', 'Set{1}->collect(a,b|a)', 'Set{1,2}->one(a,b|a=1)')
    for (const expression of ['Set{1}->select(a,b|b.size()>0)', 'Set{1}->collect(a,b|b)', 'Set{1}->select(a,b|b)']) {
      const said = core.ocl.evaluate(shop(), 'instances', [{ expression, self: 'ann' }])[0]!
      const why = unported(said)
      if (why === undefined) alike(expression)
      else expect(why).toMatch(/OCL/)
    }
  })

  it('says where a text does not parse as the reference does: tokens, lines, columns, what it wanted', () => {
    const count = counts()
    const texts = ['', ' ', '\n', 'inv', 'inv:', 'inv: ', 'inv: 1\n', 'inv x y: 1', 'pre', 'context', 'context A', 'context A inv', 'context A::', 'context A::b(', 'context A::b()', 'context A::b() :', 'context A::b(x : ) pre: 1', 'context A::b(x, ) pre: 1', 'context A::b(x y) pre: 1', 'package', 'package p', 'package p inv: 1', 'package p context A inv: 1 endpackage', 'package p context A inv: 1 endpackage x', 'context A inv: 1 endpackage', 'endpackage', 'def: ', 'def: a', 'def: a =', 'def a b: c = 1', 'def x: a(n : Integer) : Integer = n', 'def: a : Set( = 1', 'def: a : Set() = 1', 'def: a : Set = 1', 'def: a : Tuple = 1', 'def: a : Tuple() = 1', 'def: a : Tuple(x : Integer = 1', 'def: a : 1 = 1', 'context p : Person inv: 1', 'context p : Set(A) inv: 1', 'context p : A :: B inv: 1', 'context A::b::c : D derive: 1', "inv: _'and'", 'inv: 1 2', 'inv: (1', 'inv: (1 2', 'inv: ()', 'inv: Set{1', 'inv: Set{1,}', 'inv: Set{1 2}', 'inv: Set{1..}', 'inv: Set', 'inv: Set 1', 'inv: Tuple{}', 'inv: Tuple{a}', 'inv: Tuple{a : = 1}', 'inv: Tuple{a = 1,}', 'inv: Tuple{1 = 1}', 'inv: if 1', 'inv: if 1 then', 'inv: if 1 then 2', 'inv: if 1 then 2 else 3', 'inv: if 1 then 2 endif', 'inv: let', 'inv: let a', 'inv: let a = 1', 'inv: let a = 1,', 'inv: let a = 1 in', 'inv: let 1 = 1 in 2', 'inv: a.', 'inv: a.1', 'inv: a.b(', 'inv: a.b(1', 'inv: a.b(1,', 'inv: a.b@', 'inv: a.b@post', 'inv: a@pre@pre', 'inv: a->', 'inv: a->b', 'inv: a->b(', 'inv: a->forAll(x', 'inv: a->forAll(x|', 'inv: a->forAll(x|1', 'inv: a->forAll(x:|1)', 'inv: a->forAll(x:Set(Integer)|1)', 'inv: a->forAll(x:Set(Integer|1)', 'inv: a->forAll(x:Tuple(a:Integer),y|1)', 'inv: a->forAll(x,|1)', 'inv: a->forAll(x y|1)', 'inv: a->frob(x|1)', 'inv: a->select(x, y)', 'inv: a->iterate(x; acc = 0 | acc)', 'inv: a->iterate(x; acc | acc)', 'inv: a->iterate(; acc = 0 | acc)', 'inv: a->select(x; y = 1 | y)', 'inv: a->collect(x | y; z = 1)', 'inv: 1 +', 'inv: 1 + * 2', 'inv: not', 'inv: - - 1', 'inv: --1', 'inv: 1 --1', 'inv: 1 /* x', 'inv: 1 /* x */', 'inv: 1 /*/ 2', "inv: 'a", "inv: 'a''", "inv: 'a''b", "inv: 'a\\'", "inv: 'a\\'b'", "inv: 'a\nb'", "inv: 'a\\\nb'", "inv: '\\ '", "inv: ' '", 'inv: 1.', 'inv: 1..2', 'inv: 1.e5', 'inv: 1e', 'inv: 1e+', 'inv: 1.5e', 'inv: .5', 'inv: 1a', 'inv: 1.5.2', 'inv: a :: b', 'inv: a::b(1)', 'inv: a::b@pre', 'inv: a::1', 'inv: f(1)@pre', 'inv: invalid', 'inv: invalidx', 'inv: inv', 'inv: ifx', 'inv: OrderedSetx', 'inv: Tuplex', 'inv: self', 'inv: 1 #', 'inv: # 1 $', 'inv: 1 ## 2', 'inv: é', 'inv: aé', 'inv: 😀', 'inv: 1\r\n  + #', 'inv: 1\r + #', 'inv: 1\n\n  +\n', 'inv: 1  #', 'inv: 1 + 1', 'inv: 1\u0085', 'inv: "a"', 'inv: a != b', 'inv: a <= >= b', 'inv: a < > b', 'inv: a = = b', 'inv: a & b', 'inv: 1 -', 'inv: 1 -> 2', 'inv: a -> size ( )', "_'a'", "inv _'a': 1", 'inv: ~1', 'inv: a.b.c->d(1)->e(2).f(3)@pre', 'inv: x and', 'inv: x implies implies y', '1', 'and', 'context A inv: 1 context', 'context A inv: 1 context B', 'context A inv: 1 pre', 'context (', 'context A(', 'context A(x) pre: 1', 'context A : B : C inv: 1', '﻿inv: 1', 'inv: 1\u0000']
    for (const text of texts) {
      sameDocument(text, count)
      sameExpression(text, count)
      sameExpression(text.replace(/^inv: ?/, ''), count)
    }
    report('texts by hand', count)
    expect(count.unported).toEqual({})
  })

  it('answers a deep text as the reference does as far as its own stack goes on every engine, and says where it stops', () => {
    const nest = (open: string, inner: string, close: string, n: number) => open.repeat(n) + inner + close.repeat(n)
    const shapes: [string, (n: number) => string][] = [
      ['brackets', (n) => nest('(', '1', ')', n)],
      ['not', (n) => nest('not ', 'true', '', n)],
      ['minus', (n) => nest('- ', '1', '', n)],
      ['if', (n) => nest('if true then ', '1', ' else 2 endif', n)],
      ['if else', (n) => nest('if false then 2 else ', '1', ' endif', n)],
      ['let', (n) => nest('let a = 1 in ', 'a', '', n)],
      ['let init', (n) => nest('let a = ', '1', ' in a', n)],
      ['Set', (n) => nest('Set{', '1', '}', n)],
      ['Tuple', (n) => nest('Tuple{a = ', '1', '}', n)],
      ['arguments', (n) => nest('1.max(', '1', ')', n)],
      ['select', (n) => nest('Set{1}->select(x | ', 'true', ')->notEmpty()', n)],
      ['type', (n) => `let a : ${nest('Set(', 'Integer', ')', n)} = 1 in a`],
      ['plus', (n) => `1${'+1'.repeat(n)}`],
      ['and', (n) => `true${' and true'.repeat(n)}`],
      ['arrow', (n) => `Set{1}${'->asSet()'.repeat(n)}`],
      ['call', (n) => `1${'.abs()'.repeat(n)}`],
      ['chain of select', (n) => `Set{1}${'->select(x|x=1)'.repeat(n)}`],
    ]
    for (const [what, make] of shapes) {
      const count = counts()
      sameValues(shop(), 'instances', [1, 2, 10, 30, 60].map((n) => ({ expression: make(n) })), count)
      expect(count.unported, what).toEqual({})
      // As deep as any text can be written, nothing traps: an answer or a reason; and the core goes on after it.
      for (const n of [100, 150, 200, 1000, 5000, 100_000]) {
        for (const text of [make(n), make(n).slice(0, Math.floor(make(n).length / 2))]) {
          const said = core.ocl.evaluate(shop(), 'instances', [{ expression: text }])[0]!
          const why = unported(said)
          if (why === undefined) sameValues(shop(), 'instances', [{ expression: text }], counts())
          else expect(why, what).toMatch(/^OCL /)
        }
      }
      expect(values('1 + 1'), what).toEqual(['2'])
    }
  })

  it('stops with a reason, never without end, where the reference never answers or its engine decides', () => {
    for (const expression of ['Set{1}->closure(x|x+1)', 'Set{1..60}->forAll(a,b,c,d,e|true)', 'Sequence{1..100000}->iterate(x; s = Sequence{1} | s->union(s))', "Sequence{1..200}->iterate(x; s = 'ab' | s + s)", 'Sequence{1..4000}->iterate(x; s = Set{} | Set{s})']) {
      const why = unported(core.ocl.evaluate(shop(), 'instances', [{ expression, self: 'ann' }])[0])
      expect(why, expression).toMatch(/^OCL /)
    }
    expect(values('Set{1..100001}->size()')).toEqual(['100001'])
    alike('Set{1..5001}->size()', 'Sequence{1..100001}->max()', 'Set{1..200}->forAll(a,b|a+b>0)', 'Sequence{1..1000}->iterate(x; s = 0 | s + x)')
  })

  /** The shop's class with a constraint of these definitions and an invariant, checked in both where the core goes as far. */
  const constrained = (...specifications: string[]) => {
    const ws = shop()
    specifications.forEach((specification, at) => ws.model.objects.push({ id: `n${at}`, kind: 'box', shape: 'stickyNote', name: `N${at}`, parent: 'c', uml: { metaclass: 'Constraint', specification } } as Workspace['model']['objects'][number]))
    return ws
  }

  it('follows definitions into one another as the reference does, round and round to its own limit, and stops before its stack ends', () => {
    const chain = (n: number, body: (before: string) => string) =>
      constrained(`def: d0 : Integer = 1 ${Array.from({ length: n }, (_, i) => `def: d${i + 1} : Integer = ${body(`self.d${i}`)}`).join(' ')}`, `inv deep: self.d${n} > 0`)
    const bodies: [string, (before: string) => string][] = [
      ['plain', (before) => before],
      ['sum', (before) => `${before} + 1`],
      ['brackets', (before) => `${'(1 + '.repeat(12)}${before}${')'.repeat(12)}`],
      ['select', (before) => `${'Set{1}->select(x | '.repeat(8)}${before} > 0${')->notEmpty()'.repeat(8)}.toString().size()`],
      ['iterate', (before) => `Set{1}->iterate(x; acc : Integer = 0 | acc + ${before})`],
      ['let and if', (before) => `let a : Integer = if true then ${before} else 0 endif in a`],
    ]
    for (const [what, body] of bodies) {
      const count = checkCounts()
      for (const n of [1, 5, 20]) sameChecks(chain(n, body), count, what)
      expect(count.unported, what).toEqual({})
      expect(count.holds, what).toBeGreaterThanOrEqual(3)
      for (const n of [60, 63, 64, 65, 66, 100, 200, 400, 1000, 3000]) {
        const why = unported(core.ocl.check(chain(n, body)))
        if (why === undefined) sameChecks(chain(n, body), checkCounts(), `${what} ${n}`)
        else expect(why, `${what} ${n}`).toMatch(/^OCL /)
      }
    }
    // Round in a circle: the reference stops at a depth of its own.
    const count = checkCounts()
    sameChecks(constrained('def: f(n : Integer) : Integer = if n <= 0 then 0 else self.f(n - 1) + 1 endif', 'inv: self.f(5) = 5', 'inv: self.f(62) = 62', 'inv: self.f(63) = 63', 'inv: self.f(64) = 64', 'inv: self.f(65) = 65', 'inv: self.f(1000) = 1000'), count, 'recursion')
    sameChecks(constrained('def: f(n : Integer) : Integer = self.g(n) def: g(n : Integer) : Integer = self.f(n)', 'inv: self.f(1) = 1'), count, 'two in a circle')
    expect(count.unported).toEqual({})
    expect(count.undecided).toBeGreaterThan(0)
    const circle = constrained('def: a : Integer = self.a', 'inv: self.a = 1')
    const why = unported(core.ocl.check(circle))
    if (why === undefined) sameChecks(circle, checkCounts(), 'an attribute of itself')
    else expect(why).toMatch(/^OCL /)
  })

  it('checks a workspace as it is, after the view of an interaction that a reason names was renamed', () => {
    const named = recorded.flatMap((one) => one.workspaces).flatMap((ws) => {
      return ws.views.filter((view) => view.interaction !== undefined && view.name !== undefined).flatMap((view) => {
        const renamed = { ...ws, views: ws.views.map((one) => (one.id === view.id ? { ...one, name: 'Renamed afterwards' } : one)) }
        return json(referenceChecks(ws)) === json(referenceChecks(renamed)) ? [] : [{ ws, renamed }]
      })
    })
    expect(named.length, 'workspaces whose answer names a view').toBeGreaterThan(0)
    for (const { ws, renamed } of named) {
      // First what the reference says right after the workspace before, whose answer it keeps.
      referenceChecks(ws)
      checkConstraints(ws)
      const next = json(checkConstraints(renamed))
      const afresh = json(referenceChecks(renamed))
      expect(next, 'the reference, asked right after the workspace before').toBe(afresh)
      expect(json(core.ocl.check(renamed)), 'the core').toBe(afresh)
    }
  })

  it('says so where UML data is not as the model writes it, or answers what the reference answers', () => {
    const odd = [undefined, null, 0, 'x', true, [], {}, [null], ['x'], [{}], [{ name: 5 }], [{ name: 'a', type: 5 }], { a: 1 }]
    const fields: [string, string][] = [['c', 'attributes'], ['c', 'operations'], ['c', 'literals'], ['ann', 'slots'], ['ann', 'classifier'], ['c', 'stereotypes'], ['c', 'taggedValues'], ['n0', 'specification'], ['n0', 'connection']]
    let answered = 0
    for (const [id, field] of fields) {
      for (const value of odd) {
        const ws = constrained('inv: self.age >= 0 and self.name <> null', 'context Class inv: self.attribute->size() + self.ownedOperation->size() >= 0')
        const uml = ws.model.objects.find((o) => o.id === id)!.uml as unknown as Record<string, unknown>
        if (value === undefined) delete uml[field]
        else uml[field] = value
        const said = core.ocl.check(ws)
        const why = unported(said)
        if (why !== undefined) {
          expect(why).toMatch(/^OCL /)
          continue
        }
        answered++
        let expected: unknown
        try {
          expected = referenceChecks(ws)
        } catch (error) {
          expected = `the reference throws: ${(error as Error).message}`
        }
        expect(json(said), `${id}.${field} = ${json(value)}`).toBe(json(expected))
      }
    }
    expect(answered).toBeGreaterThan(20)
  })

  it('walks interactions into one another, and stops where they go deeper or make more calls than it takes', () => {
    const calls = (refs: number, of: number) => {
      const ws = shop()
      const add = (one: object) => ws.model.objects.push(one as Workspace['model']['objects'][number])
      add({ id: 'account', kind: 'box', name: 'Account', uml: { metaclass: 'Class', attributes: [{ name: 'balance', type: 'Integer' }], operations: [{ name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }] }] } })
      add({ id: 'acc', kind: 'box', name: 'acc', uml: { metaclass: 'InstanceSpecification', classifier: 'Account', slots: [{ feature: 'balance', value: '100' }] } })
      add({ id: 'n', kind: 'box', shape: 'stickyNote', name: 'Enough', parent: 'account', uml: { metaclass: 'Constraint', specification: 'context Account::withdraw(amount : Integer) pre: amount <= balance post: balance = balance@pre - amount' } })
      const message = (id: string) => ({ id, kind: 'sync', from: 'ann', to: 'acc', text: 'withdraw(10)' })
      const lifelines = [{ object: 'ann' }, { object: 'acc' }]
      ws.interactions = Object.fromEntries(
        Array.from({ length: refs + 1 }, (_, at) => [
          `i${at}`,
          { lifelines, fragments: at === refs ? [message('last')] : [message(`m${at}`), ...Array.from({ length: of }, (_, n) => ({ id: `r${at}-${n}`, operator: 'ref', operands: [], text: `Next ${at}`, interaction: `i${at + 1}` }))] },
        ]),
      ) as unknown as Workspace['interactions']
      return ws
    }
    const count = checkCounts()
    for (const refs of [0, 1, 2, 5, 12]) sameChecks(calls(refs, 1), count, `refs ${refs} deep`)
    for (const refs of [1, 3, 5]) sameChecks(calls(refs, 2), count, `two refs, ${refs} deep`)
    expect(count.unported).toEqual({})
    expect(count.atCalls).toBeGreaterThan(100)
    expect(count.breaks, 'the balance runs out').toBeGreaterThan(0)
    for (const [refs, of] of [[40, 1], [59, 1], [61, 1], [70, 1], [500, 1], [60, 2]] as const) {
      const why = unported(core.ocl.check(calls(refs, of)))
      if (why === undefined) sameChecks(calls(refs, of), checkCounts(), `${of} refs, ${refs} deep`)
      else expect(why, `${of} refs, ${refs} deep`).toMatch(/^OCL /)
    }
    expect(unported(core.ocl.check(calls(60, 2))), 'as many calls as two to the sixtieth').toMatch(/^OCL /)
  }, 60_000)

  it('checks many objects against many invariants, and stops before what they say is more than it keeps', () => {
    const many = (objects: number, invariants: number) => {
      const ws = constrained(Array.from({ length: invariants }, (_, i) => `inv n${i}: self.age <> ${i}`).join(' '))
      for (let i = 0; i < objects; i++) ws.model.objects.push({ id: `p${i}`, kind: 'box', name: `P${i}`, uml: { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: String(i % 90) }] } } as Workspace['model']['objects'][number])
      return ws
    }
    const count = checkCounts()
    sameChecks(many(300, 40), count, 'three hundred objects')
    expect(count.unported).toEqual({})
    expect(count.holds + count.breaks).toBe(302 * 40)
    expect(unported(core.ocl.check(many(4000, 400)))).toMatch(/^OCL /)
    expect(values('1 + 1'), 'and goes on after it').toEqual(['2'])
  }, 60_000)

  it('reads a stereotype\'s base by the metaclass it extends or the box has, and no other', () => {
    const box = (id: string, uml: object, parent?: string) => ({ id, kind: 'box', name: id, uml, ...(parent !== undefined && { parent }) })
    const ws = emptyWorkspace()
    ws.model.objects.push(
      ...([
        box('Persistence', { metaclass: 'Profile', applied: true }),
        box('Entity', { metaclass: 'Stereotype', attributes: [{ name: 'rows', type: 'Integer' }] }, 'Persistence'),
        box('Class', { metaclass: 'Metaclass' }, 'Persistence'),
        box('Order', { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { rows: '12' } } }),
        box('Store', { metaclass: 'Component', stereotypes: ['Entity'] }),
        box('Rule', { metaclass: 'Constraint', specification: "inv: base_Class.name <> '' inv: base_Component.name = 'Store' inv: self.base_Component <> null inv: base_Node.name = '' inv: self.base_Class.oclIsKindOf(Class)" }, 'Entity'),
      ] as unknown as Workspace['model']['objects']),
    )
    ws.model.connections.push({ id: 'c1', from: 'Entity', to: 'Class', uml: { metaclass: 'Extension' } } as Workspace['model']['connections'][number])
    const count = checkCounts()
    sameChecks(ws, count, 'base_')
    expect(count).toMatchObject({ workspaces: 1, unported: {} })
    const said = core.ocl.check(ws) as ConstraintCheck[]
    const of = (clause: string) => said[0]!.results.filter((one) => one.clause.startsWith(clause)).map((one) => `${one.element} ${one.outcome}`)
    expect(of('base_Component'), 'a component\'s own metaclass, though the stereotype does not extend it').toEqual(['Order undecided', 'Store holds'])
    expect(of('base_Class')).toEqual(['Order holds', 'Store holds'])
  })

  it('reads what an object it had before a call is after it (`next@pre.balance`)', () => {
    const ws = shop()
    const add = (one: object) => ws.model.objects.push(one as Workspace['model']['objects'][number])
    const connect = (one: object) => ws.model.connections.push(one as Workspace['model']['connections'][number])
    add({ id: 'account', kind: 'box', name: 'Account', uml: { metaclass: 'Class', attributes: [{ name: 'balance', type: 'Integer' }], operations: [{ name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }] }] } })
    add({ id: 'acc', kind: 'box', name: 'acc', uml: { metaclass: 'InstanceSpecification', classifier: 'Account', slots: [{ feature: 'balance', value: '100' }] } })
    const ends = { source: { role: 'before', multiplicity: '1' }, target: { role: 'next', multiplicity: '1' } }
    connect({ id: 'chain', from: 'account', to: 'account', label: 'chain', uml: { metaclass: 'Association', ...ends } })
    connect({ id: 'own', from: 'acc', to: 'acc', uml: { metaclass: 'Link', association: 'chain', ...ends } })
    add({ id: 'n', kind: 'box', shape: 'stickyNote', name: 'Next', parent: 'account', uml: { metaclass: 'Constraint', specification: 'context Account::withdraw(amount : Integer) post: balance = balance@pre - amount post bare: next@pre.balance = 90 post own: self.next@pre.balance = 90 post before: next@pre.balance@pre = 100' } })
    ws.interactions = { i: { lifelines: [{ object: 'ann' }, { object: 'acc' }], fragments: [{ id: 'm', kind: 'sync', from: 'ann', to: 'acc', text: 'withdraw(10)' }] } } as unknown as Workspace['interactions']
    const count = checkCounts()
    sameChecks(ws, count, '@pre')
    expect(count).toMatchObject({ unported: {}, atCalls: 4, holds: 4 })
  })
})
