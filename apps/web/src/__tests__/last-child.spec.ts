import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// WebKit works out the style of all that is under an element once more when that element stops being, or
// becomes, the last one of its parent, wherever a rule asks this of any element at all, as
// `.list > :not(:last-child)` does. On a diagram of 1,000 cards that is a tenth of a second each time
// something is laid over the cards (the frame that shows where a card lands) or put at the end of the
// page (a menu). A rule that asks it of a class of its own (`last:border-b-0`) costs nothing elsewhere.
const src = join(dirname(fileURLToPath(import.meta.url)), '..')
const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.(vue|ts|css)$/.test(file) && !file.includes('__tests__'))
  .map((file) => ({ file, text: readFileSync(join(src, file), 'utf8') }))

/** Tailwind's classes that are made of such a rule: `space-y-2`, `-space-x-1`, `divide-y`, `*:last:…`. */
const classes = (text: string) => [...text.matchAll(/(?<=[\s"'`:!])(?:-?space-[xy]-[\w.[]|divide-(?:[xy]\b|[a-z])|\*{1,2}:(?:not-)?(?:last|only|nth-last|empty)[-:])[^\s"'`]*/g)].map(([found]) => found)
/** Rules that ask of any element whether it is the last: `> :last-child`, `*:not(:last-child)`. */
const rules = (text: string) => [...text.matchAll(/(?<=^|[\s>+~,])\*?(?::not\(|:is\(|:where\()?:(?:last-child|last-of-type|nth-last-[a-z-]+|only-child|only-of-type)[^{\n]*\{/gm)].map(([found]) => found)

describe('styles', () => {
  it('ask no element at large whether it is the last of its parent', () => {
    expect(files.length).toBeGreaterThan(200)
    expect(files.flatMap(({ file, text }) => [...classes(text), ...rules(/\.ts$/.test(file) ? '' : text)].map((found) => `${file}: ${found}`))).toEqual([])
  })

  it('are looked through for each way to write it', () => {
    for (const one of ['"space-y-2"', '"flex -space-x-1.5"', '"divide-y"', '"divide-border"', '"md:space-y-4"', '"*:last:mb-0"', "'space-x-[3px]'"]) expect(classes(one), one).toHaveLength(1)
    for (const one of ['"last:border-b-0"', '"whitespace-pre"', '"gap-2"', 'the space-between', '"*:first:mt-0"']) expect(classes(one), one).toEqual([])
    for (const one of ['.a > :last-child {', '.a *:last-child {', '.a > :not(:last-child) {', '.a > *:not(:last-child) {', ':nth-last-child(2) {']) expect(rules(one), one).toHaveLength(1)
    for (const one of ['.card-column:last-child {', 'li:last-child {', '.a > li:not(:last-child) {', '.a > :first-child {']) expect(rules(one), one).toEqual([])
  })
})
