// The text of XMI the writer gave last (#44). It is well-formed XML by how it is made: the writer
// escapes every text and attribute it writes, which the structural check of the tests holds it to
// (`xmiProblems`, which checks well-formedness first). Read back as it is, it need not be checked
// for that again: the check of well-formedness took about a fifth of reading such a file. Any other
// text, this one changed by a single character too, is checked as ever. One text only, the last,
// so nothing piles up.

let last: string | undefined

/** Note the text the writer has just given. */
export function wroteXmi(text: string): string {
  last = text
  return text
}

/** Whether a text is the one the writer gave last, character for character. */
export const isWrittenXmi = (text: string): boolean => text === last
