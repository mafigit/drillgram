import { mkdirSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { courseFile } from '../js/courses'

it('writes the course file to pkg/courses.json', async () => {
  const file = await courseFile()
  expect(file.courses.some((course) => course.tutorial)).toBe(true)
  mkdirSync(new URL('../pkg/', import.meta.url), { recursive: true })
  writeFileSync(new URL('../pkg/courses.json', import.meta.url), JSON.stringify(file))
})
