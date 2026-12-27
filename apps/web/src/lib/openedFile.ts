// A file opened in the import dialog (components/ImportMenu.vue): its text goes into the field, where it
// can be read and mended, unless it is long. A field lays all of its text out at once on the page's thread,
// however little of it shows, and nothing answers meanwhile (docs/agents/design.md, J197): a drawing of 18 MB,
// one line of it an image, took WebKit 25 s.

/**
 * The longest text, in characters, that is put into the field for a file. Measured 2026-12-27, one line without
 * a space, until the next frame, in WebKit: 34 ms for 50,000 characters, 61 for 100,000, 1.4 s for 2,000,000
 * and 26 s for 18,000,000. The page may stand still for about 50 ms. What is typed or pasted has no limit.
 */
export const LONGEST_SHOWN = 50_000

/** A file whose text is too long for the field: the dialog names it in its place. */
export interface OpenedFile {
  name: string
  /** Its size in words, as "18 MB". */
  size: string
  text: string
}

/** A size of a file in words: whole kilobytes, or megabytes with a decimal where it says something. */
export const sizeInWords = (bytes: number): string => (bytes < 999_500 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${Math.round(bytes / 100_000) / 10} MB`)

/** The file to name in place of the field, where the text read from it is too long to be put there. */
export function tooLongToShow(file: File, text: string): OpenedFile | undefined {
  return text.length > LONGEST_SHOWN ? { name: file.name, size: sizeInWords(file.size), text } : undefined
}

/**
 * What a reader said of a file that is named in place of the field, with the file before the line, as of a
 * file of a folder (J150): "robots.sysml, line 3, column 19: …". There is no text here for the cursor to show the place in.
 */
export const saidOfFile = (name: string, said: string): string => said.replace(/^Line (?=\d)/, () => `${name}, line `)
