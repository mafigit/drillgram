import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J159 A course keeps your place: docs/journeys.md#j159-a-course-keeps-your-place
// Played on the short course "How courses work" (apps/web/src/tutorials/fixture/course.ts).

const COURSE = 'How courses work'
const RIGHT = 'It delivers something to its users, and one team owns it'
const WRONG = 'It is a program that runs on its own'

test('J159 Courses have a place on Home, and a course started there goes on where it was left', async ({ page, editor, consoleErrors }) => {
  const home = new Home(page)
  await home.open()

  // The courses stand apart from the tiles to start from, each with how long it takes.
  await expect(home.start.getByRole('button', { name: new RegExp(COURSE) })).toHaveCount(0)
  await expect(home.course(COURSE)).toContainText('About 3 minutes')
  await expect(home.course('The C4 model')).toContainText('About 3 hours')
  await home.course(COURSE).getByRole('button', { name: `Start ${COURSE}` }).click()
  await expect(editor.workspace).toContainText(COURSE)

  // The lesson says where it is in the whole course, the step's title is the lesson's heading.
  await expect(editor.lessonWhere).toHaveText('Module 1 of 3 · A first box · Step 1 of 2')
  await expect(editor.lesson.getByRole('heading', { level: 2, name: 'Add the platform' })).toBeVisible()
  await expect(editor.lesson.getByRole('progressbar', { name: 'Course progress' })).toHaveAttribute('aria-valuenow', '0')
  // Each open check says why once: the same reason is not said again under the next check.
  await expect(editor.lessonCheck('Add the software system Ride Platform')).toContainText('There is no software system "Ride Platform" yet')
  await expect(editor.lessonCheck('Say what Ride Platform does')).not.toContainText('There is no software system')

  // The lesson's help is a clue, not a hint: the canvas's hints are something else.
  await expect(editor.lesson.getByRole('button', { name: 'Hint', exact: true })).toHaveCount(0)
  await editor.lessonPress('Clue')
  await expect(editor.lesson.getByRole('list', { name: 'Clues for this step' }).getByRole('listitem')).toHaveCount(1)
  await expect(editor.lesson.getByRole('button', { name: 'Another clue' })).toBeVisible()

  // With checks open, staying is what the lesson suggests; going on anyway is the quiet way.
  await editor.lessonPress('Next')
  const gate = editor.lesson.getByRole('group', { name: 'Continue anyway?' })
  await expect(gate.getByRole('button', { name: 'Stay' })).toHaveAttribute('data-variant', 'default')
  await expect(gate.getByRole('button', { name: 'Continue anyway' })).toHaveAttribute('data-variant', 'ghost')
  await gate.getByRole('button', { name: 'Stay' }).click()
  await editor.lessonPress('Do it for me')
  await editor.lessonPress('Next')
  await expect(editor.lessonStep).toHaveText('What kind of box?')

  // "What to remember" waits for the right answer: before it, it would give the answer away.
  const remember = editor.lesson.getByRole('region', { name: 'What to remember' })
  await expect(remember).toHaveCount(0)
  await editor.lesson.getByRole('radio', { name: WRONG }).check()
  await editor.lessonPress('Check answer')
  await expect(editor.lesson).toContainText('Not right')
  await expect(remember).toHaveCount(0)
  await editor.lesson.getByRole('radio', { name: RIGHT }).check()
  await editor.lessonPress('Check answer')
  await expect(remember).toBeVisible()

  // Home says how far the course is, and the course's workspace says it is one.
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(home.heading).toHaveText('Home')
  await expect(home.course(COURSE)).toContainText('Module 1 of 3')
  await expect(home.course(COURSE).getByRole('progressbar', { name: `Progress in ${COURSE}` })).not.toHaveAttribute('aria-valuenow', '0')
  await expect(home.row(home.recent, COURSE)).toContainText('Course')

  // Pressed again, the course goes on where it was, at its first step not done, as a reload does
  // (J118): not back at its first step, whose work the diagram has.
  await home.course(COURSE).getByRole('button', { name: `Resume ${COURSE}` }).click()
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 1 of 4')
  await expect(editor.element('Ride Platform')).toBeVisible()

  // Closed, the lesson says that the place is kept, and opens again with one press.
  await editor.lesson.getByRole('button', { name: 'Close the lesson' }).click()
  await expect(editor.lesson).toHaveCount(0)
  const closed = page.getByRole('status').filter({ hasText: 'Lesson closed. Your place is kept.' })
  await expect(closed).toBeVisible()
  await closed.getByRole('button', { name: 'Reopen' }).click()
  await expect(editor.lessonStep).toHaveText('Mend the line')
  await expect(closed).toHaveCount(0)

  // The outline marks where the learner is, and each whole row is the way to its module.
  await editor.lessonWhere.click()
  const here = editor.lesson.getByRole('button', { name: 'Jump to Who uses it' })
  await expect(here).toHaveAttribute('aria-current', 'step')
  await expect(here).toContainText('You are here')
  await expect(editor.lesson.getByRole('button', { name: 'Jump to A first box' })).not.toHaveAttribute('aria-current', 'step')
  expect(consoleErrors).toEqual([])
})

test('J159 The end of a course says what is still open, leads to it, and on to the next course', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  await editor.lessonPress('Do it for me')
  await editor.lessonPress('Next')
  // The rest skipped: a quiz lets Next go on, a step with checks open asks first.
  for (const step of ['What kind of box?', 'Mend the line', 'Sort the boxes', 'Find the person', 'A ride in order']) {
    await expect(editor.lessonStep).toHaveText(step)
    await editor.lessonPress('Next')
    if (step === 'Mend the line') await editor.lessonPress('Continue anyway')
  }
  // The module of one's own opens in a workspace named after the course: nothing else is called that.
  await expect(editor.workspace).toContainText(`${COURSE}: your diagram`)
  await expect(editor.lessonWhere).toHaveText('Module 3 of 3 · A diagram of your own · Step 1 of 1')
  await editor.lessonPress('Finish')
  await editor.lessonPress('Continue anyway')

  // Steps are left: the lesson does not call the course done, and offers each open step.
  await expect(editor.lesson.getByRole('heading', { level: 2, name: 'You reached the end' })).toBeVisible()
  await expect(editor.lesson.getByRole('heading', { name: 'Course done' })).toHaveCount(0)
  await expect(editor.lesson).toContainText('6 steps are still open')
  // The bar says what is done, as the words do (1 of 7), not how far the place is.
  await expect(editor.lesson.getByRole('progressbar', { name: 'Course progress' })).toHaveAttribute('aria-valuenow', String(Math.round(100 / 7)))
  await expect(editor.lesson.getByRole('button', { name: 'Open What kind of box?' })).toBeVisible()
  // And what comes after it: the next course, and the way home.
  await expect(editor.lesson.getByRole('button', { name: 'Start The C4 model' })).toBeVisible()
  await expect(editor.lesson.getByRole('link', { name: 'Home' })).toBeVisible()

  // An open step is one press away, in the course's own workspace.
  await editor.lesson.getByRole('button', { name: 'Open What kind of box?' }).click()
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.workspace).not.toContainText('your diagram')
  await expect(editor.lessonStep).toHaveText('What kind of box?')
  expect(consoleErrors).toEqual([])
})
