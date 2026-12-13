import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

// J168 The editor beside a lesson: docs/journeys.md#j168-the-editor-beside-a-lesson
// Courses are in More, beside the tour; with the lesson's column the canvas is narrower, and its
// key stays clear of the toolbar; a closed lesson is resumed from the top bar.

const box = async (locator: Locator) => (await locator.boundingBox())!
const apart = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y

test('J168 Beside a lesson the key is clear of the toolbar, Courses is in More, and the top bar resumes a closed lesson', async ({ page, editor, consoleErrors }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await editor.open()

  // Courses, in More beside the tour.
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Courses' }).click()
  await expect(editor.tutorials).toBeVisible()
  await editor.tutorials.getByRole('button', { name: 'Start How courses work' }).click()
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await editor.lessonPress('Do it for me')

  // The key and the toolbar: neither over the other.
  const key = page.locator('[data-canvas-key]')
  const bar = page.getByRole('toolbar', { name: 'Diagram tools' })
  await expect(key.getByText('Person', { exact: true })).toBeVisible()
  expect(apart(await box(key), await box(bar))).toBe(true)

  // Closed, the lesson is one press away in the top bar, after a reload too: at the first step not done.
  await editor.lesson.getByRole('button', { name: 'Close the lesson' }).click()
  await page.reload()
  const resume = page.getByRole('button', { name: 'Resume lesson' })
  await resume.click()
  await expect(editor.lessonStep).toHaveText('What kind of box?')
  await expect(resume).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
