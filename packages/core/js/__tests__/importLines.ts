// What the reference's readers of Mermaid can say: every line of their reports and the words of every
// refusal, for the ledger at the end of imports.spec.ts, and texts that make them say what the
// seeded ones come to seldom.
import type { Kind } from './mermaidTexts'

/** Every line of the report a reader of the reference writes, one and more, as `shapeOf` has it. */
export const LINES: Record<Kind, string[]> = {
  c4: [
    '# argument it has no place for (…)',
    '# arguments it has no place for (…)',
    '# bold line',
    '# bold lines',
    '# border colour',
    '# boundaries in a deployment diagram',
    '# boundary in a deployment diagram',
    '# colour it could not read',
    '# colour of a boundary',
    '# colours it could not read',
    '# colours of boundaries',
    '# description of a relationship',
    '# descriptions of relationships',
    '# direction of a relationship',
    '# directions of relationships',
    '# empty boundaries',
    '# empty boundary',
    '# font colour',
    '# font colours',
    '# kind of boundary drawn as a frame',
    '# kinds of boundaries drawn as frames',
    '# layout hint',
    '# layout hints',
    '# layout setting',
    '# layout settings',
    '# legend text',
    '# legend texts',
    '# line style it has no place for',
    '# line styles it has no place for',
    '# link',
    '# links',
    '# more title',
    '# more titles',
    '# offset of a label',
    '# offsets of labels',
    '# relationship to or from a frame',
    '# relationships to or from a frame',
    "# setting of Mermaid's",
    "# settings of Mermaid's",
    '# shadow',
    '# shadows',
    '# shape it has no place for',
    '# shapes it has no place for',
    '# sprite',
    '# sprites',
    '# style for what the diagram does not have',
    '# styles for what the diagram does not have',
    '# tag with no style',
    '# tags with no style',
    '# technologies of styles',
    '# technology of a style',
    '# two-way relationship drawn one way',
    '# two-way relationships drawn one way',
    'that it is a dynamic diagram (read as a component diagram)',
    'that it is a dynamic diagram (read as a container diagram)',
    'that it is a dynamic diagram (read as a context diagram)',
    'the accessible description',
    'the accessible title',
    'the legend',
  ],
  flowchart: [
    '# animation of an arrow',
    '# animations of arrows',
    '# arrow drawn again, kept once',
    '# arrow ending in a circle or a cross, drawn with an arrowhead',
    '# arrow from a node to itself',
    '# arrow with a head at both ends, drawn with one',
    '# arrows drawn again, kept once',
    '# arrows ending in a circle or a cross, drawn with an arrowhead',
    '# arrows from a node to itself',
    '# arrows with a head at both ends, drawn with one',
    '# click action',
    '# click actions',
    '# curve of an arrow',
    '# curves of arrows',
    '# icon',
    '# icons',
    '# line without an arrowhead, drawn with one',
    '# lines without an arrowhead, drawn with one',
    '# link that only lays out',
    '# links that only lay out',
    '# picture',
    '# pictures',
    "# setting of Mermaid's",
    "# settings of Mermaid's",
    '# shape it has no place for',
    '# shapes it has no place for',
    '# style of outlines or text',
    '# styles of outlines or text',
    '# subgraph laid out in another direction',
    '# subgraph without a name, which only lays out',
    '# subgraphs laid out in other directions',
    '# subgraphs without a name, which only lay out',
    '# thick arrow, drawn plain',
    '# thick arrows, drawn plain',
    'the accessible description',
    'the accessible title',
    'the accessible title and description',
    'the direction "…"',
    'the layout ELK',
    'the settings of its front matter',
  ],
  class: [
    '# click action or link',
    '# click actions and links',
    '# lollipop interface, drawn as a plain line',
    '# lollipop interfaces, drawn as plain lines',
    '# mark at the other end of an inheritance or dependency arrow',
    '# marks at the other ends of inheritance or dependency arrows',
    "# setting of Mermaid's",
    "# settings of Mermaid's",
    '# style of outlines or text',
    '# styles of outlines or text',
    'the accessible description',
    'the accessible title',
    'the accessible title and description',
    'the direction "…"',
    'the settings of its front matter',
  ],
  state: [
    '# click action',
    '# click actions',
    "# setting of Mermaid's",
    "# settings of Mermaid's",
    '# style of outlines or text',
    '# styles of outlines or text',
    'the accessible description',
    'the accessible title',
    'the accessible title and description',
    'the direction "…"',
    'the settings of its front matter',
  ],
  sequence: [
    '# activation, drawn as the messages give them',
    '# activations, drawn as the messages give them',
    '# box round participants',
    '# boxes round participants',
    '# central connection, drawn as a plain message',
    '# central connections, drawn as plain messages',
    '# dotted asynchronous message, read as a reply',
    '# dotted asynchronous messages, read as replies',
    '# highlighted stretch (rect)',
    '# highlighted stretches (rect)',
    '# lifeline destroyed as it sends',
    '# lifelines destroyed as they send',
    '# menu of a participant',
    '# menus of participants',
    '# message ending in a cross, drawn with an arrowhead',
    '# message with a head at both ends, drawn with one',
    '# message without an arrowhead, drawn with one',
    '# messages ending in a cross, drawn with an arrowhead',
    '# messages with a head at both ends, drawn with one',
    '# messages without an arrowhead, drawn with one',
    '# note',
    '# notes',
    "# setting of Mermaid's",
    "# settings of Mermaid's",
    '# type of participant it has no place for (…)',
    '# types of participants it has no place for (…)',
    'the accessible description',
    'the accessible title',
    'the accessible title and description',
    'the numbers of the messages (autonumber)',
    'the settings of its front matter',
  ],
  // It says nothing of what it leaves out (`whole` in pastedKind.ts).
  communication: [],
}

/** What each kind of text is refused with, a part of the words of each refusal the reference has. */
export const REFUSALS: Record<Kind | 'none', string[]> = {
  c4: ['Unterminated string', 'Misplaced double quote', 'Expected a comma', ' takes at most ', ' needs ', 'Invalid element id', 'Duplicate id', 'Unexpected }', 'Unsupported statement', 'Only a boundary or a deployment node holds', 'The accessible description is not closed', 'A boundary or deployment node is not closed', 'refers to an unknown element', 'This is a Mermaid C4 diagram, not D2'],
  flowchart: ['A flowchart starts with', 'Expected a node, found', 'Expected an arrow, found', 'The label of', 'A subgraph is not closed', 'without a subgraph'],
  class: ['Expected classDiagram, got', 'Unexpected }', 'Unsupported statement', 'is not closed'],
  state: ['Expected stateDiagram-v2, got', 'Unexpected }', 'A region is split off', 'Cannot read this line of a state diagram', 'is not closed with }', 'A note is not closed', 'its trigger is empty'],
  sequence: ['Not a Mermaid sequence diagram', 'Cannot read this participant', 'An end without a block', 'outside a block', 'Cannot read this line of a sequence diagram', 'A message without its two ends', 'A block without its end', 'A person has no shape', 'an unknown operator', 'an invalid ref fragment', 'an operand with an invalid guard'],
  communication: ['Unknown kind of', 'Not the UML of', 'Not what a box keeps', 'names a connection', 'is no JSON', 'has no lifelines or fragments', 'names a lifeline that is no box', 'two lifelines of', 'which no line carries', ' twice', 'of an unknown kind', 'an operation that is no name', 'a message without text', 'a message between what are no lifelines', 'a fragment of an unknown operator', 'a fragment that is none', 'whose lifelines are no list', 'whose text is none', 'without operands', 'a guard that is no text', 'covers what are no lifelines', 'an invalid ref fragment', 'an operand with an invalid guard', 'fragments that are no list'],
  none: ['The text is empty', 'A Mermaid diagram starts with its type', 'This is SysML v2 text', 'This is a Mermaid', 'The front matter is not closed', 'Missing C4 diagram header'],
}

/** Texts with what comes seldom, most of it twice, for the plural; and refusals of few texts. */
export const SELDOM: string[] = [
  `C4Container
Person(a, "A")
Container(b, "B")
System_Boundary(s, "S") {
  Person(c, "C")
}
System_Boundary(t, "T") {
  Person(d, "D")
}
Rel(a, b, "x", $tags="r")
Rel(b, a, "y", $tags="q")
Rel(a, c, "x", $tags="w")
Rel(b, d, "y", $tags="v")
AddElementTag(one, $bgColor="red", $shadowing="true", $legendText="L", $techn="T")
AddElementTag(two, $bgColor="red", $shadowing="true", $legendText="L", $techn="T")
AddRelTag(r, $lineStyle="BoldLine()")
AddRelTag(q, $lineStyle="BoldLine()")
AddRelTag(w, $lineStyle="WavyLine()")
AddRelTag(v, $lineStyle="WavyLine()")
UpdateElementStyle(s, $bgColor="red")
UpdateElementStyle(t, $bgColor="blue")
UpdateRelStyle(a, b, $offsetX="1")
UpdateRelStyle(b, a, $offsetX="1")
Lay_D(a, b)
Lay_D(b, a)`,
  'classDiagram\nclass A\nclick A href "x"\nlink A "y"\naccTitle: t\naccDescr: d',
  'stateDiagram-v2\na --> b\nclick a href "x"\nclick b href "y"\naccTitle: t\naccDescr: d',
  'flowchart LR\na@{ shape: nope }\nb@{ shape: neither }\naccTitle: t\naccDescr: d\na --> b',
  'sequenceDiagram\nparticipant A@{ "type": "boundary" }\nparticipant B@{ "type": "entity" }\naccTitle: t\naccDescr: d\nA->>B: x\ndestroy A\nA->>B: y\ndestroy B\nB->>A: z',
  'sequenceDiagram\ntoString x\nA->>B: hi\nend',
  'sequenceDiagram\nloop #32;\nA->>B: hi\nend',
  'sequenceDiagram\nnote over A: ref #32;',
  // The label is cut at the end of a line its code writes, and its first part is none.
  'stateDiagram-v2\na --> b : a#13;b',
  'stateDiagram-v2\nnote right of a\n x',
  'flowchart LR\n  a[A]\n  b[B]\n  %% UML a {"uml":{"metaclass":"Constraint","connection":"x"}}\n  a -->|"1: hi"| b\n  %% UML interaction {"lifelines":["a","b"],"fragments":[{"message":"1","kind":"sync"}]}',
  'sequenceDiagram\nA->>B: hi\nend',
  '%%{init: {}}%%',
  // A shadow turned off in capitals, and two boundaries' styles.
  'C4Context\nPerson(a, "A", $tags="t")\nAddElementTag(t, $shadowing="False")',
  // The last class that fills a node does; a blank line within a label stays; an arrow gets its colour from its double.
  'flowchart LR\na --> b\na --> b\nclassDef one fill:#ff0000\nclassDef two fill:#0000ff\nclassDef three stroke:#333\nclass a one\nclass a two\nclass a three\nb["x<br><br>y<br>"]\nlinkStyle 1 stroke:red',
  // An attribute whose value has brackets, and one whose type has.
  'classDiagram\nclass A {\n  a=(b)\n  c:(d)\n  e(f)\n  =(\n  :(\n}',
  // A description on one line, and one of more.
  'stateDiagram-v2\naccDescr { x }\na --> b\naccDescr {\n  c --> d\n}\nstate e\n{\nf --> g\n}',
  'stateDiagram-v2\nstate h <<choice>>\n{',
  'sequenceDiagram\r\ntitle Pay\r\nparticipant A as Clerk\r\nA->>B: hi\r\nloop twice\r\nB-->>A: yes\r\nend\r\n',
  // Two messages on one line of a communication diagram, and a ref with operands.
  'flowchart LR\n  a[A]\n  b[B]\n  a -->|"1: hi<br/>2: there<BR>3: more"| b\n  %% UML interaction {"lifelines":["a","b"],"fragments":[{"message":"1","kind":"sync"},{"message":"3","kind":"sync"},{"message":"2","kind":"reply"}]}',
  'flowchart LR\n  a[A]\n  b[B]\n  a -->|"1: hi"| b\n  %% UML interaction {"lifelines":["a","b"],"fragments":[{"operator":"ref","text":"Pay","operands":[{"fragments":[{"message":"1","kind":"sync"}]}]}]}',
  // A number on two rows of a label: its last text counts.
  'flowchart LR\n  a[A]\n  b[B]\n  a -->|"1: one<br>1: two"| b\n  %% UML interaction {"lifelines":["a","b"],"fragments":[{"message":"1","kind":"sync"}]}',
  // The marks of a feature in capitals and small letters.
  'classDiagram\nclass A {\n  +int a {readonly}\n  +int b {READONLY, Static}\n  +c() int {QUERY}\n  +d() {abstract}\n}',
  // Every tag Mermaid's labels drop and some it keeps, and characters by codes of each form.
  `flowchart LR\na["${['b', 'i', 'u', 's', 'em', 'strong', 'span', 'sub', 'sup', 'small', 'big', 'code', 'font', 'p', 'div', 'a', 'mark', 'del', 'ins', 'center', 'h1', 'h6', 'h7', 'img', 'table', 'B'].map((tag) => `<${tag}>${tag}</${tag}>`).join(' ')} <span class='x'>y</span> <br/ > <b/>"]`,
  `flowchart LR\na["${['x41', '#x41', '65', '#65', 'amp', 'AMP', 'nbsp', 'nope', '#amp', 'xzz', '#0', '#1114111', '#1114112', '#99999999999', '#x10FFFF', '#x110000'].map((code) => `&${code};#${code};`).join(' ')}"]`,
]
