// The columns of a table in its form (J56): the core's answers `columns` and `columnsPasted` of
// `session_editor` against what the web's form offers and does (apps/web session/columnMenu.ts,
// which ColumnsField.vue asks), as JSON text: the keys and types offered, lines pasted by seed as
// databases and people write them, and what of the rows the tool `add_box` takes against the
// model's own reading of them (#119, #105).
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { ROOT_VIEW_ID, addObject, emptyWorkspace } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ColumnRow } from '../../../../apps/web/src/components/canvas/columns'
import { columnsMenu, columnsPasted } from '../../../../apps/web/src/session/columnMenu'
import { loadCore } from '../index'
import type { Core } from '../index'
import { seeded } from './byName'
import type { Random } from './byName'

let core: Core
let handle: number

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  handle = core.sessions.open({}) as number
  return () => core.sessions.free(handle)
})

const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!

/** What JavaScript counts as space, or does not, and where its `.` ends a line. */
const SPACES = [' ', ' ', ' ', ' ', '  ', '\t', '\u00a0', '\ufeff', '\u2003', '\r', '\v', '\u2028', '\u200b', '\u0085', ''] as const
const NAMES = ['id', 'customer_id', '"order id"', '`status`', '[Group]', '"a"b', '"open', '""', '[]', 'Größe', 'pk', 'index', 'indexed', 'key', 'keyed', 'unique', 'unique_id', 'check', 'constraint', 'constraints', 'create', 'primary', 'foreign', 'references', '名前', '(x', ')', ':', 'a:b', '"x:y"', '😀', '-- note'] as const
const TYPES = ['uuid', 'UUID', 'numeric(10, 2)', 'varchar(80)', 'timestamp with time zone', 'text[]', 'int unsigned', 'nullable', 'defaulted', 'enum(\'a\',\'b\')', 'pkey', 'Unique', ''] as const
const AFTER = [
  'PRIMARY KEY', 'primary\tkey', 'primary', 'pk', 'PK', 'pK,', 'REFERENCES shops(id)', 'references', 'Foreign  Key', 'fk', 'UNIQUE', 'uq', 'uqé', 'pk_1', 'not null', 'NOT\u00a0NULL', 'notnull', 'null', 'default 1',
  "DEFAULT 'x' UNIQUE", 'check (a > 0)', 'generated always as identity', 'auto_increment', 'AUTOINCREMENT', 'collate "C"', 'uni\u017fque', 'p\u212a', 'comment \'pk\'',
] as const
const LINES = [
  'CREATE TABLE orders (', 'create  table', 'create tables', 'createtable x', '(', ');', ')', 'CONSTRAINT positive CHECK (total > 0),', 'PRIMARY KEY (id)', 'primary key', 'FOREIGN KEY(shop_id) REFERENCES shops(id)', 'UNIQUE (a, b)', 'unique int',
  'check(a)', 'INDEX by_name (name)', 'index_no int', 'KEY by_name (name)', 'key', '', '  ', ',', ';;', ',id int', ': int',
] as const

/** A line as somebody writes one: most a column, some none, some letters thrown together. */
function line(random: Random): string {
  const space = () => pick(random, SPACES)
  const roll = random()
  if (roll < 0.2) return `${space()}${pick(random, LINES)}${space()}`
  if (roll < 0.3) return Array.from({ length: Math.floor(random() * 12) }, () => pick(random, ['"', '`', '[', ']', ':', ' ', '(', ')', ',', ';', 'a', 'pk', 'key', 'unique', 'primary', '\r', '\u2029', 'É'])).join('')
  const after = Array.from({ length: Math.floor(random() * 3) }, () => `${space()}${pick(random, AFTER)}`).join('')
  return `${space()}${pick(random, NAMES)}${space()}${random() < 0.2 ? ':' : ''}${space()}${pick(random, TYPES)}${after}${pick(random, ['', '', ',', ' ,', ';', ',; ,'])}${space()}`
}

const text = (random: Random): string => Array.from({ length: 1 + Math.floor(random() * 5) }, () => line(random)).join(pick(random, ['\n', '\n', '\r\n', '\r']))

const rows = (random: Random): ColumnRow[] =>
  Array.from({ length: 1 + Math.floor(random() * 4) }, () => ({ name: pick(random, ['', '', 'id', ' ', ' id ', '\ufefftotal']), type: pick(random, ['', '', 'int', ' ', ' text\t']), key: pick(random, ['', '', 'primary', 'foreign', 'unique'] as const) }))

/** Half of what ran on 2026-12-29 (COLUMN_COUNTS=<file> writes it there). */
const FLOORS = { pasted: 1750, left: 1240, columns: 4100, primary: 420, foreign: 290, unique: 370, typed: 3300, untyped: 770, inPlace: 220 }

describe('the columns of a table in its form (J56, #119)', () => {
  it('offers the keys and the types the web offers', () => {
    expect(JSON.stringify(core.sessions.columnsOffered(handle))).toBe(JSON.stringify(columnsMenu()))
  })

  it('makes of pasted lines the columns the web makes of them, where the web puts them', () => {
    const random = seeded(56)
    const counts = { pasted: 0, left: 0, columns: 0, primary: 0, foreign: 0, unique: 0, typed: 0, untyped: 0, inPlace: 0 }
    for (let run = 0; run < 6000; run++) {
      const columns = rows(random)
      const asked = { text: text(random), at: Math.floor(random() * columns.length), columns }
      const theirs = columnsPasted(asked)
      const ours = core.sessions.columnsPasted(handle, asked)
      if (JSON.stringify(ours) !== JSON.stringify(theirs)) expect(ours, `run ${run}: ${JSON.stringify(asked)}`).toEqual(theirs)
      if (theirs === null) {
        counts.left++
        continue
      }
      counts.pasted++
      const made = theirs.columns.length - columns.length
      const inPlace = columns[asked.at]!.name === '' && columns[asked.at]!.type === ''
      if (inPlace) counts.inPlace++
      for (const { type, key } of theirs.columns.slice(theirs.focus - made + (inPlace ? 0 : 1), theirs.focus + 1)) {
        counts.columns++
        if (key !== '') counts[key]++
        counts[type === '' ? 'untyped' : 'typed']++
      }
    }
    if (process.env['COLUMN_COUNTS']) writeFileSync(process.env['COLUMN_COUNTS'], JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThan(floor)
  })

  it('refuses a paste into a row that is not there', () => {
    expect(core.sessions.columnsPasted(handle, { text: 'a\nb', at: 1, columns: [{ name: '', type: '', key: '' }] })).toEqual({ refused: 'The form has no row 1.' })
  })

  it('takes of the rows what the web saves of them, as the tool add_box takes it', () => {
    const random = seeded(560)
    let empty = 0
    for (let run = 0; run < 150; run++) {
      const columns = rows(random)
      const offered = core.sessions.columnsOffered(handle, { columns })
      if (!('take' in offered)) throw new Error(JSON.stringify(offered))
      const saved = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'orders', { shape: 'table', columns })
      const said = core.sessions.tool(handle, 'add_box', { name: 'orders', kind: 'box', shape: 'table', columns: offered.take }, { at: '2026-12-29T00:00:00.000Z' })
      if (!('answer' in said)) throw new Error(JSON.stringify(said))
      const ours = (core.sessions.shown(handle).workspace as Workspace).model.objects.at(-1)!
      const theirs = saved.model.objects.at(-1)!
      expect(JSON.stringify(ours.columns), JSON.stringify(columns)).toBe(JSON.stringify(theirs.columns))
      expect(offered.take).toEqual(theirs.columns ?? [])
      if (theirs.columns === undefined) empty++
    }
    expect(empty).toBeGreaterThan(10)
  })
})
