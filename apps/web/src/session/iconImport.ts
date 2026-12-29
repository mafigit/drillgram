import { MAX_ICONS_EVENT, iconPrefixOf, iconSetDetailsProblem, iconsImportProblem } from '@drillgram/model'
import type { IconSetDetails, Workspace } from '@drillgram/model'
import { readIconFiles } from '../lib/iconFiles'
import type { IconFile, ReadIcons } from '../lib/iconFiles'
import { customKey } from './iconMenu'

// "Import icons…" (J183, #104): what came of the files chosen, the set they come in as, what is wrong
// with it, and the words of its dialog. The web puts a set into a library, a native app straight into
// the workspace; the core says the latter (`session_editor`, packages/core/src/session/icon_import.rs).

/** The set as it stands in the fields. */
export interface IconSetForm {
  name: string
  /** Made of the name until it is typed (`prefixTyped`). */
  prefix: string
  prefixTyped: boolean
  licence: string
  author: string
}

export const EMPTY_SET: IconSetForm = { name: '', prefix: '', prefixTyped: false, licence: '', author: '' }

/** Licences to choose from; a set's own, read from its file, joins them. */
const LICENCES = ['Own work', 'MIT', 'Apache-2.0', 'ISC', 'BSD-3-Clause', 'CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0']
/** How many of the icons read are named. */
const NAMED = 12
/** The most icons one call of `import_icons` takes. */
const MAX_ICONS_CALL = 1000

/** The fields once files are read: what a set says of itself takes the place of what was there. */
export const setOfFiles = (read: ReadIcons, form: IconSetForm): IconSetForm =>
  'details' in read && read.details ? { name: read.details.name, prefix: read.details.prefix, prefixTyped: true, licence: read.details.licence, author: read.details.author ?? '' } : form

/** What came of the files, in a sentence. */
function readyWords(read: ReadIcons, names: readonly string[]): string {
  if ('refused' in read) return read.refused
  const count = names.length
  if (count === 0) return 'No icon is ready.'
  const more = count > NAMED ? ` and ${count - NAMED} more` : ''
  return `${count === 1 ? '1 icon is' : `${count.toLocaleString('en')} icons are`} ready: ${names.slice(0, NAMED).join(', ')}${more}.`
}

/** The words of the dialog; what stands between backticks is code. `where` they go, in words. */
const wordsOf = (where: string, prefix: string) => ({
  title: 'Import icons',
  about: `SVG files, one icon each, or an Iconify set (\`@iconify-json/…\`). They go ${where}`,
  files: 'SVG files or an Iconify set',
  reading: 'Reading and cleaning…',
  skipped: 'Left out',
  name: 'Name of the set',
  prefix: 'Prefix',
  licence: 'Licence',
  licences: 'Choose its licence',
  author: 'Author',
  authorHint: 'Where known',
  cleaned:
    'Icons are cleaned before they come in: whatever could run or load from elsewhere is left out. A licence that allows no changes (such as CC BY-ND) does not allow passing cleaned icons on. '
    + `Each icon is named \`${prefix || 'prefix'}:name\`.`,
  cancel: 'Cancel',
  import: 'Import',
})

export interface IconImport {
  form: IconSetForm
  /** What came of the files; none before any is chosen. */
  ready?: string
  skipped: { name: string; reason: string }[]
  licences: string[]
  /** What is wrong with the set, said at the fields once they are filled. */
  problem?: string
  /** The set as it comes in, once it can. */
  set?: IconSetDetails
  words: ReturnType<typeof wordsOf>
}

/**
 * What the dialog says and allows. `refused`: why the place they go to does not take this set, in a
 * sentence; `where`: that place, after "They go".
 */
export function iconImport(read: ReadIcons | undefined, typed: IconSetForm, where: string, refused: (set: IconSetDetails, icons: Record<string, string>) => string | undefined): IconImport {
  const form = typed.prefixTyped ? typed : { ...typed, prefix: iconPrefixOf(typed.name) ?? '' }
  const icons = read && 'icons' in read ? read.icons : {}
  const names = Object.keys(icons).sort()
  const [name, author] = [form.name.trim(), form.author.trim()]
  const filled = name !== '' && form.prefix !== '' && form.licence !== ''
  const set = { prefix: form.prefix, name, licence: form.licence, ...(author && { author }) }
  const problem = filled ? (iconSetDetailsProblem(set) ?? refused(set, icons)) : undefined
  return {
    form,
    ...(read && { ready: readyWords(read, names) }),
    skipped: read && 'skipped' in read ? read.skipped : [],
    licences: form.licence && !LICENCES.includes(form.licence) ? [...LICENCES, form.licence] : LICENCES,
    ...(problem !== undefined && { problem }),
    ...(filled && problem === undefined && names.length > 0 && { set }),
    words: wordsOf(where, form.prefix),
  }
}

/** The same for a native app, whose icons go into the workspace: with what `import_icons` takes, and the tab of the picker that shows them then. */
export interface WorkspaceIconImport extends Omit<IconImport, 'set'> {
  take?: { set: IconSetDetails; icons?: { name: string; svg: string }[]; iconify?: string }
  tab?: string
}

/** `chosen`: the files were chosen just now, so that what a set says of itself fills the fields. */
export function workspaceIconImport(ws: Workspace, files: readonly IconFile[], typed: IconSetForm = EMPTY_SET, chosen = false): WorkspaceIconImport {
  const read = files.length > 0 ? readIconFiles(files) : undefined
  // An Iconify set goes as it is: its icons keep their names.
  const iconify = read && 'details' in read && read.details ? files[0]!.text : undefined
  const refused = (set: IconSetDetails, icons: Record<string, string>) =>
    iconsImportProblem(ws, set, icons)
    ?? (iconify !== undefined && iconify.length > MAX_ICONS_EVENT ? 'This set is larger than 256 KB: choose a smaller one.' : undefined)
    ?? (iconify === undefined && Object.keys(icons).length > MAX_ICONS_CALL ? 'These are more than 1,000 icons: bring fewer at a time.' : undefined)
  const { set, words, ...said } = iconImport(read, read && chosen ? setOfFiles(read, typed) : typed, 'into the workspace, as a set.', refused)
  const icons = read && 'icons' in read ? read.icons : {}
  return {
    ...said,
    ...(set && {
      take: { set, ...(iconify === undefined ? { icons: Object.entries(icons).map(([name, svg]) => ({ name, svg })) } : { iconify }) },
      tab: customKey(set.prefix),
    }),
    words,
  }
}
