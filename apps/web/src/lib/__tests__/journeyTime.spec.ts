import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// A journey's time is set once per browser in playwright.config.ts (docs/agents/testing.md):
// 30 s in Chromium, 90 s in WebKit. One that asked for more of its own hid in WebKit what
// Chromium is there to catch, and each guessed WebKit's time on a CI runner anew (#45).
const e2e = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'e2e')

/** The journeys that ask for a time of their own, as `file:line`. */
function ownTimes(files: { name: string; text: string }[]): string[] {
  return files.flatMap(({ name, text }) =>
    text.split('\n').flatMap((line, at) => (/\btest\.(slow|setTimeout)\(|\.describe\.configure\(\{[^}]*timeout/.test(line) ? [`${name}:${at + 1}`] : [])),
  )
}

describe('the time of a journey', () => {
  it('finds a journey that asks for more time, however it asks', () => {
    expect(
      ownTimes([
        { name: 'a.spec.ts', text: "test('A', async () => {\n  test.slow()\n})" },
        { name: 'b.spec.ts', text: "test('B', async () => {\n  test.slow(browserName === 'webkit', 'long')\n  test.setTimeout(60_000)\n})" },
        { name: 'c.spec.ts', text: "test.describe.configure({ timeout: 60_000 })\ntest('C', async () => {})" },
        { name: 'd.spec.ts', text: "test('D, slow to say', async () => {\n  await expect(page).toHaveTitle('x', { timeout: 10_000 })\n})" },
      ]),
    ).toEqual(['a.spec.ts:2', 'b.spec.ts:2', 'b.spec.ts:3', 'c.spec.ts:1'])
  })

  it('is set for each browser in one place, by no journey', () => {
    const files = readdirSync(e2e)
      .filter((name) => name.endsWith('.spec.ts'))
      .map((name) => ({ name, text: readFileSync(join(e2e, name), 'utf8') }))
    expect(files.length).toBeGreaterThan(50)
    expect(ownTimes(files)).toEqual([])
  })
})
