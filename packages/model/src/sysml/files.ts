// The files of a folder that hold a SysML v2 model (J150): which of them are read, and in which
// order. Here, apart from the parser (`sysml/text/files.ts` reads them), so that the page can
// say which files it will read without loading it (J72).

/** Whether a file of a folder, by its path, is a SysML v2 file the import reads: a `.sysml` one, in no hidden folder and not hidden itself. */
export function isSysmlFileName(path: string): boolean {
  return /\.sysml$/i.test(path) && !path.split('/').some((part) => part.startsWith('.'))
}

/** The order the files of a folder are read in: by their paths, character by character, the same in every browser and locale. */
export function sysmlFileOrder(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
