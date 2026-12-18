import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { isPlantUmlText, readPlantUml } from '../plantumlRead'
import { isPlantUmlText as fromIndex } from '../../index'
import { DiagramFormatError, validateDiagram } from '../model'
import { boxesOf, linesOf } from './plantumlReadSummary'

// Reading PlantUML (plantuml.com) for the import, true to its input: what every PlantUML diagram
// has alike, whatever its kind: `@startuml`, comments, the preprocessor, a title, and the lines
// that only say how it looks, each said in `left`.

/** What a read refuses with: its message and its line. */
function refusal(text: string): { message: string; line?: number } {
  try {
    readPlantUml(text)
  } catch (error) {
    expect(error).toBeInstanceOf(DiagramFormatError)
    return { message: (error as DiagramFormatError).message, line: (error as DiagramFormatError).line }
  }
  throw new Error('expected a refusal')
}

describe('telling a PlantUML text', () => {
  it('tells one by its @startuml, after blank lines and comments, also in a Markdown fence', () => {
    expect(isPlantUmlText('@startuml\nclass A\n@enduml\n')).toBe(true)
    expect(isPlantUmlText("\n\n' made by hand\n/' a block\n comment '/\n  @startuml diagram1\nA -> B\n@enduml")).toBe(true)
    expect(isPlantUmlText('```plantuml\n@startuml\nclass A\n@enduml\n```\n')).toBe(true)
    expect(isPlantUmlText('@startmindmap\n* root\n@endmindmap')).toBe(true)
    expect(fromIndex('@startuml\n@enduml')).toBe(true)
  })

  it('tells no other text for one', () => {
    expect(isPlantUmlText('classDiagram\n  class A')).toBe(false)
    expect(isPlantUmlText('a -> b')).toBe(false)
    expect(isPlantUmlText('<mxfile></mxfile>')).toBe(false)
    expect(isPlantUmlText('')).toBe(false)
  })
})

describe('what every PlantUML diagram has', () => {
  it('reads the title, on one line or over several', () => {
    expect(readPlantUml('@startuml\ntitle Orders and payments\nclass Order\n@enduml\n').diagram.title).toBe('Orders and payments')
    expect(readPlantUml('@startuml\ntitle\n Orders\n and payments\nend title\nclass Order\n@enduml\n').diagram.title).toBe('Orders and payments')
  })

  it('reads past comments, a fence and what stands after @enduml', () => {
    const read = readPlantUml("```plantuml\n@startuml\n' a comment\nclass Order /' inline '/\n/' a block\nclass Hidden\n'/\n@enduml\n```\n")
    expect(boxesOf(read.diagram)).toEqual(['Order Class'])
    expect(read.left).toEqual([])
  })

  it('lists, each counted, the lines that only say how the diagram looks, in the order they come', () => {
    const read = readPlantUml(`@startuml
!theme cerulean
skinparam monochrome true
skinparam class {
  BackgroundColor White
  BorderColor Black
}
left to right direction
hide empty members
show Order methods
scale 2
header Draft
footer
  Page 1
endfooter
caption Figure 1
legend right
  A legend
endlegend
sprite $bell [4x4/16] {
  0000
}
class Order
@enduml
`)
    expect(boxesOf(read.diagram)).toEqual(['Order Class'])
    expect(read.left).toEqual([
      'the theme "cerulean"',
      '2 skinparams',
      'the direction "left to right"',
      '2 hide and show commands',
      'the scale',
      '1 header',
      '1 footer',
      '1 caption',
      '1 legend',
      '1 sprite',
    ])
  })

  it('expands simple definitions and variables of the preprocessor, and lists what it does not run', () => {
    const read = readPlantUml(`@startuml
!define ENTITY class
!$suffix = "Service"
!define TABLE(name) class name
!include common.puml
!procedure $box($name)
  class $name
!endprocedure
!pragma layout smetana
ENTITY Order
class Billing$suffix
@enduml
`)
    expect(boxesOf(read.diagram)).toEqual(['Order Class', 'BillingService Class'])
    expect(read.left).toEqual(['1 preprocessor macro', '1 include', '1 preprocessor procedure', '1 preprocessor line'])
  })

  it('refuses C4-PlantUML in words, by its include and by its macros', () => {
    const included = refusal('@startuml\n!include <C4/C4_Container>\nPerson(user, "User")\n@enduml\n')
    expect(included.message).toMatch(/^C4-PlantUML is not read yet: import the diagram as Mermaid C4 or as D2 instead/)
    expect(included.line).toBe(2)
    const url = refusal('@startuml\n!includeurl https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Context.puml\n@enduml\n')
    expect(url.message).toMatch(/^C4-PlantUML is not read yet/)
    const macros = refusal('@startuml\nSystem(shop, "Shop")\nRel(user, shop, "Uses")\n@enduml\n')
    expect(macros.message).toMatch(/^C4-PlantUML is not read yet/)
    expect(macros.line).toBe(2)
  })

  it('refuses another diagram of PlantUML than its UML ones, in words', () => {
    expect(refusal('@startmindmap\n* Root\n** Leaf\n@endmindmap\n').message).toBe('PlantUML\'s "mindmap" diagrams are not read: Drillgram reads its UML diagrams, which start with @startuml')
  })

  it('refuses what is no PlantUML, and an empty diagram, in words', () => {
    expect(refusal('classDiagram\n  class A\n')).toEqual({ message: 'Not a PlantUML diagram: it has no @startuml, the line a PlantUML diagram starts with', line: 1 })
    expect(refusal('@startuml\n\' nothing\n@enduml\n').message).toBe('This PlantUML diagram has nothing in it to read')
  })

  it('refuses the old activity syntax in words', () => {
    const old = refusal('@startuml\n(*) --> "First"\n"First" --> (*)\n@enduml\n')
    expect(old.message).toBe("PlantUML's old activity syntax ((*) and -->) is not read: write the activity in its new syntax (start, :action;, stop)")
    expect(old.line).toBe(2)
  })

  it('says on which line of the file it could not read', () => {
    const wrong = refusal('\n@startuml\nclass Order\nclass Line {\n  +qty: int\n}\nOrder *-- Line\nthis is ! no PlantUML\n@enduml\n')
    expect(wrong.line).toBe(8)
    expect(wrong.message).toContain('this is ! no PlantUML')
  })

  it('says where a block is not closed', () => {
    const open = refusal('@startuml\nclass Order\npackage Sales {\n  class Line\n@enduml\n')
    expect(open.line).toBe(3)
    expect(open.message).toMatch(/not closed/)
  })
})

/** Fragments of PlantUML of every kind, to make texts of: each read or refused in words. */
const FRAGMENTS = [
  'class A', 'class "B c" as B #pink {', '}', '+name : String', 'A <|-- B', 'A "1" *-- "many" C : has >', 'interface I', 'I <|.. A',
  'enum E {', 'X', 'package P {', 'namespace n {', 'object o', 'o : x = 1', 'map m {', 'k => v', 'note left of A : hi', 'note "n" as N', 'N .. A',
  'note on link : {inv: true}', 'actor U', 'U --> (Buy)', '(Buy) .> (Pay) : include', 'usecase X', 'rectangle R {', '[Web] --> [Api]', 'component C',
  '() I2', 'C -- I2', 'node N1', 'artifact a.jar', 'database D', 'cloud K', 'A -[#red,dashed]-> B', 'A -[hidden]- B', 'participant P1', 'P1 -> P2 : hi',
  'P2 --> P1', 'alt ok', 'else no', 'end', 'loop', 'activate P1', 'return x', '== x ==', '...', 'state S1', 'state S2 {', '[*] --> S1', 'S1 --> [*]',
  '--', 'state F <<fork>>', 'start', ':act;', 'stop', 'if (q) then (y)', 'else (n)', 'endif', 'fork', 'fork again', 'end fork', '|Lane|', 'while (w)',
  'endwhile', 'repeat', 'repeat while (r)', 'robust "R" as r', '@0', 'r is Up', '@5', 'title T', 'skinparam x y', 'hide circle', '!define Q class',
  'A -> B', 'A --> B : x', 'end note', 'note right', '{', ']', ')', ':', '"', '@enduml', '[*]', 'A ..> B', 'A --o B', 'A }o--|| B',
]

describe('reading any text', () => {
  it('never fails but with a DiagramFormatError, and every diagram it reads is valid', () => {
    const line = fc.oneof(fc.constantFrom(...FRAGMENTS), fc.string({ maxLength: 14 }))
    fc.assert(
      fc.property(fc.array(line, { maxLength: 14 }), (lines) => {
        const text = ['@startuml', ...lines, '@enduml'].join('\n')
        let read
        try {
          read = readPlantUml(text)
        } catch (error) {
          expect(error).toBeInstanceOf(DiagramFormatError)
          return
        }
        expect(() => validateDiagram(read.diagram)).not.toThrow()
        for (const said of read.left) if (said !== undefined) expect(said.trim()).not.toBe('')
      }),
      { numRuns: 300 },
    )
  })

  it('never fails but with a DiagramFormatError on text of no form at all', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (body) => {
        try {
          const read = readPlantUml(`@startuml\n${body}\n@enduml`)
          expect(() => validateDiagram(read.diagram)).not.toThrow()
        } catch (error) {
          expect(error).toBeInstanceOf(DiagramFormatError)
        }
      }),
      { numRuns: 300 },
    )
  })

  it('reads the same text the same way each time', () => {
    const text = '@startuml\nclass A\nA <|-- B\n@enduml\n'
    expect(linesOf(readPlantUml(text).diagram)).toEqual(linesOf(readPlantUml(text).diagram))
  })
})

describe('markup in texts', () => {
  it('takes the Creole and HTML markup out of names, messages and notes, and a \\n makes a new line', () => {
    const { diagram } = readPlantUml(`@startuml
participant "The **old** Till" as Till
Baker -> Till : <b>pay</b> now //please//
Till --> Baker : ""receipt""\\n<color:green>thanks</color>
note right of Till : <size:14>busy</size> __today__
@enduml
`)
    expect(diagram.elements.map((element) => element.name)).toEqual(['The old Till', 'Baker', 'busy today'])
    expect(diagram.interaction!.fragments.map((message) => ('text' in message ? message.text : ''))).toEqual(['pay now please', 'receipt\nthanks'])
  })

  it('takes the markup out of the labels of lines, of activity steps and of transitions', () => {
    const classes = readPlantUml('@startuml\nclass "**Crate**" as C\nclass Shelf\nC --> Shelf : <i>stands on</i>\n@enduml\n').diagram
    expect(linesOf(classes)).toEqual(['Crate -> Shelf Association : stands on'])
    const activity = readPlantUml('@startuml\nstart\n:Bake **fresh** <i>bread</i>;\nstop\n@enduml\n').diagram
    expect(boxesOf(activity)).toEqual(['Start InitialNode', 'Bake fresh bread Action', 'Stop ActivityFinalNode'])
    const states = readPlantUml('@startuml\nstate "**Open**" as Open : <b>sells</b>\n[*] --> Open : //morning//\n@enduml\n').diagram
    expect(states.elements[0]).toMatchObject({ name: 'Open', description: 'sells' })
    expect(states.relationships[0]).toMatchObject({ label: 'morning', uml: { metaclass: 'Transition', trigger: 'morning' } })
  })

  it('keeps a web address and a slash between words as they are', () => {
    const { diagram } = readPlantUml('@startuml\nA -> B : see https://example.org/a//b and in/out\n@enduml\n')
    expect(diagram.interaction!.fragments[0]).toMatchObject({ text: 'see https://example.org/a//b and in/out' })
  })

  it('takes sprites and icons out of texts and counts them', () => {
    const { diagram, left } = readPlantUml('@startuml\nrectangle "Shop" <<$shopIcon>> as S\nrectangle "<$cart> Till <&star>" as T\n@enduml\n')
    expect(diagram.elements.map((element) => element.name)).toEqual(['Shop', 'Till'])
    expect(left).toEqual(['3 sprites and icons in texts'])
  })
})

describe('what PlantUML reads around and between the lines', () => {
  it('skips a style block and counts it', () => {
    const { diagram, left } = readPlantUml('@startuml\n<style>\ncomponentDiagram {\n  BackGroundColor palegreen\n}\n</style>\ncomponent Oven\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Oven Component'])
    expect(left).toEqual(['1 style'])
  })

  it('reads past text before @startuml, as PlantUML does', () => {
    const { diagram } = readPlantUml('Notes on the bakery, drawn below.\nAsk the baker.\n@startuml\nclass Loaf\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Loaf Class'])
  })

  it('joins a line that ends in a backslash with the next', () => {
    const { diagram } = readPlantUml('@startuml\nBaker -> Till : first part \\\nsecond part\n@enduml\n')
    expect(diagram.interaction!.fragments[0]).toMatchObject({ text: 'first part second part' })
  })

  it('reads past a function on one line, and counts it', () => {
    const { diagram, left } = readPlantUml('@startuml\n!function $twice($a) !return $a + $a\nclass Loaf\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Loaf Class'])
    expect(left).toEqual(['1 preprocessor procedure'])
  })

  it('calls a macro with arguments and a procedure of the same file', () => {
    const { diagram, left } = readPlantUml(`@startuml
!define TABLE(n) class n << (T,#FFAAAA) >>
!procedure $shelf($n, $kind="wood")
class $n <<$kind>>
!endprocedure
!unquoted procedure SHELF($n)
class $n
!endprocedure
TABLE(Loaf)
$shelf(Rack)
$shelf("Tray", "steel")
SHELF(Board)
@enduml
`)
    expect(boxesOf(diagram)).toEqual(['Loaf Class', 'Rack Class', 'Tray Class', 'Board Class'])
    expect(diagram.elements[1]!.uml).toMatchObject({ stereotypes: ['wood'] })
    expect(diagram.elements[2]!.uml).toMatchObject({ stereotypes: ['steel'] })
    expect(left).toEqual(['1 stereotype spot'])
  })

  it('refuses a procedure that calls itself without end, in words', () => {
    expect(refusal('@startuml\n!procedure $again()\n$again()\n!endprocedure\n$again()\n@enduml\n').message).toMatch(/calls itself|without end/)
  })

  it('takes the tags off a declaration and counts them', () => {
    const { diagram, left } = readPlantUml('@startuml\nclass Loaf $bread $fresh\nclass Tray\nremove $fresh\nLoaf -> Tray : costs $two\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Loaf Class', 'Tray Class'])
    expect(linesOf(diagram)).toEqual(['Loaf -> Tray Association : costs $two'])
    expect(left).toEqual(['2 tags', '1 hide or show command'])
  })
})

describe('the words of a refusal and of the report', () => {
  it('names the kind that read furthest with its article, and no kind where all stopped on one line', () => {
    expect(refusal('@startuml\nstart\n:Knead;\nthis is ! no step\n@enduml\n').message).toBe('Cannot read this line of an activity diagram: this is ! no step')
    expect(refusal('@startuml\nthis is ! no PlantUML\n@enduml\n')).toEqual({ message: 'Cannot read this line of a PlantUML diagram: this is ! no PlantUML', line: 2 })
  })

  it('says a text without @startuml has none', () => {
    expect(refusal('classDiagram\n  class A\n')).toEqual({ message: 'Not a PlantUML diagram: it has no @startuml, the line a PlantUML diagram starts with', line: 1 })
  })

  it("refuses the macros of PlantUML's standard library in words, and keeps C4's own words for C4", () => {
    const archimate = refusal('@startuml\n!include <archimate/Archimate>\nLAYOUT_LEFT_RIGHT()\nBusiness_Actor(baker, "Baker")\n@enduml\n')
    expect(archimate).toEqual({ message: "PlantUML's standard library macros (Archimate, AWS, …) are not read: LAYOUT_LEFT_RIGHT()", line: 3 })
    expect(refusal('@startuml\n!include <awslib/AWSCommon>\nSimpleStorageService(bucket, "Bucket", "files")\n@enduml\n').message).toMatch(/^PlantUML's standard library macros/)
    expect(refusal('@startuml\nLAYOUT_WITH_LEGEND()\n@enduml\n').message).toMatch(/^C4-PlantUML is not read yet/)
  })

  it('counts only what is left out or changed: no message without text, the head a message both ways loses, the member a line was drawn to', () => {
    expect(readPlantUml('@startuml\nBaker -> Till\n@enduml\n').left).toEqual([])
    expect(readPlantUml('@startuml\nBaker <-> Till : talk\n@enduml\n').left).toEqual(['1 arrow head at the sender of a message both ways'])
    expect(readPlantUml('@startuml\nclass Loaf {\n  weight : int\n}\nLoaf::weight --> Scale\n@enduml\n').left).toEqual(['1 member a line was drawn to, the line drawn to its class'])
  })
})
