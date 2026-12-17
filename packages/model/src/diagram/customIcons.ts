import { DiagramFormatError } from './model'
import { ICON_PART, isSanitisedSvg } from './svgIcon'
import type { IconSetInfo } from './svgIcon'
import type { Workspace } from './workspace'

// Custom icon sets (#104). Whole sets live in a library outside any workspace (a space's on the
// server, the browser's own); a workspace holds only the icons put into it one by one, picked for
// a card or given by an agent, so it never points at anything outside itself. They come in by the
// event `iconsImported` and go, a set at a time, by `iconSetRemoved`. An icon of a set is named
// `<prefix>:<name>`; the names of the app's own icons hold no `:`, so the two never meet. Each
// picture is in the narrow form of `svgIcon.ts`, checked here and never parsed.

/** The most one `iconsImported` may bring, in characters of its pictures. */
export const MAX_ICONS_EVENT = 256 * 1024
/** The most the icons of one workspace may be together, in characters of their pictures. */
export const MAX_WORKSPACE_ICONS = 2 * 1024 * 1024
/** The keys of the app's own sets (`ICON_SETS` in the web app): no custom set takes them as its prefix. */
export const BUILT_IN_ICON_SETS: readonly string[] = ['brands', 'community', 'aws', 'azure', 'gcp', 'k8s', 'cloudflare']
const MAX_PREFIX = 40
const MAX_NAME = 80
const MAX_WORDS = 120

/** What a set is, without its icons: where it is from and under what licence. */
export type IconSetDetails = IconSetInfo

/** A set of icons the workspace holds: its details and the pictures it holds, by name. */
export interface CustomIconSet extends IconSetDetails {
  icons: Record<string, string>
}

/** Whether a name is an icon's: an icon of the app's (`postgresql`), or of a set (`acme:billing`). */
export function isIconName(name: unknown): name is string {
  if (typeof name !== 'string') return false
  const parts = name.split(':')
  return parts.length <= 2 && parts.every((part) => ICON_PART.test(part) && part.length <= MAX_NAME)
}

/** The prefix and name of a custom icon's name; none for an icon of the app's. */
export function splitIconName(name: string): { prefix: string; name: string } | undefined {
  const colon = name.indexOf(':')
  return colon < 0 ? undefined : { prefix: name.slice(0, colon), name: name.slice(colon + 1) }
}

/** A custom icon the workspace holds, with its set; none for one it does not hold or an icon of the app's. */
export function customIcon(ws: Workspace, fullName: string): { set: CustomIconSet; name: string; svg: string } | undefined {
  const parts = splitIconName(fullName)
  const set = parts && ws.iconSets?.find((candidate) => candidate.prefix === parts.prefix)
  const svg = set && Object.hasOwn(set.icons, parts.name) ? set.icons[parts.name] : undefined
  return set && svg !== undefined ? { set, name: parts!.name, svg } : undefined
}

/** Whether a card of this workspace may be given an icon: any of the app's, or a custom one it holds. */
export function mayCarryIcon(ws: Workspace, name: string): boolean {
  return isIconName(name) && (!name.includes(':') || customIcon(ws, name) !== undefined)
}

/** The details as the workspace keeps them: trimmed, the author only where there is one. */
export function tidyIconSetDetails(details: IconSetDetails): IconSetDetails {
  const author = typeof details.author === 'string' ? details.author.trim() : ''
  return { prefix: details.prefix, name: details.name.trim(), licence: details.licence.trim(), ...(author && { author }) }
}

const sameDetails = (a: IconSetDetails, b: IconSetDetails) => a.prefix === b.prefix && a.name === b.name && a.licence === b.licence && a.author === b.author
/** A set in words, for a refusal: "Acme symbols, Own work, by Acme Ltd". */
export const iconSetInWords = (set: IconSetDetails): string => [set.name, set.licence || 'no licence said', ...(set.author ? [`by ${set.author}`] : [])].join(', ')
const sizeOf = (icons: Record<string, string>) => Object.values(icons).reduce((sum, svg) => sum + svg.length, 0)
const heldSize = (ws: Workspace) => (ws.iconSets ?? []).reduce((sum, set) => sum + sizeOf(set.icons), 0)

/** Why a set's details cannot stand, in a sentence; none when they can. */
export function iconSetDetailsProblem(details: unknown): string | undefined {
  if (typeof details !== 'object' || details === null) return 'The icon set is not said in full.'
  const { prefix, name, licence, author } = details as Record<string, unknown>
  if (typeof prefix !== 'string' || typeof name !== 'string' || typeof licence !== 'string' || (author !== undefined && typeof author !== 'string')) {
    return 'The icon set is not said in full.'
  }
  if (!ICON_PART.test(prefix) || prefix.length > MAX_PREFIX) return `"${prefix}" is no prefix of an icon set: lower-case letters, digits and hyphens.`
  if (BUILT_IN_ICON_SETS.includes(prefix)) return `The prefix "${prefix}" is that of one of the app's own sets.`
  if (name.trim() === '') return 'An icon set needs a name.'
  if (name.length > MAX_WORDS || licence.length > MAX_WORDS || (author ?? '').length > MAX_WORDS) return `What the set "${name.trim()}" says of itself is too long.`
  return undefined
}

/** Why an icon cannot stand in a set, in a sentence: its name, or its picture not in the narrow form. */
export function iconProblem(prefix: string, name: string, svg: unknown): string | undefined {
  if (!ICON_PART.test(name) || name.length > MAX_NAME) return `"${name}" is no name of an icon: lower-case letters, digits and hyphens.`
  if (!isSanitisedSvg(svg)) return `The icon ${prefix}:${name} is no cleaned SVG.`
  return undefined
}

/**
 * Why these icons cannot come into the workspace, in a sentence for an error card; none when
 * they can. The reducer asks the same, so an event made by hand does not get past it.
 */
export function iconsImportProblem(ws: Workspace, details: IconSetDetails, icons: Record<string, string>): string | undefined {
  const problem = iconSetDetailsProblem(details)
  if (problem) return problem
  if (typeof icons !== 'object' || icons === null || Array.isArray(icons)) return 'The icons are not said in full.'
  const set = tidyIconSetDetails(details)
  for (const [name, svg] of Object.entries(icons)) {
    const problem = iconProblem(set.prefix, name, svg)
    if (problem) return problem
  }
  const held = ws.iconSets?.find((candidate) => candidate.prefix === set.prefix)
  if (held && !sameDetails(held, set)) return `The workspace holds another set with the prefix "${set.prefix}": ${iconSetInWords(held)}.`
  for (const [name, svg] of Object.entries(icons)) {
    if (held && Object.hasOwn(held.icons, name) && held.icons[name] !== svg) return `The workspace holds another picture under the name ${set.prefix}:${name}.`
  }
  if (sizeOf(icons) > MAX_ICONS_EVENT) return 'These icons are larger than 256 KB together: bring fewer at a time.'
  const brought = Object.entries(icons).filter(([name]) => !held || !Object.hasOwn(held.icons, name))
  if (heldSize(ws) + sizeOf(Object.fromEntries(brought)) > MAX_WORKSPACE_ICONS) return 'The icons of the workspace would be larger than 2 MB together.'
  return undefined
}

/** The workspace with these icons of a set in it (`iconsImported`); as it was when they cannot come, or it holds them all. */
export function importIcons(ws: Workspace, details: IconSetDetails, icons: Record<string, string>): Workspace {
  if (iconsImportProblem(ws, details, icons)) return ws
  const set = tidyIconSetDetails(details)
  const held = ws.iconSets?.find((candidate) => candidate.prefix === set.prefix)
  const brought = Object.entries(icons).filter(([name]) => !held || !Object.hasOwn(held.icons, name))
  if (brought.length === 0) return ws
  const sets = ws.iconSets ?? []
  const changed: CustomIconSet = { ...set, icons: { ...held?.icons, ...Object.fromEntries(brought) } }
  return { ...ws, iconSets: held ? sets.map((candidate) => (candidate === held ? changed : candidate)) : [...sets, changed] }
}

/** The workspace without a set and its icons (`iconSetRemoved`). The cards keep the names, shown as a placeholder. */
export function removeIconSet(ws: Workspace, prefix: string): Workspace {
  const sets = ws.iconSets?.filter((set) => set.prefix !== prefix)
  if (!sets || sets.length === ws.iconSets!.length) return ws
  if (sets.length > 0) return { ...ws, iconSets: sets }
  const { iconSets: _gone, ...rest } = ws
  return rest
}

/** The custom icon sets of a saved workspace, checked as the events check them: a file made by hand does not get past. */
export function validateIconSets(ws: Workspace): void {
  const sets = (ws as { iconSets?: unknown }).iconSets
  if (sets === undefined) return
  if (!Array.isArray(sets)) throw new DiagramFormatError('The icon sets are no list')
  const prefixes = new Set<string>()
  let size = 0
  for (const set of sets as unknown[]) {
    const problem = iconSetDetailsProblem(set)
    if (problem) throw new DiagramFormatError(problem)
    const { prefix, icons } = set as CustomIconSet
    if (prefixes.has(prefix)) throw new DiagramFormatError(`Two icon sets have the prefix "${prefix}"`)
    prefixes.add(prefix)
    if (typeof icons !== 'object' || icons === null || Array.isArray(icons)) throw new DiagramFormatError(`The icon set "${prefix}" has no icons`)
    for (const [name, svg] of Object.entries(icons as Record<string, unknown>)) {
      if (!ICON_PART.test(name) || name.length > MAX_NAME) throw new DiagramFormatError(`"${name}" is no name of an icon`)
      if (!isSanitisedSvg(svg)) throw new DiagramFormatError(`The icon ${prefix}:${name} is no cleaned SVG`)
      size += (svg as string).length
    }
  }
  if (size > MAX_WORKSPACE_ICONS) throw new DiagramFormatError('The icons of the workspace are larger than 2 MB together')
}
