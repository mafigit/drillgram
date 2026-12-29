import { COLUMN_KEYS } from '@drillgram/model'
import type { ColumnKey } from '@drillgram/model'
import { COLUMN_TYPES, KEY_SIGN, columnsFromText } from '../components/canvas/columns'
import type { ColumnRow } from '../components/canvas/columns'

// What the form of a table offers for its columns and makes of lines pasted into it (J56). The core
// says the same (`session_editor`, packages/core/src/session/column_menu.rs), for the native apps.

/** What stands for no key. */
const NO_KEY = '–'

/** A row's keys to pick from, none first, each by its sign; the types its field offers beside any typed. */
export const columnsMenu = (): { keys: { key: ColumnKey | ''; sign: string }[]; types: readonly string[] } => ({
  keys: [{ key: '', sign: NO_KEY }, ...COLUMN_KEYS.map((key) => ({ key, sign: KEY_SIGN[key] }))],
  types: COLUMN_TYPES,
})

/**
 * Several lines pasted into the name of the row `at`: each a column, in place of that row where it has no
 * name and no type, else after it. The rows then, and the one whose name gets the cursor: the last pasted.
 * `null` for one line, or lines that hold no column: the field takes the text itself.
 */
export function columnsPasted({ text, at, columns }: { text: string; at: number; columns: readonly ColumnRow[] }): { columns: ColumnRow[]; focus: number } | null {
  if (!/[\r\n]/.test(text.trim())) return null
  const pasted = columnsFromText(text)
  if (pasted.length === 0) return null
  const { name, type } = columns[at]!
  const from = name === '' && type === '' ? at : at + 1
  return { columns: [...columns.slice(0, from), ...pasted, ...columns.slice(at + 1)], focus: from + pasted.length - 1 }
}
