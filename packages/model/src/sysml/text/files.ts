import { parseSysml } from './document'
import { SysmlSyntaxError } from './errors'
import { readSysmlDiagram } from './import'
import { sysmlFileOrder } from '../files'
import type { SysmlRead, SysmlReadOptions } from './import'
import type { SysmlSourceFile } from '../model'

// A folder of SysML v2 files read as one model (J150). SysML's packages at the top of each file are
// global, as a tool that reads the folder takes them: a file names what another one says (`private
// import Ports::*;`, `:> Vehicle`). So the files are read as one text, one after the other in the
// order of their paths, and the parser's own resolution finds the names across them; the import
// then keeps that text as one source, whose export writes the files one after the other. Where it
// does not read, the error is the file's own: the first file that does not read alone, with its
// line and column, not the place in the text where reading together stopped (a brace left open
// takes in the files after it and ends in the last one).

/** A file of a folder: its path in the folder (`garage/cars/SportsCar.sysml`) and its text. */
export interface SysmlFile {
  name: string
  text: string
}

/** The files one after the other, in the order of their paths, a line break between two where the first ends without one; and where each starts. */
export function joinSysmlFiles(files: readonly SysmlFile[]): { text: string; files: SysmlSourceFile[] } {
  let text = ''
  const placed: SysmlSourceFile[] = []
  for (const file of [...files].sort((a, b) => sysmlFileOrder(a.name, b.name))) {
    if (text !== '' && !/[\r\n]$/.test(text)) text += '\n'
    placed.push({ name: file.name, start: text.length })
    text += file.text
  }
  return { text, files: placed }
}

/**
 * Reads the files of a folder as one SysML v2 model, for the import: what `readSysmlDiagram` reads
 * of the files one after the other, with the files on the source (`SysmlSource.files`). Throws
 * `SysmlSyntaxError` with the file (`file`) and its own line and column where one does not read;
 * then nothing is read.
 */
export function readSysmlFiles(files: readonly SysmlFile[], options: SysmlReadOptions = {}): SysmlRead {
  if (files.length === 0) throw new Error('There is no .sysml file to import.')
  const joined = joinSysmlFiles(files)
  let read: SysmlRead
  try {
    read = readSysmlDiagram(joined.text, options)
  } catch (error) {
    throw error instanceof SysmlSyntaxError ? blamed(error, files, joined.files) : error
  }
  read.diagram.sysmlSource = { ...read.diagram.sysmlSource!, files: joined.files }
  return read
}

/** The error of the first file, in the order read, that does not read alone; else the place where the text together stopped, in the file it lies in. */
function blamed(error: SysmlSyntaxError, files: readonly SysmlFile[], placed: readonly SysmlSourceFile[]): SysmlSyntaxError {
  const byName = new Map(files.map((file) => [file.name, file]))
  for (const { name } of placed) {
    const file = byName.get(name)!
    try {
      parseSysml(file.text)
    } catch (own) {
      if (own instanceof SysmlSyntaxError) return new SysmlSyntaxError(own.message, file.text, own.offset, name)
      throw own
    }
  }
  const at = [...placed].reverse().find((file) => file.start <= error.offset) ?? placed[0]!
  return new SysmlSyntaxError(error.message, byName.get(at.name)!.text, error.offset - at.start, at.name)
}
