import { describe, expect, it } from 'vitest'
import type { ColumnRow } from '../../components/canvas/columns'
import { columnsMenu, columnsPasted } from '../columnMenu'

const row = (name: string, type = '', key: ColumnRow['key'] = ''): ColumnRow => ({ name, type, key })

describe('what the form of a table offers and takes from a paste (J56)', () => {
  it('offers no key first, then each by its sign, and the usual types', () => {
    const { keys, types } = columnsMenu()
    expect(keys).toEqual([{ key: '', sign: '–' }, { key: 'primary', sign: 'PK' }, { key: 'foreign', sign: 'FK' }, { key: 'unique', sign: 'UQ' }])
    expect(types.slice(0, 3)).toEqual(['uuid', 'int', 'bigint'])
  })

  it('puts the lines pasted into an empty row in its place, and the cursor in the last of them', () => {
    const columns = [row('id', 'uuid', 'primary'), row(''), row('total')]
    expect(columnsPasted({ text: 'a int\nb text unique\n', at: 1, columns })).toEqual({
      columns: [row('id', 'uuid', 'primary'), row('a', 'int'), row('b', 'text', 'unique'), row('total')],
      focus: 2,
    })
    expect(columns).toHaveLength(3)
  })

  it('puts them after a row that has a name or a type', () => {
    expect(columnsPasted({ text: 'a\nb', at: 0, columns: [row('id')] })).toEqual({ columns: [row('id'), row('a'), row('b')], focus: 2 })
    expect(columnsPasted({ text: 'a\nb', at: 0, columns: [row('', 'int')] })).toEqual({ columns: [row('', 'int'), row('a'), row('b')], focus: 2 })
    // A key alone is nothing said of a column: the row goes.
    expect(columnsPasted({ text: 'a\nb', at: 0, columns: [row('', '', 'unique')] })).toEqual({ columns: [row('a'), row('b')], focus: 1 })
  })

  it('leaves one line, and lines that hold no column, to the field', () => {
    for (const text of ['', 'id uuid pk', '\n id uuid pk \r\n', 'CREATE TABLE orders (\n);', '\n\n']) expect(columnsPasted({ text, at: 0, columns: [row('')] })).toBeNull()
    expect(columnsPasted({ text: 'CREATE TABLE orders (\n  id uuid PRIMARY KEY\n);', at: 0, columns: [row('')] })).toEqual({ columns: [row('id', 'uuid', 'primary')], focus: 0 })
  })
})
