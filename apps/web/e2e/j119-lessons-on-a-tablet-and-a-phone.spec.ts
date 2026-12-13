import { test, expect } from './fixtures.ts'

// J119 Lessons on a tablet and a phone: docs/journeys.md#j119-lessons-on-a-tablet-and-a-phone
// Played on the fixture course "How courses work" (apps/web/src/tutorials/fixture/course.ts).

const COURSE = 'How courses work'

test('J119 A lesson speaks of taps; on a phone it is a sheet under the canvas, and cards are sorted by tapping', async ({ page, editor, hasTouch, consoleErrors }) => {
  test.skip(!hasTouch, 'The journey of touch screens: J118 plays a course with a mouse')
  await editor.open()
  await editor.startTutorial(COURSE)
  const narrow = page.viewportSize()!.width < 640

  // The text for a finger.
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await expect(editor.lessonChecks).toHaveCount(2)
  const phrase = editor.lesson.getByText(/^Bike Share runs one piece of software/)
  if (narrow) {
    // A sheet under the canvas, resting at the step, how its text begins and its checks (J163); pulled up for the whole step.
    const [canvas, sheet] = [(await editor.canvas.boundingBox())!, (await editor.lesson.boundingBox())!]
    expect(sheet.y).toBeGreaterThanOrEqual(canvas.y + canvas.height - 1)
    await expect(editor.lessonChecks.first()).toBeVisible()
    await expect(phrase).toBeVisible()
    const handle = editor.lesson.getByRole('button', { name: 'Show the whole step' })
    await expect(handle).toHaveAttribute('aria-expanded', 'false')
    await handle.tap()
    await expect(editor.lesson.getByRole('button', { name: 'Show the whole step' })).toHaveAttribute('aria-expanded', 'true')
  } else {
    // A column beside the canvas, as on a desktop.
    expect(await editor.apart(editor.lesson, editor.canvas)).toBe(true)
    expect((await editor.lesson.boundingBox())!.x).toBeLessThan((await editor.canvas.boundingBox())!.x)
  }
  await expect(phrase).toBeVisible()
  await expect(phrase).toContainText('Tap Add shape')
  await expect(phrase).not.toContainText('with Add shape')

  // On to the sorting quiz.
  const next = editor.lesson.getByRole('button', { name: 'Next', exact: true })
  await editor.lesson.getByRole('button', { name: 'Do it for me' }).tap()
  await expect(next).toHaveAttribute('data-variant', 'default')
  await next.tap()
  const handle = editor.lesson.getByRole('button', { name: 'Show the whole step' })
  // A new step leaves the canvas its room: the sheet rests again (#57), and a quiz's question and options are there at rest.
  if (narrow) await expect(handle).toHaveAttribute('aria-expanded', 'false')
  await expect(editor.lesson.getByText('Why is Ride Platform a software system?')).toBeVisible()
  await editor.lesson.getByRole('radio', { name: 'It delivers something to its users, and one team owns it' }).tap()
  await editor.lesson.getByRole('button', { name: 'Check answer' }).tap()
  await next.tap()
  await expect(editor.lessonStep).toHaveText('Mend the line')
  // A clue without words of its own for a finger taps too (#57).
  if (narrow) await handle.tap()
  await editor.lesson.getByRole('button', { name: 'Clue' }).tap()
  await expect(editor.lesson.getByRole('list', { name: 'Clues for this step' })).toContainText('double-tap its label')
  if (narrow) {
    // Pulled up, the sheet lies over the canvas's controls (#62): let to rest, it shows them. The
    // canvas's hints opened: the sheet rests, and the floating toolbar lies over none of them (#57).
    await handle.tap()
    await editor.hintCount.tap()
    await expect(editor.hintsPanel).toBeVisible()
    await expect(handle).toHaveAttribute('aria-expanded', 'false')
    expect(await editor.apart(editor.hintsPanel, page.getByRole('toolbar', { name: 'Diagram tools' }))).toBe(true)
    // Closed by its own button: it lies over the count that opened it, and a finger has no Escape.
    await editor.hintsPanel.getByRole('button', { name: 'Close' }).tap()
    await expect(editor.hintsPanel).toHaveCount(0)
    await handle.tap()
  }
  await editor.lesson.getByRole('button', { name: 'Do it for me' }).tap()
  await expect(next).toHaveAttribute('data-variant', 'default')
  await next.tap()

  // Tap a card, then the group it belongs to.
  await expect(editor.lessonStep).toHaveText('Sort the boxes')
  const card = (name: string) => editor.lesson.getByRole('button', { name, exact: true })
  await card('Rider').tap()
  await expect(card('Rider')).toHaveAttribute('aria-pressed', 'true')
  await editor.lesson.getByRole('button', { name: 'Put Rider in Person' }).tap()
  await expect(editor.lesson.getByRole('group', { name: 'Person', exact: true })).toContainText('Rider')
  await card('Ride Platform').tap()
  await editor.lesson.getByRole('button', { name: 'Put Ride Platform in Software system' }).tap()
  await editor.lesson.getByRole('button', { name: 'Check answer' }).tap()
  const feedback = editor.lesson.getByRole('list', { name: 'Feedback' })
  await expect(feedback).toContainText('somebody who uses the platform')
  await expect(feedback).not.toContainText('Not right')
  expect(consoleErrors).toEqual([])
})

test('J119 On a phone the sheet pulled up leaves the canvas as it was, and a quiz at rest shows all its options', async ({ page, editor, hasTouch, consoleErrors }) => {
  test.skip(!hasTouch || page.viewportSize()!.width >= 640, 'The sheet of a phone')
  await editor.open()
  await editor.startTutorial('The C4 model')
  const next = editor.lesson.getByRole('button', { name: 'Next', exact: true })
  const handle = editor.lesson.getByRole('button', { name: 'Show the whole step' })
  const keyChip = editor.canvas.getByRole('button', { name: 'Key', exact: true })
  const tabs = page.getByRole('tablist', { name: 'Views' })
  await next.tap()
  await expect(editor.lessonStep).toHaveText('Show me, and the hints')

  // Pulled up, the sheet comes over the canvas: the canvas, its cards and its controls stay where
  // they were; nothing squeezes into the strip above it, the key over the tabs or the hints'
  // button under the header (#62).
  const canvas = await editor.canvas.boundingBox()
  const rider = await editor.element('Rider').boundingBox()
  await handle.tap()
  await expect(handle).toHaveAttribute('aria-expanded', 'true')
  expect(await editor.canvas.boundingBox()).toEqual(canvas)
  expect(await editor.element('Rider').boundingBox()).toEqual(rider)
  expect(await editor.apart(keyChip, tabs)).toBe(true)
  // Show me lets the sheet rest and lights the button that opens the hints, all of it in sight.
  await editor.lessonPress('Show me')
  await expect(handle).toHaveAttribute('aria-expanded', 'false')
  await expect(editor.hintCount).toBeInViewport({ ratio: 1 })
  expect(await editor.apart(editor.hintCount, editor.lesson)).toBe(true)
  await editor.expectShownMe(editor.hintCount)
  await editor.hintCount.tap()
  await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
  await next.tap()

  // A card selected stays where it was on the next step, clear of the floating toolbar (#62): of
  // its place, which far out the bar over the card takes while the toolbar gives way (#83).
  await expect(editor.lessonStep).toHaveText('A hint, then Do it for me')
  await editor.hintsPanel.getByRole('button', { name: 'Close' }).tap()
  await editor.element('Rider').tap()
  await handle.tap()
  await editor.lessonPress('Do it for me')
  await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
  await next.tap()
  await expect(editor.lessonStep).toHaveText('When a check stays open')
  expect(await editor.apart(editor.element('Rider'), editor.toolbarPlace)).toBe(true)

  // The quiz at rest: its question and every option in sight, nothing to pull up or scroll to answer it.
  await expect(handle).toHaveAttribute('aria-expanded', 'false')
  await expect(editor.lesson.getByText('You press Next while one check of a step is still open. What happens?')).toBeInViewport({ ratio: 1 })
  const options = editor.lesson.getByRole('radio')
  await expect(options).toHaveCount(4)
  for (const option of await options.all()) await expect(option.locator('xpath=..')).toBeInViewport({ ratio: 1 })
  await options.first().tap()
  await editor.lesson.getByRole('button', { name: 'Check answer' }).tap()
  await expect(editor.lesson.getByRole('list', { name: 'Feedback' })).toContainText('Right')
  expect(consoleErrors).toEqual([])
})
