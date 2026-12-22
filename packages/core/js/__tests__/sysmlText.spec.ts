// SysML v2's textual notation in the core (src/sysml_text/, #119) against the reference, the parser of
// packages/model (`src/sysml/text/`): the lexer and the parser with their lossless tree, the text
// printed from it, every error with its words and its place, the typed elements with what their names
// resolve to, the filters of views evaluated, and what an edit of a SysML view says of its boxes.
//
// The texts: every one the model's own tests read (recorded with the corpus, corpus/record.setup.ts:
// the specs' own, what the export writes, the samples), SysML's and KerML's; and seeded broken
// variants of them (cut, a token swapped, put in, taken out, doubled), where the errors are. Nothing
// here stands in for the reference: its functions are called as the web app's worker calls them.
import { readFile } from 'node:fs/promises'
import { ROOT_VIEW_ID, emptyWorkspace } from '@drillgram/model'
import type { SysmlViewChange, Workspace } from '@drillgram/model'
import { SysmlSyntaxError, isSysmlToken, parseSysml, sysmlViewChangeProblem, sysmlViewFiltered } from '@drillgram/model/sysml-text'
import type { SysmlChild, SysmlTextDocument, SysmlTextElement } from '@drillgram/model/sysml-text'
import { beforeAll, describe, expect, it } from 'vitest'
import { evaluateSysmlFilter, namesByName, namesIn, parseSysmlFilter } from '../../../model/src/sysml/text/filters'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { METACLASSES, broken, corpusViews, filterOf, importedViews, namesOf, parsed, pick, piecesOf, recorded, seeded } from './sysmlTexts'
import type { Read } from './sysmlTexts'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

// --- the reference's answers, as the core gives them.

const treeOf = (child: SysmlChild): unknown =>
  isSysmlToken(child) ? [child.kind, child.offset, child.text] : { kind: child.kind, offset: child.offset, end: child.end, children: child.children.map(treeOf), ...(child.element === true && { element: true }) }

const spanOf = (of: { start: number; end: number } | undefined) => (of === undefined ? null : [of.start, of.end])
const nodeSpan = (of: { offset: number; end: number } | undefined) => (of === undefined ? null : [of.offset, of.end])

/** Every element with all the reference says of it, its names' steps asked in the order of the text. */
function elementsOf(document: SysmlTextDocument): unknown[] {
  const all = document.all()
  const at = new Map(all.map((element, index) => [element, index]))
  const index = (element: SysmlTextElement | undefined) => (element === undefined ? null : at.get(element)!)
  return all.map((element) => {
    const { direction, portion, ...flags } = element.modifiers
    return {
      metaclass: element.metaclass,
      category: element.category,
      owner: index(element.owner),
      members: element.members.map(index),
      name: element.name ?? null,
      shortName: element.shortName ?? null,
      effectiveName: element.effectiveName ?? null,
      nameSpan: spanOf(element.nameSpan),
      qualifiedName: element.qualifiedName ?? null,
      span: spanOf(element.span),
      text: element.text,
      visibility: element.visibility ?? null,
      membership: element.membership ?? null,
      afterThen: element.afterThen,
      modifiers: [...Object.entries(flags).flatMap(([name, set]) => (set ? [name] : [])), ...(direction === undefined ? [] : [direction]), ...(portion === undefined ? [] : [portion])],
      references: element.references.map((reference) => ({
        role: reference.role,
        text: reference.text,
        path: reference.path,
        global: reference.global,
        conjugated: reference.conjugated,
        span: spanOf(reference.span),
        resolved: document.resolveSteps(reference).map(index),
      })),
      multiplicity: element.multiplicity === undefined ? null : { text: element.multiplicity.text, lower: element.multiplicity.lower ?? null, upper: element.multiplicity.upper, span: spanOf(element.multiplicity.span) },
      value: element.value === undefined ? null : { operator: element.value.operator, text: element.value.text, span: spanOf(element.value.span) },
      annotation: element.annotation === undefined ? null : { body: element.annotation.body, locale: element.annotation.locale ?? null, language: element.annotation.language ?? null },
      import: element.import === undefined ? null : { namespace: element.import.namespace, recursive: element.import.recursive, filters: element.import.filters.map(nodeSpan) },
      body: nodeSpan(element.body),
    }
  })
}

/** What an error of the reference says; anything but a `SysmlSyntaxError` is thrown on. */
function refusal(error: unknown) {
  if (!(error instanceof SysmlSyntaxError)) throw error
  return { refused: { message: error.message, line: error.line, column: error.column, offset: error.offset } }
}

function readByModel(read: Read) {
  let document: SysmlTextDocument
  try {
    document = parsed(read)
  } catch (error) {
    return refusal(error)
  }
  return { tree: treeOf(document.root), printed: document.print(), elements: elementsOf(document) }
}

/** Reads a text in both and compares all of it: what became of it. */
function compared(read: Read, what: string): 'read' | 'refused' | 'unported' {
  const ours = core.sysml.read(read.text, read.kerml)
  if ('unported' in ours) return 'unported'
  const theirs = readByModel(read)
  // As text, in the same order of keys on both sides; the place only when they differ.
  if (JSON.stringify(ours) !== JSON.stringify(theirs)) {
    const place = firstDifference(ours, theirs) ?? 'the order of keys'
    expect.fail(`${what}: ${place}\n${JSON.stringify(read.text.slice(0, 2000))}`)
  }
  return 'refused' in theirs ? 'refused' : 'read'
}

// --- filters.

/** The filters written in a text, each with the element it is written in. */
function ownConditions(document: SysmlTextDocument) {
  return document.all().flatMap((element) => {
    const nodes = element.metaclass === 'ElementFilter' ? element.node.children.flatMap((child) => (!isSysmlToken(child) && child.kind === 'FilterCondition' ? [child] : [])).slice(0, 1) : []
    return [...nodes, ...(element.import?.filters ?? [])].map((condition) => ({ element, condition }))
  })
}

function judgedByModel(read: Read, filters: readonly string[]) {
  const document = parsed(read)
  const said = (verdict: ReturnType<typeof evaluateSysmlFilter>) => ('kept' in verdict ? verdict.kept : verdict.undecided)
  const apart = filters.map((filter) => {
    const condition = parseSysmlFilter(filter)
    return condition === undefined ? null : document.all().map((element) => said(evaluateSysmlFilter(document, condition, element, namesByName(document))))
  })
  const own = ownConditions(document).map(({ element: owner, condition }) => document.all().map((element) => said(evaluateSysmlFilter(document, condition, element, namesIn(document, owner)))))
  return { apart, own }
}

/** The reference's answer to an edit of a SysML view, as the web app's worker gives it. */
function editedByModel(workspace: Workspace, view: string, change: SysmlViewChange) {
  const problem = sysmlViewChangeProblem(change)
  const filtered = problem === undefined ? sysmlViewFiltered(workspace, view, change) : undefined
  return { ...(problem !== undefined && { problem }), ...(filtered !== undefined && { filtered }) }
}

describe('SysML v2 text read in the core against the reference (#119)', { timeout: 600_000 }, () => {
  it('reads every text of the reference’s tests as the reference does: tree, printed text, elements, names and errors', () => {
    const count = { read: 0, refused: 0, unported: 0, kerml: 0 }
    for (const [n, read] of recorded().entries()) {
      count[compared(read, `text ${n}`)]++
      if (read.kerml) count.kerml++
    }
    console.log('texts:', count)
    expect(count.unported).toBe(0)
    // Floors a little below what was measured on 2026-12-22 (3497, 446 and 12): never lowered, here and below.
    expect(count.read).toBeGreaterThan(3450)
    expect(count.refused).toBeGreaterThan(435)
    expect(count.kerml).toBeGreaterThan(11)
  })

  it('reads seeded broken variants of them, or refuses them in the same words at the same place', () => {
    const random = seeded(119)
    const count = { read: 0, refused: 0, unported: 0 }
    const ways: Record<string, number> = {}
    const words = new Set<string>()
    const all = recorded()
    const pieces = { sysml: piecesOf(all.filter((read) => !read.kerml)), kerml: piecesOf(all.filter((read) => read.kerml)) }
    for (const [n, read] of all.entries()) {
      if (read.text.length > 20_000) continue
      // Few texts of KerML are recorded, so each is broken more often.
      for (let i = 0; i < (read.kerml ? 400 : 8); i++) {
        const variant = broken(random, read, read.kerml ? pieces.kerml : pieces.sysml)
        const became = compared(variant, `text ${n}, ${variant.how}`)
        count[became]++
        ways[variant.how] = (ways[variant.how] ?? 0) + 1
        if (became !== 'refused') continue
        const answer = core.sysml.read(variant.text, variant.kerml)
        if ('refused' in answer) words.add(answer.refused.message.replace(/found .*$/s, 'found …'))
      }
    }
    console.log('broken texts:', count, ways, 'kinds of errors:', words.size)
    // Measured: 16427 read, 19813 refused in 445 kinds of words.
    expect(count.read).toBeGreaterThan(16_000)
    expect(count.refused).toBeGreaterThan(19_300)
    expect(words.size).toBeGreaterThan(430)
  })

  it('evaluates filters, those written in the texts and seeded ones, on every element as the reference does', () => {
    const random = seeded(8)
    const count = { texts: 0, filters: 0, unread: 0, own: 0, kept: 0, left: 0, undecided: 0, unported: 0 }
    const reasons = new Set<string>()
    for (const [n, read] of recorded().entries()) {
      if (read.text.length > 20_000) continue
      let document: SysmlTextDocument
      try {
        document = parsed(read)
      } catch {
        continue
      }
      const { names, features } = namesOf(document)
      const own = ownConditions(document).length
      // More of them where there is metadata to judge by.
      const filters = Array.from({ length: names.length > 40 || own > 0 ? 12 : 2 }, () => filterOf(random, names, features))
      const ours = core.sysml.judge(read.text, filters, read.kerml)
      if ('unported' in ours) {
        count.unported++
        continue
      }
      const theirs = judgedByModel(read, filters)
      const difference = firstDifference(ours, theirs)
      if (difference) expect.fail(`filters ${JSON.stringify(filters)} on text ${n}: ${difference}\n${read.text.slice(0, 3000)}`)
      count.texts++
      count.filters += filters.length
      count.own += theirs.own.length
      for (const verdicts of [...theirs.apart, ...theirs.own]) {
        if (verdicts === null) count.unread++
        else for (const verdict of verdicts) {
          if (verdict === true) count.kept++
          else if (verdict === false) count.left++
          else {
            count.undecided++
            reasons.add(verdict.replace(/'.*'/s, '…'))
          }
        }
      }
    }
    console.log('filters:', count, [...reasons].slice(0, 20))
    expect(count.unported).toBe(0)
    // Measured: 9272 filters, 161 more of the texts' own; 18415 elements kept, 74136 left out, 175025 undecided.
    expect(count.filters).toBeGreaterThan(9100)
    expect(count.own).toBeGreaterThan(155)
    expect(count.kept).toBeGreaterThan(18_000)
    expect(count.left).toBeGreaterThan(72_500)
    expect(count.undecided).toBeGreaterThan(171_000)
  })

  it('says of an edit of a SysML view, on the workspaces of the corpus and those the recorded texts make, what the web app’s worker says', () => {
    const random = seeded(103)
    const count = { views: 0, edits: 0, problems: 0, filtered: 0, same: 0, off: 0, back: 0, undecided: 0, unported: 0 }
    for (const workspace of [...corpusViews(), ...importedViews(random)]) {
      const views = workspace.views.filter((view) => view.sysml !== undefined).slice(0, 6)
      const texts = (workspace.sysmlSources ?? []).flatMap((source) => {
        try {
          return [namesOf(parseSysml(source.text))]
        } catch {
          return []
        }
      })
      const names = [...texts.flatMap((text) => text.names), ...METACLASSES]
      const features = [...texts.flatMap((text) => text.features), 'isMandatory']
      for (const view of views) {
        count.views++
        const old = view.sysml!.filters ?? []
        const filter = () => pick(random, [() => filterOf(random, names, features), () => pick(random, ['@SysML::PartUsage', '@SysML::Usage', 'true', 'false', '@SysML::PartDefinition or @SysML::PartUsage']), () => pick(random, old.length > 0 ? old : ['@Safety'])])()
        const viewpoint = () => pick(random, ['satisfy requirement s : Structure;', 'satisfy r;', ' viewpoint v : V; ', 'part p;', 'satisfy r; satisfy s;', 'satisfy', '', 'viewpoint def V;'])
        const alias = () => pick(random, ['Eng for Car::engine', ' E  for x ', '<E> Eng for x', 'E for x { }', 'E', "'a b' for 'c;d'", 'for for for', 'E for x; alias F for y'])
        const changes: SysmlViewChange[] = [
          { filters: [filter()] }, { filters: [filter(), filter()] }, { filters: [] }, { filters: old },
          { viewpoints: [viewpoint(), viewpoint()], ...(random() < 0.3 && { filters: [filter()] }) }, { aliases: [alias()], doc: 'x', type: null },
        ]
        for (const change of changes) {
          count.edits++
          const ours = core.sysml.viewEdit(workspace, view.id, change)
          if ('unported' in ours) {
            count.unported++
            continue
          }
          const theirs = editedByModel(workspace, view.id, change)
          const difference = firstDifference(ours, theirs)
          if (difference) expect.fail(`${JSON.stringify(change)} of ${view.id}: ${difference}\n${JSON.stringify(workspace).slice(0, 6000)}`)
          if ('problem' in theirs) count.problems++
          else if (theirs.filtered === undefined) count.same++
          else {
            count.filtered++
            const on = Object.keys(view.positions)
            if (on.some((id) => !theirs.filtered!.shown.includes(id))) count.off++
            if (theirs.filtered.shown.some((id) => !on.includes(id))) count.back++
            if (theirs.filtered.undecided !== undefined) count.undecided++
          }
        }
      }
    }
    console.log('edits of views:', count)
    expect(count.unported).toBe(0)
    // Measured: 2736 edits, 834 refused, 1024 filtered, of which 243 lose a box, 218 get one and 136 leave one undecided.
    expect(count.edits).toBeGreaterThan(2680)
    expect(count.problems).toBeGreaterThan(815)
    expect(count.filtered).toBeGreaterThan(1000)
    expect(count.off).toBeGreaterThan(235)
    expect(count.back).toBeGreaterThan(210)
    expect(count.undecided).toBeGreaterThan(130)
  })

  it('knows every letter there is, for the hint a name with one gets', () => {
    let letters = 0
    for (let c = 0x80; c < 0x110000; c++) {
      // The planes nobody has assigned: a thousandth of each.
      if ((c >= 0xd800 && c < 0xe000) || (c >= 0x40000 && c < 0xe0000 && c % 997 !== 0)) continue
      const text = String.fromCodePoint(c)
      if (text === '\ufeff') continue
      const letter = /\p{L}/u.test(text)
      if (letter) letters++
      const ours = core.sysml.read(text)
      const hint = letter ? " A name with letters other than A to Z is written in single quotes, like 'Gerät'." : ''
      if (!('refused' in ours) || ours.refused.message !== `Unexpected character '${text}'.${hint}`) expect.fail(`U+${c.toString(16)}: ${JSON.stringify(ours)}`)
    }
    expect(letters).toBeGreaterThan(100_000)
  })

  const nested = (depth: number) => ({
    brackets: `attribute a = ${'('.repeat(depth)}1${')'.repeat(depth)};`,
    packages: `${'package P { '.repeat(depth)}${'}'.repeat(depth)}`,
    bodies: `attribute a = ${'{ '.repeat(depth)}1${' }'.repeat(depth)};`,
    sum: `attribute a = 1${' + 1'.repeat(depth)};`,
    minus: `attribute a = ${'- '.repeat(depth)}1;`,
    powers: `attribute a = 1${' ** 1'.repeat(depth)};`,
    conditions: `attribute a = ${'if a ? 1 else '.repeat(depth)}1;`,
    chain: `attribute a = b${'.b'.repeat(depth)};`,
    names: `part a : ${'A::'.repeat(depth)}A;`,
    open: '{ '.repeat(depth),
    parts: 'part { '.repeat(depth),
    then: `action a { ${'then '.repeat(depth)}action b; }`,
    prefixes: `${'#M '.repeat(depth)}part p;`,
    generals: `${Array.from({ length: depth }, (_, n) => `part def P${n + 1} :> P${n} { part q${n}; }`).join('\n')}\npart p : P${depth} { part r :>> q0; }`,
    aliases: `${Array.from({ length: depth }, (_, n) => `alias P${n} for P${n + 1};`).join('\n')}\npart def P${depth}; part p : P0;`,
    imports: `${Array.from({ length: depth }, (_, n) => `package P${n + 1} { public import P${n}::*; }`).join('\n')}\npackage P0 { part def A; }\npackage Q { import P${depth}::*; part a : A; }`,
  })

  it('reads a nested text as the reference does as deep as it says it reads, and says "not ported" beyond, never a trap', () => {
    const deepest: Record<string, number> = {}
    for (const depth of [1, 2, 5, 20, 60, 100, 180, 300, 1000, 5000, 60_000]) {
      for (const [kind, text] of Object.entries(nested(depth))) {
        // Flat texts so long say nothing of depth, and take the reference minutes.
        if (depth > 5000 && ['generals', 'aliases', 'imports', 'names', 'prefixes'].includes(kind)) continue
        const ours = core.sysml.read(text)
        if ('unported' in ours) {
          expect(ours.unported, `${kind} ${depth}`).toContain('nested so deep')
          continue
        }
        deepest[kind] = depth
        const difference = firstDifference(ours, readByModel({ text, kerml: false }))
        if (difference) expect.fail(`${kind} ${depth}: ${difference}`)
      }
    }
    console.log('nested as deep as:', deepest)
    for (const [kind, depth] of Object.entries(deepest)) expect(depth, kind).toBeGreaterThanOrEqual(100)
  })
})

describe('SysML v2 text in the core, by hand (#119)', () => {
  const same = (text: string) => {
    const ours = core.sysml.read(text)
    expect(ours).toEqual(readByModel({ text, kerml: false }))
    return ours
  }

  it('says the first of two errors as far into the text, the one of the reading given up', () => {
    // As an expression and as a member it fails at the 2, in other words.
    expect(same('calc def C { a->collect { x [1 2] } }')).toHaveProperty('refused.offset', 31)
    expect(same('calc def C { a->collect { x [ ] } }')).toHaveProperty('refused')
    expect(same('calc def C { a->collect { x.y (1 2) } }')).toHaveProperty('refused')
    // As an expression it misses the `?`, as an action the body: the expression was read first.
    for (const condition of ['if x y', 'if (x) y', 'if x']) {
      for (const body of [`a->collect { ${condition} }`, `a.{ ${condition} }`, `a.?{ ${condition} }`, `a->collect { ${condition}`]) {
        expect(same(`calc def C { ${body} }`)).toHaveProperty('refused.message', expect.stringMatching(/^Expected '\?'/))
      }
    }
  })

  it('counts a column in UTF-16 code units, in the line of the error alone', () => {
    expect(same('/* 😀 */ part def {')).toMatchObject({ refused: { line: 1, column: 20 } })
    expect(same('part a; /* 😀\n 😀 */ part def {')).toMatchObject({ refused: { line: 2, column: 18 } })
  })

  it('goes as deep after a reading given up as before it, however many there are', () => {
    // Each member is tried as the calculation's result first, which is given up inside its brackets.
    expect(same(`calc def C { ${Array.from({ length: 400 }, (_, n) => `a${n} [((1 .. 2))];`).join(' ')} }`)).not.toHaveProperty('unported')
    expect(same(`calc def C { ${Array.from({ length: 400 }, (_, n) => `a${n} = (((${n})));`).join(' ')} }`)).toHaveProperty('tree')
    // One that is given up inside the expression, where it misses the `?`.
    expect(same(`calc def C { ${Array.from({ length: 900 }, (_, n) => `if x then a${n};`).join(' ')} }`)).toHaveProperty('tree')
  })

  it.each([1, 5, 8, 9, 10, 11, 12, 13])('looks past the %s tokens of a multiplicity for `then` as far as the reference does', (tokens) => {
    same(`action def A { action a; [${Array.from({ length: tokens }, (_, n) => (n % 2 === 0 ? '1' : '+')).join('')}] then a; }`)
    same(`action def A { action a; [${'a'.concat('.b'.repeat(Math.floor(tokens / 2)))}] then a; }`)
  })

  it('reads what may stand after `then`, a visibility too', () => {
    for (const after of ['b;', 'private action c;', 'public b;', 'protected [1] b;', 'private;', 'private public b;', 'merge m;', 'then b;', 'if x then b;']) same(`action def A { action b; then ${after} }`)
  })

  it('finds an alias by its short name and by its name, and what it stands for by none of them', () => {
    const said = same('package P { alias <e> Eng for Engine; alias <only> for Engine; part def <en> Engine { part piston; } part a : e; part b : Eng; part c : only; part d : en; part f : e::piston; part g : engine; }')
    expect(said).toHaveProperty('elements')
    const resolved = 'elements' in said ? (said.elements as { name: string | null; references: { role: string; resolved: (number | null)[] }[] }[]).flatMap((one) => one.references.filter((reference) => reference.role === 'typing').map((reference) => reference.resolved.at(-1) !== null)) : []
    expect(resolved).toEqual([true, true, true, true, true, false])
  })

  it.each(['1e', '1e ', '1e+', '1e +5', '1E5', '1.e5', '.5e-1', '1.5.5', '1..5', '1e5e5', '1.a', '1e5a'])('reads the number %s as far as it goes', (number) => {
    same(`attribute a = ${number};`)
  })
})

describe('the filters and edits of a SysML view in the core, by hand (#119)', () => {
  const SAFETY = `package P {
    metadata def Safety { attribute isMandatory : Boolean default false; attribute level = 1 + 2 * 3; attribute why = "a\\"b\\n"; }
    metadata def Crash :> Safety { attribute speed = 1e3; attribute again = (as Crash).again; }
    metadata def Far :> Lib::Base;
    metadata def Plain;
    part def Belt { @Safety { isMandatory = true; } }
    part def Bag { @Crash; }
    #Safety part def Lock;
    part def Bumper;
    metadata Safety about Bumper;
    metadata Crash about Belt, Bag;
    part radio { @Far; }
    part lamp { @Tool { size = 2; self = (as Tool).self; other = -(3); no; } }
    part note { @Plain; @Lib::Plain; }
    part bell { @Safety { isMandatory; level = 9; } }
    action drive;
  }
  metadata def Top;
  #Top part top;`

  it.each([
    '@Safety', 'istype Safety', 'hastype Safety', '@Crash and @Safety', '(as Safety).isMandatory', 'Safety::isMandatory', 'Safety::level', 'Safety::level == 7', 'Safety::level < 8', 'Safety::level >= 7.0',
    '(as Safety).level % 4 == 3', '(as Safety).why == "a\\"bn"', '(as Safety).why < "b"', '(as Safety).why + "c" == "a\\"bnc"', '(as Crash).speed / 0 > 1', '(as Crash).again', '(as Tool).self or true', 'true or (as Tool).self',
    '(as Tool).self and false', '(as Tool).other == -3', '(as Tool).other', '(as Tool).no', '(as Tool).nothing', '@Lib::Base', '@Base', 'hastype Base', '@Plain', 'hastype Plain', '@P::Safety', "@'P'::'Safety'", '@Nope',
    '(as Safety) == (as Safety)', '(as Top) == (as Top)', '(as Top) == null', '1 == (as Safety)', '(as Top) != (as Safety)', '(as PartUsage) == (as Usage)', '(as PartUsage) == (as Safety)', '(as PartUsage)', '(as PartUsage).name', '(as Safety)',
    '@SysML::PartUsage', '@PartUsage', '@KerML::Usage', '@A::SysML::PartUsage', '@SysML::ActionUsage xor @Safety', 'not @Safety', 'not 1', 'not null', '- true', '+ 1 == 1', '-(-1) == 1', '~ 1', '1 + "a"', '"a" + "b" == "ab"', '1 ?? 2',
    'null', '()', '(true)', '(true, false)', 'true and 1', '1 and true', 'false and 1', 'true or 1', '1 or true', '1 or false', 'false implies 1', 'true implies 1', '1 implies true', '@Safety implies Safety::isMandatory', '1 xor true',
    'true & false | true', 'false or @Nope or true', 'true ** 2', '1 < 2 < 3', '1 .. 2', 'f(1)', 'x istype Safety', 'all Safety', 'a.b', 'a.b.c', 'P', 'P::Belt', 'if true ? true else false', '1 == 1.0', '"1" == 1', '0.1 + 0.2 == 0.3',
    '1e999 == 1e999', '1e999 - 1e999 == 1', '"\\u2028" == "x"', '@Safety; filter true', 'true }', '} package Q { filter true', '', '  ', '@Safety // note', '@Safety /* c */', '@Safety and', 'filter true', '@toString', '(as toString)', '(as Safety).toString', '@@Safety', 'meta Safety', '"😀" < "\uffff"',
  ])('judges every element by the filter %s as the reference does', (filter) => {
    expect(core.sysml.judge(SAFETY, [filter])).toEqual(judgedByModel({ text: SAFETY, kerml: false }, [filter]))
  })

  it('keeps apart what a value defined by itself and a missing value are', () => {
    const said = core.sysml.judge(SAFETY, ['(as Tool).self', '(as Tool).no'])
    expect('apart' in said && said.apart[0]!.filter((verdict) => typeof verdict === 'string')).toEqual(["'(as Tool).self' is not evaluated by the app"])
    expect('apart' in said && said.apart[1]!.filter((verdict) => typeof verdict === 'string')).toEqual(["'no' has no value"])
  })

  it('says "not ported" where values are defined by each other deeper than it goes, and where an error names half a character', () => {
    const chain = `part p { @Tool { ${Array.from({ length: 60 }, (_, n) => `a${n} = (as Tool).a${n + 1};`).join(' ')} a60 = true; } }`
    expect(core.sysml.judge(chain, ['(as Tool).a11'])).toEqual(judgedByModel({ text: chain, kerml: false }, ['(as Tool).a11']))
    expect(core.sysml.judge(chain, ['(as Tool).a11'])).toHaveProperty('apart.0.0', true)
    expect(core.sysml.judge(chain, ['(as Tool).a10'])).toHaveProperty('unported')
    const named = (letters: number) => `part a 'x${'a'.repeat(letters)}😀bcdefg';`
    expect(core.sysml.read(named(17))).toEqual(readByModel({ text: named(17), kerml: false }))
    expect(core.sysml.read(named(18))).toEqual({ unported: 'an error that names half a character' })
    expect(core.sysml.read(named(19))).toEqual(readByModel({ text: named(19), kerml: false }))
  })

  const view = (sysml: object, placed: string[] = []) => ({ id: 'v', name: 'V', positions: Object.fromEntries(placed.map((id, n) => [id, { x: n, y: 0 }])), connections: [], sysml })
  const box = (id: string, sysml?: object) => ({ id, kind: 'box', name: id, ...(sysml && { sysml }) })
  const at = (source: string, ...path: number[]) => ({ metaclass: 'PartUsage', origin: { source, path } })
  const edited = (workspace: object, change: SysmlViewChange) => {
    const ours = core.sysml.viewEdit(workspace, 'v', change)
    if (!('unported' in ours)) expect(ours).toEqual(editedByModel(workspace as Workspace, 'v', change))
    return ours
  }
  const base = { ...emptyWorkspace() }
  const workspaceOf = (objects: object[], one: object, texts: string[] = []) =>
    ({ ...base, model: { objects, connections: [] }, views: [...base.views, one], sysmlSources: texts.map((text, n) => ({ id: `s${n + 1}`, name: `S${n + 1}`, text })) })

  it('judges a box drawn by its metaclass alone, one with none as an element, in the order of the view', () => {
    const ws = workspaceOf([box('a', { metaclass: 'PartUsage' }), box('10'), box('2', { metaclass: 'PartDefinition' }), box('c', { metaclass: 'constructor' })], view({ metaclass: 'ViewUsage' }, ['a', '10', '2', 'c', 'gone']))
    expect(edited(ws, { filters: ['@SysML::PartUsage'] })).toEqual({ filtered: { shown: ['a', 'c'], undecided: [{ box: 'c', filter: '@SysML::PartUsage', why: 'the app does not know the metaclass constructor' }] } })
    expect(edited(ws, { filters: ['istype  Element', '(as Element) == null'] })).toHaveProperty('filtered.shown')
    expect(edited(ws, { filters: ['(as PartUsage) == null'] })).toHaveProperty('filtered.undecided')
    expect(edited(ws, { filters: [] })).toEqual({})
    expect(edited(ws, { filters: ['nope nope'] })).toHaveProperty('problem.field', 'filters')
    expect(core.sysml.viewEdit(ws, 'nowhere', { filters: ['true'] })).toEqual({})
    expect(core.sysml.viewEdit(ws, ROOT_VIEW_ID, { filters: ['true'] })).toEqual({})
  })

  const EXPOSING = `metadata def Safety; part def Car { part a { @Safety; } part b; part c { @Safety; } part d; }
view def Mine { filter @SysML::PartUsage; } view def Yours :> Mine { filter not @Nope; }
part car : Car;
view v : Yours { expose Car::*; filter @Safety; view { expose Car::d; } }`

  it('brings back what the view’s exposes show and the filters before left out, not what was taken off by hand', () => {
    const boxes = ['a', 'b', 'c', 'd'].map((id, n) => box(id, at('s1', 1, n)))
    const one = (placed: string[]) => workspaceOf(boxes, view({ metaclass: 'ViewUsage', type: 'Yours', filters: ['@Safety'], origin: { source: 's1', path: [5] } }, placed), [EXPOSING])
    // `c` was taken off by hand: the filters before keep it. `d` stands past every filter.
    expect(edited(one(['a', 'd']), { filters: ['true'] })).toEqual({ filtered: { shown: ['a', 'd', 'b'] } })
    expect(edited(one(['a', 'd']), { filters: ['false'] })).toEqual({ filtered: { shown: ['d'] } })
    expect(edited(one(['a']), { filters: ['false'] })).toEqual({ filtered: { shown: [] } })
    expect(edited(one(['a', 'b', 'c']), { filters: ['@SysML::PartDefinition or  f(1)'] })).toHaveProperty('filtered.undecided')
  })

  it('takes the filters of a view’s types however far up, once each, and only for the boxes of its own text', () => {
    const own = `metadata def Old; part a { @Old; } part b;
view def Top { filter not @Old; } view def Middle :> Top, Other; view def Other :> Middle; part def Top2 { }
view v : Middle;`
    const boxes = [box('a', at('s1', 1)), box('b', at('s1', 2)), box('e', at('s2', 0)), box('drawn', { metaclass: 'PartUsage' })]
    const ws = (text: string) => workspaceOf(boxes, view({ metaclass: 'ViewUsage', filters: ['1 == 2'], origin: { source: 's1', path: [7] } }, ['a', 'b', 'e', 'drawn']), [text, 'part e { @Old; }'])
    expect(edited(ws(own), { filters: ['true'] })).toEqual({ filtered: { shown: ['b', 'e', 'drawn'] } })
    expect(edited(ws(own), { filters: [] })).toEqual({ filtered: { shown: ['b', 'e', 'drawn'] } })
    expect(edited(ws(own.replace('not @Old', 'false')), { filters: ['true'] })).toEqual({ filtered: { shown: ['e', 'drawn'] } })
    expect(edited(ws(own.replace('Middle :> Top, Other', 'Middle :> Other')), { filters: ['true'] })).toEqual({ filtered: { shown: ['a', 'b', 'e', 'drawn'] } })
  })

  it('finds names through the other texts, and knows two texts alike as one', () => {
    const lib = 'package Lib { metadata def Crash :> Safety; metadata def Safety { attribute on default true; } }'
    const own = 'package P { private import Lib::*; part a { @Crash; } part b; view v { expose a; } }'
    const boxes = [box('a', at('s1', 0, 1)), box('b', at('s1', 0, 2)), box('e', at('s3', 0, 1)), box('x', at('s1', 9)), box('y', at('nowhere', 0)), box('z', at('s2', 0, 0))]
    const ws = workspaceOf(boxes, view({ metaclass: 'ViewUsage', origin: { source: 's1', path: [0, 3] } }, ['a', 'b', 'e', 'x', 'y', 'z']), [own, lib, own])
    expect(edited(ws, { filters: ['@Lib::Safety'] })).toHaveProperty('filtered.shown', ['a', 'e'])
    expect(edited(ws, { filters: ['(as Lib::Safety).on'] })).toHaveProperty('filtered.shown')
    // Joined to itself, a text would have two of each name, and a filter's name neither.
    const twice = 'metadata def Safety; part a { @Safety; } part b;'
    expect(edited(workspaceOf([box('a', at('s1', 1)), box('b', at('s1', 2)), box('c', at('s2', 1))], view({ metaclass: 'ViewUsage' }, ['a', 'b', 'c']), [twice, twice]), { filters: ['@Safety'] })).toEqual({ filtered: { shown: ['a', 'c'] } })
    // A text beside it that does not read: the text alone.
    expect(edited(workspaceOf(boxes, view({ metaclass: 'ViewUsage' }, ['a', 'b', 'z']), [own, 'package {{{', own]), { filters: ['@Lib::Safety'] })).toHaveProperty('filtered')
    // Its own text does not read: judged as drawn.
    expect(edited(workspaceOf(boxes, view({ metaclass: 'ViewUsage' }, ['a', 'z']), ['package {{{', lib]), { filters: ['@SysML::PartUsage'] })).toHaveProperty('filtered.shown', ['a'])
  })

  it('says "not ported" for boxes of more texts than the reference keeps read together', () => {
    const texts = Array.from({ length: 5 }, (_, n) => `part p${n};`)
    const ws = (placed: number) => workspaceOf(texts.map((_, n) => box(`b${n}`, at(`s${n + 1}`, 0))), view({ metaclass: 'ViewUsage' }, Array.from({ length: placed }, (_, n) => `b${n}`)), texts)
    expect(edited(ws(4), { filters: ['true'] })).toEqual({ filtered: { shown: ['b0', 'b1', 'b2', 'b3'] } })
    expect(core.sysml.viewEdit(ws(5), 'v', { filters: ['true'] })).toEqual({ unported: expect.stringContaining('more than 4 SysML texts') })
  })

  it.each([
    ['satisfy requirement s : Structure;'], ['satisfy r;'], ['  satisfy r;\n'], ['satisfy r by x;'], ['viewpoint v : V;'], ['viewpoint v { doc /* why */ }'], ['viewpoint def V;'], ['part p;'], ['satisfy r; satisfy s;'], ['satisfy r'], [''], ['} view w {'], ['satisfy r; // note'], ['/* c */ satisfy r;'], ['assert satisfy r;'],
  ])('takes the viewpoint %s, or refuses it, as the reference does', (viewpoint) => {
    const ws = workspaceOf([], view({ metaclass: 'ViewUsage' }))
    expect(edited(ws, { viewpoints: [viewpoint] })).not.toHaveProperty('unported')
  })

  it.each([
    ['Eng for Car::engine'], [' Eng for Car::engine '], ['Eng  for\tCar'], ["'a b' for x"], ["'a<b' for x"], ["'a;b' for x"], ["a for 'x;y'"], ["a for 'x{y'"], ['<E> Eng for x'], ['<E> for x'], ['for x'], ['Eng for x {}'], ['Eng for x; alias B for y'],
    ['Eng for x // note'], ['Eng /* c */ for x'], ["Eng for/* c */x"], ["' for ' for x"], ['Eng for a.b'], ['Eng'], [''], ['Eng for x;'], ["Eng//* n */ for x"],
  ])('takes the alias %s, or refuses it, as the reference does', (alias) => {
    const ws = workspaceOf([], view({ metaclass: 'ViewUsage' }))
    expect(edited(ws, { aliases: [alias] })).not.toHaveProperty('unported')
  })
})
