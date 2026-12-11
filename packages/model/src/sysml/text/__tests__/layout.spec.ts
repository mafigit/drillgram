import { describe, expect, it } from 'vitest'
import {
  readSysmlLayout,
  readSysmlMembers,
  removeSysmlLayout,
  sysmlLayoutMember,
  sysmlLayoutText,
  SysmlTextEditor,
  writeSysml,
  writeSysmlLayout,
} from '../index'
import { outline, read } from './helpers'
import type { SysmlViewLayout } from '../index'

// Where each view draws the elements, kept in the text as SysML v2 metadata of our own (SysML 3/10).

const VIEWS: SysmlViewLayout[] = [
  {
    view: 'Vehicles',
    boxes: [
      { element: 'Vehicles::Car', x: 40, y: 40, width: 160, height: 80 },
      { element: 'Vehicles::Front Wheel', x: -20.5, y: 260, width: 160.25, height: 80 },
    ],
  },
  { view: 'Empty "one"', boxes: [] },
]

const LAYOUT = `package DiagramLayouts {
    doc /* Where each view draws its elements: qualified name, x, y, width and height. Not part of the model: delete this package to drop the layout. */
    metadata def DiagramLayout {
        attribute viewName : ScalarValues::String;
        attribute boxes : Base::Anything[0..*] ordered nonunique;
    }
    metadata DiagramLayout {
        viewName = "Vehicles";
        boxes = (
            ("Vehicles::Car", 40, 40, 160, 80),
            ("Vehicles::Front Wheel", -20.5, 260, 160.25, 80)
        );
    }
    metadata DiagramLayout {
        viewName = "Empty \\"one\\"";
        boxes = ();
    }
}`

const MODEL = 'package Vehicles {\n    part def Car;\n    // a note\n    part def \'Front Wheel\';\n}\n'

describe('the layout annotation', () => {
  it('is one package of metadata: a definition of our own and a usage for each view', () => {
    expect(sysmlLayoutText(VIEWS)).toBe(LAYOUT)
    expect(outline(read(LAYOUT))).toEqual([
      'Package DiagramLayouts',
      '  Documentation',
      '  MetadataDefinition DiagramLayout',
      '    AttributeUsage viewName',
      '    AttributeUsage boxes',
      '  MetadataUsage',
      '    ReferenceUsage',
      '    ReferenceUsage',
      '  MetadataUsage',
      '    ReferenceUsage',
      '    ReferenceUsage',
    ])
  })

  it('reads back to the same positions and sizes', () => {
    expect(readSysmlLayout(read(LAYOUT))).toEqual(VIEWS)
    expect(readSysmlLayout(read(MODEL))).toEqual([])
  })

  it('keeps positions to a hundredth', () => {
    const text = sysmlLayoutText([{ view: 'V', boxes: [{ element: 'A', x: 1 / 3, y: -0.004, width: 1e6, height: 2.005 }] }])
    expect(text).toContain('("A", 0.33, 0, 1000000, 2.01)')
    expect(() => sysmlLayoutText([{ view: 'V', boxes: [{ element: 'A', x: NaN, y: 0, width: 0, height: 0 }] }])).toThrow(RangeError)
  })

  it('is written at the end of a text, and the model stays byte for byte', () => {
    const editor = new SysmlTextEditor(read(MODEL))
    writeSysmlLayout(editor, VIEWS)
    const text = editor.print()
    expect(text).toBe(`${MODEL}\n${LAYOUT}\n`)
    expect(readSysmlLayout(read(text))).toEqual(VIEWS)
  })

  it('takes the place of the one there, and goes when taken out', () => {
    const editor = new SysmlTextEditor(read(`${MODEL}\n${LAYOUT}\n`))
    const moved: SysmlViewLayout[] = [{ view: 'Vehicles', boxes: [{ element: 'Vehicles::Car', x: 0, y: 0, width: 10, height: 10 }] }]
    writeSysmlLayout(editor, moved)
    expect(readSysmlLayout(read(editor.print()))).toEqual(moved)
    expect(editor.print().startsWith(MODEL)).toBe(true)
    removeSysmlLayout(editor)
    expect(editor.print()).toBe(MODEL)
  })

  it('is no part of the described model, and a fresh text takes it as its last member', () => {
    const members = readSysmlMembers(read(MODEL))
    const text = writeSysml([...members, sysmlLayoutMember(VIEWS)])
    expect(readSysmlMembers(read(text))).toEqual(members)
    expect(readSysmlLayout(read(text))).toEqual(VIEWS)
  })

  it('reads a usage written by hand, `@DiagramLayout`, and skips rows that are not a name and four numbers', () => {
    const text = 'package P {\n    @DiagramLayout { viewName = "V"; boxes = ("A", 1, 2, 3, 4, "B", 1, 2, "C", 5, 6, 7, 8); }\n}\n'
    expect(readSysmlLayout(read(text))).toEqual([
      {
        view: 'V',
        boxes: [
          { element: 'A', x: 1, y: 2, width: 3, height: 4 },
          { element: 'C', x: 5, y: 6, width: 7, height: 8 },
        ],
      },
    ])
  })
})
