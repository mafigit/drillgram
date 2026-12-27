import { FORMAT_NAMES } from './formatNames'

// The formats of other tools that "Import" offers, in the order of its menu (components/ImportMenu.vue).
// The core has the same list for the native apps (packages/core/src/import/menu.rs), held to this one.
// What reads them is no part of this: it comes when the menu opens (formatsArriving.ts).

/** A format in the menu, and what its dialog says of it. */
export interface ImportFormat {
  id: keyof typeof FORMAT_NAMES
  name: string
  /** The menu's group: a text first; drawings and modelling languages, UML's XMI and SysML v2, chosen on purpose, last (J117). */
  group: 'Text' | 'From other tools'
  hint: string
  /** The endings of its files. */
  accept: readonly string[]
  /** What stands in the empty field. */
  example: string
}

export const IMPORT_FORMATS: readonly ImportFormat[] = [
  {
    ...FORMAT_NAMES.mermaid,
    group: 'Text',
    hint: 'C4, flowchart, class, state, sequence',
    accept: ['.mmd', '.mermaid', '.md', '.txt'],
    example: 'C4Context\n  Person(customer, "Customer")\n  System(shop, "Online Shop")\n  Rel(customer, shop, "Places orders in")',
  },
  {
    ...FORMAT_NAMES.d2,
    group: 'Text',
    hint: 'Written by any tool',
    accept: ['.d2', '.txt'],
    example: 'vars: {\n  c4-level: context\n}\n"customer": "Customer\\n[Person]" {\n}',
  },
  // J187: UML of any tool, its kind told by what reads (class, sequence, state, activity, ...).
  {
    ...FORMAT_NAMES.plantuml,
    group: 'Text',
    hint: 'UML: class, sequence, state, activity',
    accept: ['.puml', '.plantuml', '.pu', '.iuml', '.wsd', '.txt'],
    example: '@startuml\nclass Order {\n  +total : Money\n}\nOrder *-- LineItem\n@enduml',
  },
  // J100: its services become containers of the open software system, or of a new one.
  {
    ...FORMAT_NAMES.compose,
    group: 'Text',
    hint: 'Services become containers',
    accept: ['.yaml', '.yml', '.txt'],
    example: 'name: shop\nservices:\n  api:\n    image: acme/api:1.4\n    depends_on: [db]\n  db:\n    image: postgres:16',
  },
  // J180: a drawing (a .excalidraw file, Excalidraw for Obsidian's .excalidraw.md) or elements
  // copied in Excalidraw; it comes in as it is drawn: places, sizes, outlines, fills, frames.
  {
    ...FORMAT_NAMES.excalidraw,
    group: 'From other tools',
    hint: 'A drawing, or copied elements',
    accept: ['.excalidraw', '.json', '.md', '.txt'],
    example: '{\n  "type": "excalidraw",\n  "elements": [ … ]\n}',
  },
  // J182: a .drawio file, a .drawio.svg or a .drawio.png (the picture holds the file) or shapes
  // copied in draw.io; its first page that has something comes in as it is drawn, what has no shape
  // of ours kept as drawn (J181). A PNG is read as bytes (`drawioFileText`).
  {
    ...FORMAT_NAMES.drawio,
    group: 'From other tools',
    hint: 'A diagram, or copied shapes',
    accept: ['.drawio', '.dio', '.svg', '.png', '.xml', '.txt'],
    example: '<mxfile>\n  <diagram name="Page-1">…</diagram>\n</mxfile>',
  },
  // J114: a UML model of Drillgram or of another tool; what was left out is said after.
  {
    ...FORMAT_NAMES.xmi,
    group: 'From other tools',
    hint: 'UML from Cameo, Papyrus or EA',
    accept: ['.xmi', '.xml', '.uml'],
    example: '<?xml version="1.0"?>\n<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101">\n  <uml:Model xmi:id="m" name="Shop">…</uml:Model>\n</xmi:XMI>',
  },
  // J141: SysML v2 text, based on OMG SysML 2.0; packages become folders, with what is in them inside.
  {
    ...FORMAT_NAMES.sysml,
    group: 'From other tools',
    hint: 'Packages, parts, ports and attributes',
    accept: ['.sysml', '.txt'],
    example: 'package Vehicles {\n    part def Vehicle {\n        attribute mass : Real;\n        part engine : Engine;\n    }\n    part def Engine;\n}',
  },
]
