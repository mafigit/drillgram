// A text too long to show in the import's field (`import_rule`'s `shown`, `fieldAtMost` and `named`, J197),
// against what the web's dialog goes by (apps/web lib/openedFile.ts): the longest text put into the field, a
// file or a paste named in its place with its size, and a line it does not read said by that name; and why
// SysML v2 did not come in from such a text (lib/pastedKind.ts, as ImportMenu.vue asks it). The words above
// the name stand in ImportMenu.vue's template: written out here.
import { readFile } from 'node:fs/promises'
import fc from 'fast-check'
import { beforeAll, describe, expect, it } from 'vitest'
import { LONGEST_SHOWN, pastedTooLongToShow, saidOfFile, sizeInWords, tooLongToShow } from '../../../../apps/web/src/lib/openedFile'
import { isSysmlText, sysmlRefused } from '../../../../apps/web/src/lib/pastedKind'
import { loadCore } from '../index'
import type { Core } from '../index'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const FILE = 'This file is read whole. Its text is too long to show here:'
const PASTE = 'This text is read whole. It is too long to show here:'

/** What the core names in place of the field, as the web's OpenedFile has it; none where the text goes into the field. */
function coreNamed(text: string, file?: { name: string; bytes: number }) {
  const shown = core.imports.shown(text, file)
  if ('field' in shown) return undefined
  return { name: shown.named.name, size: shown.named.size, text, ...(file ? {} : { pasted: true as const }) }
}

/** A file as the dialog is given it: its name and its bytes on disk. */
const fileOf = (name: string, bytes: number) => ({ name, size: bytes }) as File

/** Texts about the longest shown, in characters of one and two UTF-16 units. */
const aroundTheLongest = fc.tuple(fc.integer({ min: -3, max: 3 }), fc.integer({ min: 0, max: 4 }), fc.constantFrom('x', 'é', '😀', '\n')).map(([off, pairs, filler]) => {
  const text = `${'😀'.repeat(pairs)}${filler.repeat(LONGEST_SHOWN)}`.slice(0, LONGEST_SHOWN + off)
  return text.replace(/\p{Surrogate}$/u, 'x')
})

describe('a text too long to show (J197)', () => {
  it('goes into the field up to the web’s longest, in UTF-16 units', () => {
    expect(core.imports.fieldAtMost()).toBe(LONGEST_SHOWN)
    fc.assert(
      fc.property(aroundTheLongest, (text) => {
        expect(coreNamed(text)).toEqual(pastedTooLongToShow(text))
      }),
    )
  })

  it('names a paste as the web does, by its UTF-16 units, above the web’s words', () => {
    for (const text of ['x'.repeat(50_001), '😀'.repeat(30_000), 'a\n'.repeat(400_000)]) {
      expect(coreNamed(text)).toEqual(pastedTooLongToShow(text))
      expect(core.imports.shown(text)).toMatchObject({ named: { says: PASTE, list: 'Text' } })
    }
  })

  it('names a file as the web does, by its bytes on disk, and measures it by its text', () => {
    fc.assert(
      fc.property(aroundTheLongest, fc.integer({ min: 1, max: 4_000_000_000 }), fc.constantFrom('plan.excalidraw', 'shop.puml', 'robots.sysml', 'a b.drawio.png'), (text, bytes, name) => {
        expect(coreNamed(text, { name, bytes })).toEqual(tooLongToShow(fileOf(name, bytes), text))
      }),
    )
    expect(core.imports.shown('x'.repeat(60_000), { name: 'plan.excalidraw', bytes: 18_000_000 })).toEqual({ named: { says: FILE, list: 'File', name: 'plan.excalidraw', size: '18 MB' } })
  })

  it('says a size as the web does: whole KB, at least 1, then MB with one decimal and no ".0"', () => {
    const sized = (bytes: number) => coreNamed('x'.repeat(LONGEST_SHOWN + 1), { name: 'a', bytes })?.size
    for (const bytes of [1, 499, 500, 1_499, 1_500, 60_033, 999_499, 999_500, 1_000_000, 1_049_999, 1_050_000, 1_200_000, 4_194_304, 18_000_000]) {
      expect(sized(bytes), `${bytes} bytes`).toBe(sizeInWords(bytes))
    }
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4_000_000_000 }), (bytes) => {
        expect(sized(bytes)).toBe(sizeInWords(bytes))
      }),
    )
  })

  /** What readers say: with a line first, and without. */
  const said = fc.oneof(
    fc.tuple(fc.nat(9999), fc.string()).map(([line, words]) => `Line ${line}: ${words}`),
    fc.tuple(fc.nat(9999), fc.nat(999), fc.string()).map(([line, column, words]) => `Line ${line}, column ${column}: ${words}`),
    fc.string().filter((words) => !/\p{Surrogate}/u.test(words)),
    fc.constantFrom('Lines are not drawn here.', 'Line one: no number', 'This PNG holds no draw.io diagram.'),
  )

  it('says the name before a line a named text does not read, as the web does', () => {
    fc.assert(
      fc.property(said, fc.constantFrom('shop.puml', 'Pasted text', 'robots.sysml'), (words, name) => {
        fc.pre(!/\p{Surrogate}/u.test(words))
        expect(core.imports.named(words, name)).toBe(saidOfFile(name, words))
      }),
    )
  })

  it('says why SysML v2 did not come in from a named text as the dialog does', () => {
    const texts = ['package Robots {\n  part arm : Arm [;\n}\n', 'Hello world, this is my robot.', 'part def Arm;', '']
    const line = "Line 3, column 19: Expected an expression, found ';'."
    for (const text of texts) {
      // A paste: the text is said by its name, and it is the text to mend.
      expect(core.imports.sysmlRefused(line, text, 'Pasted text'), `pasted ${text}`).toBe(sysmlRefused(saidOfFile('Pasted text', line), text))
      // A file: the reader names it; its text tells whether it starts SysML, and the file is to be mended.
      const ofFile = saidOfFile('robots.sysml', line)
      expect(core.imports.sysmlRefused(ofFile, text, undefined, true), `file ${text}`).toBe(sysmlRefused(ofFile, isSysmlText(text) ? undefined : text))
    }
  })
})
