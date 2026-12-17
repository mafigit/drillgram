import { iconNameOfFile, readIconify, sanitiseSvg } from '@drillgram/model'
import type { IconSetInfo } from '@drillgram/model'

// The files somebody chooses to import as icons (#104): SVG files, one icon each, named by the
// file; or one set in Iconify's JSON form, which says its own name, licence and author. Each
// picture is sanitised (svgIcon.ts). Long work for a large set: done in a worker
// (`workers/icons.worker.ts`), asked through `readIconsInBackground`.

export interface IconFile {
  name: string
  text: string
}

/** What came of the files: the icons by name, what was left out and why, and a set's own details. */
export type ReadIcons = { icons: Record<string, string>; skipped: { name: string; reason: string }[]; details?: IconSetInfo } | { refused: string }

const ONE_KIND = 'Choose SVG files, or one Iconify set alone.'

export function readIconFiles(files: readonly IconFile[]): ReadIcons {
  const sets = files.filter((file) => /\.json$/i.test(file.name))
  if (files.length === 0 || (sets.length > 0 && files.length > 1)) return { refused: ONE_KIND }
  if (sets.length === 1) {
    const file = sets[0]!
    let json: unknown
    try {
      json = JSON.parse(file.text)
    } catch {
      json = undefined
    }
    const read = readIconify(json)
    return 'refused' in read ? { refused: `${file.name}: ${read.refused}` } : read
  }
  const named = new Map<string, IconFile[]>()
  const skipped: { name: string; reason: string }[] = []
  for (const file of files) {
    const name = iconNameOfFile(file.name)
    if (name === undefined) skipped.push({ name: file.name, reason: 'Its name has no letters or digits to name an icon by.' })
    else named.set(name, [...(named.get(name) ?? []), file])
  }
  const icons: Record<string, string> = {}
  for (const [name, same] of named) {
    if (same.length > 1) {
      for (const file of same) skipped.push({ name: file.name, reason: `Another file makes the same name, ${name}.` })
      continue
    }
    const sanitised = sanitiseSvg(same[0]!.text)
    if ('refused' in sanitised) skipped.push({ name: same[0]!.name, reason: sanitised.refused })
    else icons[name] = sanitised.svg
  }
  // In the order they were chosen.
  const order = new Map(files.map((file, i) => [file.name, i]))
  skipped.sort((a, b) => order.get(a.name)! - order.get(b.name)!)
  return { icons, skipped }
}

let worker: Worker | undefined
let next = 0
const waiting = new Map<number, (read: ReadIcons) => void>()

/** `readIconFiles` in a worker, so the page goes on while a large set is cleaned. */
export function readIconsInBackground(files: readonly IconFile[]): Promise<ReadIcons> {
  if (!worker) {
    worker = new Worker(new URL('../workers/icons.worker.ts', import.meta.url), { type: 'module' })
    worker.addEventListener('message', ({ data }: MessageEvent<{ id: number; read: ReadIcons }>) => {
      waiting.get(data.id)?.(data.read)
      waiting.delete(data.id)
    })
    worker.addEventListener('error', () => {
      for (const answer of waiting.values()) answer({ refused: 'Drillgram could not read the files. Try again.' })
      waiting.clear()
      worker = undefined
    })
  }
  const id = next++
  return new Promise((resolve) => {
    waiting.set(id, resolve)
    worker!.postMessage({ id, files })
  })
}
