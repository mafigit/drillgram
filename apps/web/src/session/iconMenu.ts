import type { TechIcon } from '../composables/useTechIcons'
import type { CatalogueSet, IconPlace } from '../lib/iconPick'

// What the icon picker of a card offers (J36, J76, #104): the tabs of the sets, what a search finds
// and in which order, how much of it is shown, and its words. The core says the same
// (`session_editor`, packages/core/src/session/icon_menu.rs), for the native apps.

/** The sets of the app's own icons, in the order of their tabs. */
export const ICON_SETS: Record<string, string> = {
  brands: 'Brands and tools',
  community: 'Community',
  aws: 'AWS',
  azure: 'Azure',
  gcp: 'Google Cloud',
  k8s: 'Kubernetes',
  cloudflare: 'Cloudflare',
}

/** How many icons are listed at most: the search narrows the rest down. */
export const ICONS_SHOWN = 72

/** An icon as the picker lists it, the app's or of a custom set. */
export interface IconEntry {
  name: string
  /** What it is called: its title, or a custom icon's whole name. */
  title: string
  /** The key of its tab. */
  set: string
  /** Its name under it, with the set's name left out where the set is chosen. */
  short: string
  /** Its whole name, set and licence, said under the pointer. */
  said: string
  custom: boolean
}

/** The key of a custom set's tab. */
export const customKey = (prefix: string) => `custom:${prefix}`

/** A custom set in words: its name, licence and author. */
export function setWords(one: { name: string; licence: string; author?: string }): string {
  return [one.name, one.licence || 'no licence said', ...(one.author ? [`by ${one.author}`] : [])].join(' · ')
}

/** Every icon there is, the app's then the custom sets', each named as it is with this tab chosen. */
export function iconEntries(icons: Iterable<Pick<TechIcon, 'name' | 'title' | 'set' | 'licence'>>, sets: readonly CatalogueSet[], chosen?: string): IconEntry[] {
  const builtIn = [...icons].map((icon) => {
    const prefix = `${ICON_SETS[icon.set] ?? ''} `
    // With one set chosen, without the set's name in front of it: the room under an icon is short.
    const short = chosen === icon.set && prefix !== ' ' && icon.title.startsWith(prefix) && icon.title.length > prefix.length ? icon.title.slice(prefix.length) : icon.title
    return { name: icon.name, title: icon.title, set: icon.set, short, said: `${icon.title} · ${ICON_SETS[icon.set] ?? icon.set} · ${icon.licence}`, custom: false }
  })
  const custom = sets.flatMap((one) =>
    one.names.map((name) => {
      const whole = `${one.prefix}:${name}`
      return { name: whole, title: whole, set: customKey(one.prefix), short: name, said: `${whole} · ${setWords(one)}`, custom: true }
    }),
  )
  return [...builtIn, ...custom]
}

/** What a search finds in a tab, and the first of it: what is attached, then names that start with what was typed. */
export function iconsFound(entries: readonly IconEntry[], attached: readonly string[], text: string, chosen?: string): { count: number; icons: IconEntry[] } {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const fits = entries.filter((icon) => (chosen === undefined || icon.set === chosen) && words.every((word) => icon.title.toLowerCase().includes(word) || icon.name.includes(word)))
  const first = text.trim().toLowerCase()
  const rank = (icon: IconEntry) => (attached.includes(icon.name) ? 0 : 2) + (first && icon.short.toLowerCase().startsWith(first) ? 0 : 1)
  return { count: fits.length, icons: fits.sort((a, b) => rank(a) - rank(b)).slice(0, ICONS_SHOWN) }
}

/** The icons a card has once this one is pressed: a card carries one, and pressed again it goes. */
export const iconsPressed = (attached: readonly string[], name: string): string[] => (attached.includes(name) ? attached.filter((icon) => icon !== name) : [name])

/** The tabs: all, the app's own sets, the custom ones. The first has no key. */
export const iconTabs = (sets: readonly CatalogueSet[]): { set?: string; name: string }[] => [
  { name: 'All' },
  ...Object.entries(ICON_SETS).map(([set, name]) => ({ set, name })),
  ...sets.map((one) => ({ set: customKey(one.prefix), name: one.name })),
]

/** What is said under a list that does not show all it found. */
export const moreIcons = (count: number): string | undefined => (count > ICONS_SHOWN ? `${ICONS_SHOWN} of ${count} shown. Type more to narrow them down.` : undefined)

export const ICON_WORDS = {
  title: 'Icons',
  search: 'Find an icon',
  hint: 'Find an icon: PostgreSQL, S3, Cloudflare…',
  sets: 'Icon set',
  import: 'Import icons…',
  loading: 'Loading the icons…',
  none: 'No icon found.',
  remove: {
    workspace: 'Remove from the workspace',
    browser: 'Remove from this browser',
    space: 'Remove from the space',
  } satisfies Record<IconPlace, string>,
  licences:
    "Icons from theSVG and, for its products, from Cloudflare's documentation; shown unchanged, each under its own licence (point at an icon to see it). AWS icons: CC BY-ND 2.0. Cloudflare icons: CC BY 4.0, © Cloudflare, Inc. Names and logos are trademarks of their owners. Imported sets: each under the licence it says.",
}

/** The whole answer for a card and what is typed, as the native apps have it from the core. */
export interface IconMenu {
  tabs: { set?: string; name: string }[]
  /** The tab shown; none: all. A custom set that is there no more is none. */
  set?: string
  /** The custom set shown: whose it is, and where it can be taken out of. */
  chosen?: { prefix: string; says: string; places: IconPlace[] }
  /** How many were found; the first of them are `icons`. */
  count: number
  /** `attached`: the card has it; `to`: the icons the card has once it is pressed (`set_box_icons`). */
  icons: (IconEntry & { attached: boolean; to: string[] })[]
  more?: string
  words: typeof ICON_WORDS
}

export function iconMenu(icons: Iterable<Pick<TechIcon, 'name' | 'title' | 'set' | 'licence'>>, sets: readonly CatalogueSet[], attached: readonly string[], text: string, asked?: string): IconMenu {
  const chosen = sets.find((one) => customKey(one.prefix) === asked)
  const set = asked?.startsWith('custom:') && !chosen ? undefined : asked
  const { count, icons: found } = iconsFound(iconEntries(icons, sets, set), attached, text, set)
  const more = moreIcons(count)
  return {
    tabs: iconTabs(sets),
    ...(set !== undefined && { set }),
    ...(chosen && { chosen: { prefix: chosen.prefix, says: setWords(chosen), places: chosen.places } }),
    count,
    icons: found.map((icon) => ({ ...icon, attached: attached.includes(icon.name), to: iconsPressed(attached, icon.name) })),
    ...(more !== undefined && { more }),
    words: ICON_WORDS,
  }
}
