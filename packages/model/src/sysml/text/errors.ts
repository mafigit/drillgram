// Where a SysML v2 text does not read, and why (SysML 2/10). Line and column count from 1, as a
// person counts them; a line ends at "\n", "\r\n" or a lone "\r".

/** Where a text does not read: the line and the column of the first character that does not fit. */
export class SysmlSyntaxError extends Error {
  /** From 1. */
  readonly line: number
  /** From 1, in UTF-16 code units, as an editor counts them. */
  readonly column: number
  /** From 0, into the text. */
  readonly offset: number
  /** The file of a folder the text is (J150), by its path: the line and the column are that file's. */
  readonly file?: string

  constructor(message: string, text: string, offset: number, file?: string) {
    const { line, column } = lineColumn(text, offset)
    super(message)
    this.name = 'SysmlSyntaxError'
    this.line = line
    this.column = column
    this.offset = offset
    if (file !== undefined) this.file = file
  }
}

/** The error as one line for a person: "Line 3, column 10: …"; in a file of a folder "parts/Engine.sysml, line 3, column 10: …". */
export function sysmlProblemText(error: SysmlSyntaxError): string {
  return error.file === undefined ? `Line ${error.line}, column ${error.column}: ${error.message}` : `${error.file}, line ${error.line}, column ${error.column}: ${error.message}`
}

/** The line and the column, both from 1, of an offset into a text. */
export function lineColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1
  let start = 0
  const end = Math.min(offset, text.length)
  for (let i = 0; i < end; i++) {
    const c = text.charCodeAt(i)
    if (c === 10) {
      line++
      start = i + 1
    } else if (c === 13) {
      if (text.charCodeAt(i + 1) === 10) i++
      line++
      start = i + 1
    }
  }
  return { line, column: offset - start + 1 }
}
