import { test, expect } from './fixtures.ts'
import { DiagramEditor } from './pages/editor.ts'
import { NOT_LOADED, onPurpose, partWaits } from './support/partWaits.ts'
import { SHOW_ME } from '../src/tutorials/anchors.ts'

// J118 Tutorial engine: docs/journeys.md#j118-tutorial-engine
// Played on the fixture course "How courses work" (apps/web/src/tutorials/fixture/course.ts).

const COURSE = 'How courses work'

test('J118 A course opens in a workspace of its own, its checks tick as the learner works, and "Do it for me" is one change', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await expect(editor.workspace).toBeVisible()
  const own = (await editor.workspace.getAttribute('aria-label'))!.replace(/^Workspace: /, '')

  // "Learn" in the workspace menu: the catalogue, with the About card of the C4 course.
  await editor.learn()
  await expect(editor.tutorials.getByRole('heading', { name: COURSE })).toBeVisible()
  await editor.tutorials.getByRole('button', { name: 'About The C4 model' }).click()
  await expect(editor.tutorials).toContainText('Simon Brown')
  await expect(editor.tutorials.getByRole('link', { name: 'c4model.com' })).toHaveAttribute('href', 'https://c4model.com')

  // The course opens in a new workspace named after it, at its first step.
  await editor.tutorials.getByRole('button', { name: `Start ${COURSE}` }).click()
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lessonWhere).toHaveText('Module 1 of 3 · A first box · Step 1 of 2')
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await expect(editor.element('Rider')).toBeVisible()
  await expect(editor.lesson.getByRole('button', { name: 'Back', exact: true })).toBeDisabled()
  // An open check says why it is not done.
  await expect(editor.lessonChecks).toHaveCount(2)
  await expect(editor.lessonCheck('Add the software system Ride Platform')).toContainText('Not done')
  await expect(editor.lessonCheck('Add the software system Ride Platform')).toContainText('There is no software system "Ride Platform" yet')
  // A column beside the canvas, not over it.
  expect(await editor.apart(editor.lesson, editor.canvas)).toBe(true)
  // Every control "Show me" may name is on the page of a course (the registry, src/tutorials/anchors.ts);
  // Open is the selected card's, found below once a card that opens is selected.
  const shown = (selectors: readonly string[]) => page.evaluate((all) => all.some((selector) => [...document.querySelectorAll(selector)].some((element) => element.getBoundingClientRect().width > 0)), selectors)
  const OF_THE_SELECTED_CARD = ['open']
  for (const [name, anchor] of Object.entries(SHOW_ME)) {
    if (!OF_THE_SELECTED_CARD.includes(name)) expect(await shown(anchor.target), `"Show me" finds ${name}`).toBe(true)
  }

  // "Show me" lights the control, from its button and from the link in the text.
  await editor.lessonPress('Show me')
  await editor.expectShownMe(page.getByRole('button', { name: 'Add shape' }))
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('lesson-spotlight')).toHaveCount(0)
  await editor.lesson.getByRole('link', { name: 'Add shape' }).click()
  await editor.expectShownMe(page.getByRole('button', { name: 'Add shape' }))

  // A check ticks as the learner works.
  await editor.addElement('Software System', 'Ride Platform')
  await expect(page.getByTestId('lesson-spotlight')).toHaveCount(0)
  // A card that opens, selected: "Show me" finds its Open.
  await editor.element('Ride Platform').click()
  for (const name of OF_THE_SELECTED_CARD) expect(await shown(SHOW_ME[name]!.target), `"Show me" finds ${name}`).toBe(true)
  await expect(editor.lessonCheck('Add the software system Ride Platform')).toContainText('Done')
  await expect(editor.lessonCheck('Add the software system Ride Platform')).not.toContainText('Not done')
  await expect(editor.lessonCheck('Say what Ride Platform does')).toContainText('Ride Platform has no description yet')

  // Hints come one at a time.
  const hints = editor.lesson.getByRole('list', { name: 'Clues for this step' }).getByRole('listitem')
  await editor.lessonPress('Clue')
  await expect(hints).toHaveCount(1)
  await expect(hints).toContainText('Add shape is in the bar')
  await editor.lessonPress('Another clue')
  await expect(hints).toHaveCount(2)
  await expect(editor.lesson.getByRole('button', { name: 'Another clue' })).toHaveCount(0)

  // The gate is soft: Next asks while a check is open.
  const next = editor.lesson.getByRole('button', { name: 'Next', exact: true })
  await expect(next).toHaveAttribute('data-variant', 'outline')
  await next.click()
  await expect(editor.lesson).toContainText('1 of 2 done: continue anyway?')
  await editor.lessonPress('Stay')
  await expect(editor.lessonStep).toHaveText('Add the platform')

  // "Do it for me" finishes the step as one change, busy until it is done; no step goes on by itself.
  const busy = await editor.recordAttribute(editor.lesson.getByRole('button', { name: 'Do it for me' }), 'aria-busy')
  await editor.lessonPress('Do it for me')
  await expect(editor.lessonCheck('Say what Ride Platform does')).not.toContainText('Not done')
  expect(await busy()).toEqual(['true', 'false'])
  await expect(next).toHaveAttribute('data-variant', 'default')
  await expect(editor.lessonStep).toHaveText('Add the platform')
  // One undo takes it back, and keeps what the learner did.
  await editor.undo()
  await expect(editor.lessonCheck('Say what Ride Platform does')).toContainText('Ride Platform has no description yet')
  await expect(editor.element('Ride Platform')).toBeVisible()
  await expect(next).toHaveAttribute('data-variant', 'outline')

  // The hints of the editor open beside the lesson.
  await editor.openHints()
  await expect(editor.lesson).toBeVisible()
  expect(await editor.apart(editor.lesson, editor.hintsPanel)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(editor.hintsPanel).toHaveCount(0)

  // The column folds to a rail, and the canvas gets its width back.
  const wide = (await editor.canvas.boundingBox())!.width
  await editor.lesson.getByRole('button', { name: 'Fold the lesson' }).click()
  await expect(editor.lesson).toContainText('Step 1 of 2 · 1 of 2 checks')
  await expect.poll(async () => (await editor.canvas.boundingBox())!.width).toBeGreaterThan(wide + 280)
  await editor.lesson.getByRole('button', { name: 'Open the lesson' }).click()
  await expect(editor.lessonStep).toHaveText('Add the platform')

  // The learner's own workspace is as it was, without the lesson; "Learn" offers to resume.
  await editor.openWorkspace(own)
  await expect(editor.lesson).toHaveCount(0)
  await expect(editor.element('Rider')).toHaveCount(0)
  await editor.learn()
  await editor.tutorials.getByRole('button', { name: `Resume ${COURSE}` }).click()
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await expect(editor.element('Ride Platform')).toBeVisible()

  // A step done stays done (#57): taking away what it asked for does not un-tick it, not after a reload either.
  const form = page.getByRole('form', { name: 'Edit software system' })
  const describePlatform = async (words: string) => {
    await editor.openEditForm('Ride Platform')
    await form.getByRole('textbox', { name: 'Description' }).fill(words)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toHaveCount(0)
  }
  await describePlatform('Lets riders find and rent bikes.')
  await expect(next).toHaveAttribute('data-variant', 'default')
  await describePlatform('')
  await page.reload()
  // The course opens at the first step not done: the step done is behind it.
  await expect(editor.lessonStep).toHaveText('What kind of box?')
  await editor.lessonPress('Back')
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)

  // Another device knows nothing of this browser's bookmark: "Learn" resumes the course's workspace, it makes no second one.
  await page.evaluate(() => window.localStorage.removeItem('drillgram.tutorials'))
  await editor.openWorkspace(own)
  await editor.learn()
  await editor.tutorials.getByRole('button', { name: `Resume ${COURSE}` }).click()
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lesson).toBeVisible()
  await expect(editor.element('Ride Platform')).toBeVisible()
  await editor.workspace.click()
  await expect(page.getByRole('menuitemradio', { name: COURSE })).toHaveCount(1)
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})

test('J118 Quizzes say why, a reload resumes at the first step not done, and a jump to a module can be undone', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  const next = editor.lesson.getByRole('button', { name: 'Next', exact: true })
  const feedback = editor.lesson.getByRole('list', { name: 'Feedback' })
  await editor.lessonPress('Do it for me')
  await expect(next).toHaveAttribute('data-variant', 'default')
  await next.click()

  // A question to choose from, at the end of its module: what to remember waits for the right answer (J159).
  await expect(editor.lessonStep).toHaveText('What kind of box?')
  await expect(editor.lessonWhere).toHaveText('Module 1 of 3 · A first box · Step 2 of 2')
  await expect(editor.lesson.getByRole('region', { name: 'What to remember' })).toHaveCount(0)
  await editor.lesson.getByRole('radio', { name: 'It is a program that runs on its own' }).check()
  await editor.lessonPress('Check answer')
  await expect(feedback).toContainText('Not right')
  await expect(feedback).toContainText('A program that runs on its own is a container')
  await editor.lesson.getByRole('radio', { name: 'It delivers something to its users, and one team owns it' }).check()
  await editor.lessonPress('Check answer')
  await expect(feedback).toContainText('built and run by one team')
  await expect(feedback).not.toContainText('Not right')
  await expect(editor.lesson.getByRole('region', { name: 'What to remember' })).toContainText('the biggest box on the Overview')

  // A reload opens the course at the first step that is not done: the fix step, its faults in place.
  await page.reload()
  await expect(editor.lessonStep).toHaveText('Mend the line')
  await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 1 of 4')
  await expect(editor.relationship('uses')).toHaveCount(1)
  await expect(editor.lessonCheck('Say what the Rider does with Ride Platform')).toContainText('"uses" tells nothing')
  await editor.lessonPress('Do it for me')
  await expect(next).toHaveAttribute('data-variant', 'default')
  await next.click()

  // Cards sorted into groups by dragging them; each says why it is or is not where it belongs.
  await expect(editor.lessonStep).toHaveText('Sort the boxes')
  const card = (name: string) => editor.lesson.getByRole('button', { name, exact: true })
  const group = (name: string) => editor.lesson.getByRole('group', { name, exact: true })
  await card('Ride Platform').dragTo(group('Person'))
  await card('Rider').dragTo(group('Software system'))
  await expect(group('Person')).toContainText('Ride Platform')
  await editor.lessonPress('Check answer')
  await expect(feedback.getByRole('listitem').filter({ hasText: 'Not right' })).toHaveCount(2)
  await card('Rider').dragTo(group('Person'))
  await card('Ride Platform').dragTo(group('Software system'))
  await editor.lessonPress('Check answer')
  await expect(feedback).not.toContainText('Not right')
  await expect(feedback).toContainText('somebody who uses the platform')
  await next.click()

  // A box picked on the canvas answers, instead of opening; Escape leaves the picking.
  await expect(editor.lessonStep).toHaveText('Find the person')
  const picking = page.getByRole('status').filter({ hasText: 'Pick a box on the canvas' })
  await editor.lessonPress('Pick on the canvas')
  await expect(picking).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(picking).toHaveCount(0)
  await editor.lessonPress('Pick on the canvas')
  // The box under the pointer is outlined: it is what a press answers with.
  await editor.element('Ride Platform').hover()
  await expect(editor.element('Ride Platform')).toHaveCSS('outline-style', 'solid')
  await expect(editor.element('Rider')).toHaveCSS('outline-style', 'none')
  await editor.element('Ride Platform').click()
  await expect(feedback).toContainText('Not right')
  await expect(feedback).toContainText('Ride Platform is no person')
  await expect(picking).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveCount(0)
  await editor.lessonPress('Pick on the canvas')
  await editor.element('Rider').click()
  await expect(feedback).toContainText('Rider is a person')
  await expect(feedback).not.toContainText('Not right')

  // The outline: modules with their done marks; a jump says first what it does, and one undo takes it back.
  await editor.lessonWhere.click()
  const modules = editor.lesson.getByRole('list', { name: 'Modules' }).getByRole('listitem')
  await expect(modules).toHaveCount(3)
  await expect(modules.filter({ hasText: 'A first box' })).toContainText('Done')
  await editor.lesson.getByRole('button', { name: 'Jump to A first box' }).click()
  await expect(editor.lesson).toContainText('replaces the diagram')
  await expect(editor.lesson).toContainText('One undo brings it back')
  await editor.lessonPress('Jump')
  await expect(editor.element('Ride Platform')).toHaveCount(0)
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await editor.undo()
  await expect(editor.element('Ride Platform')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test("J118 A module of the learner's own opens in a new, empty workspace, and the course's workspace keeps its diagram", async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  await editor.lessonPress('Do it for me')
  await expect(editor.element('Ride Platform')).toBeVisible()
  // This browser has not seen the tour (J63) from here on: it must not start in the new workspace.
  await page.evaluate(() => window.localStorage.removeItem('drillgram.tour'))
  await editor.lesson.getByRole('button', { name: 'Next', exact: true }).click()
  await editor.lesson.getByRole('radio', { name: 'It delivers something to its users, and one team owns it' }).check()
  await editor.lessonPress('Check answer')

  // Next at the end of the module before goes on into a workspace made for the module.
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to Who uses it' }).click()
  await editor.lessonPress('Jump')
  await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 1 of 4')
  // A reload keeps the jump: the lesson opens in the module jumped to, not at the quiz left undone before it.
  await page.reload()
  await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 1 of 4')
  await expect(editor.relationship('uses')).toHaveCount(1)
  // Back still reaches the module before.
  await editor.lessonPress('Back')
  await expect(editor.lessonWhere).toHaveText('Module 1 of 3 · A first box · Step 2 of 2')
  await editor.lessonPress('Next')
  await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 1 of 4')
  await editor.lessonPress('Next')
  await editor.lessonPress('Continue anyway')
  await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 2 of 4')
  // The quizzes not answered ask first (J166).
  await editor.lessonNext()
  await editor.lessonNext()
  await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 4 of 4')
  await editor.lessonNext()
  await expect(editor.workspace).toContainText('How courses work: your diagram')
  await expect(editor.lessonWhere).toHaveText('Module 3 of 3 · A diagram of your own · Step 1 of 1')
  await expect(editor.cards).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Tour' })).toHaveCount(0)
  // Back from the first step of its part goes into the module before, in the course's workspace as
  // it was left, and says so first (#62); Next comes back here.
  await editor.lessonPress('Back')
  const goingBack = editor.lesson.getByRole('group', { name: 'Back to the module before' })
  await expect(goingBack).toContainText(`opens the course's workspace "${COURSE}"`)
  await expect(goingBack).toContainText('"How courses work: your diagram" keeps your diagram')
  await editor.lessonPress('Go back')
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 4 of 4')
  await expect(editor.relationship('uses')).toHaveCount(1)
  await editor.lessonNext()
  await expect(editor.workspace).toContainText('How courses work: your diagram')
  await expect(editor.lessonWhere).toHaveText('Module 3 of 3 · A diagram of your own · Step 1 of 1')
  await expect(editor.cards).toHaveCount(0)
  await editor.lessonPress('Do it for me')
  await expect(editor.element('Book Club')).toBeVisible()
  // A reload opens the lesson here again, at its step.
  await page.reload()
  await expect(editor.lessonWhere).toHaveText('Module 3 of 3 · A diagram of your own · Step 1 of 1')
  await expect(editor.element('Book Club')).toBeVisible()

  // The course's workspace keeps its diagram, without the lesson; "Learn" resumes in the new one.
  await editor.openWorkspace(COURSE)
  await expect(editor.element('Rider')).toBeVisible()
  await expect(editor.lesson).toHaveCount(0)
  await editor.learn()
  await editor.tutorials.getByRole('button', { name: `Resume ${COURSE}` }).click()
  await expect(editor.workspace).toContainText('How courses work: your diagram')
  await expect(editor.lessonWhere).toHaveText('Module 3 of 3 · A diagram of your own · Step 1 of 1')

  // What was done in the course's workspace counts here too (#57): the first module is done.
  await editor.lessonWhere.click()
  const modules = editor.lesson.getByRole('list', { name: 'Modules' }).getByRole('listitem')
  await expect(modules.filter({ hasText: 'A first box' })).toContainText('Done')

  // A jump back to the course's modules goes to the course's workspace (#57): the diagram of one's own stays as it is.
  await editor.lesson.getByRole('button', { name: 'Jump to A first box' }).click()
  await expect(editor.lesson).toContainText(`opens the course's workspace "${COURSE}"`)
  await expect(editor.lesson).toContainText('"How courses work: your diagram" keeps your diagram')
  await editor.lessonPress('Jump')
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await expect(editor.element('Rider')).toBeVisible()
  await expect(editor.element('Ride Platform')).toHaveCount(0)
  // A jump to the module of one's own opens its workspace again, with the diagram drawn there: no second one.
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to A diagram of your own' }).click()
  await expect(editor.lesson).toContainText('opens your workspace "How courses work: your diagram" again')
  await editor.lessonPress('Jump')
  await expect(editor.workspace).toContainText('How courses work: your diagram')
  await expect(editor.lessonWhere).toHaveText('Module 3 of 3 · A diagram of your own · Step 1 of 1')
  await expect(editor.element('Book Club')).toBeVisible()
  await editor.workspace.click()
  await expect(page.getByRole('menuitemradio', { name: 'How courses work: your diagram' })).toHaveCount(1)
  await page.keyboard.press('Escape')

  // Finish: the course is done, said so; the catalogue offers to review it.
  await editor.lessonPress('Finish')
  // Steps are left: not "done", and the end says so (J159).
  await expect(editor.lesson.getByRole('heading', { name: 'You reached the end' })).toBeVisible()
  await expect(editor.lesson).toContainText(`You went through "${COURSE}"`)
  await editor.lessonPress('Close the lesson')
  await expect(editor.lesson).toHaveCount(0)
  await editor.learn()
  // Finished with steps left (#64): the card keeps that it was finished, and offers to resume and to review.
  const card = editor.tutorials.getByRole('article', { name: COURSE })
  await expect(card).toContainText('Finished')
  await expect(card).not.toContainText('Course done')
  await expect(editor.tutorials.getByRole('button', { name: `Resume ${COURSE}` })).toBeVisible()
  await editor.tutorials.getByRole('button', { name: `Review ${COURSE}` }).click()
  await expect(editor.lesson.getByRole('list', { name: 'Modules' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J118 A fix step opens with its faults in place, the diagram whole and no perspective on (#65)', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  const next = editor.lesson.getByRole('button', { name: 'Next', exact: true })
  await editor.lessonPress('Do it for me')
  await expect(next).toHaveAttribute('data-variant', 'default')
  await next.click()
  await editor.lesson.getByRole('radio', { name: 'It delivers something to its users, and one team owns it' }).check()
  await editor.lessonPress('Check answer')
  await expect(next).toHaveAttribute('data-variant', 'default')

  // The learner looks through a perspective and zooms in, so the diagram is no longer whole.
  await editor.tag('Rider', 'Audience', 'Public')
  await editor.perspective('Audience')
  await expect(editor.perspectiveBadge('Rider')).toBeVisible()
  /** Whether every card lies wholly on the canvas. */
  const whole = async () => {
    const room = (await editor.canvas.boundingBox())!
    const cards = await editor.cards.evaluateAll((all) => all.map((card) => card.getBoundingClientRect().toJSON() as DOMRect))
    return cards.length > 0 && cards.every((card) => card.x >= room.x - 1 && card.y >= room.y - 1 && card.x + card.width <= room.x + room.width + 1 && card.y + card.height <= room.y + room.height + 1)
  }
  const zoomIn = page.getByRole('button', { name: 'Zoom in' })
  for (let press = 0; press < 8 && (await whole()); press++) await zoomIn.click()
  await expect.poll(whole).toBe(false)

  // Next into the fix step: its faults are put in place and shown whole, without the perspective.
  await next.click()
  await expect(editor.lessonStep).toHaveText('Mend the line')
  await expect(editor.relationship('uses')).toHaveCount(1)
  await expect.poll(whole).toBe(true)
  await expect(editor.perspectiveBadge('Rider')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J118 Courses says "Course done" while every step is done; after a jump back it keeps "Finished" and resumes (#64)', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  const next = editor.lesson.getByRole('button', { name: 'Next', exact: true })
  const feedback = editor.lesson.getByRole('list', { name: 'Feedback' })
  const done = async () => {
    await expect(next).toHaveAttribute('data-variant', 'default')
    await next.click()
  }

  // Every step of the course, done.
  await editor.lessonPress('Do it for me')
  await done()
  await editor.lesson.getByRole('radio', { name: 'It delivers something to its users, and one team owns it' }).check()
  await editor.lessonPress('Check answer')
  await done()
  await expect(editor.lessonStep).toHaveText('Mend the line')
  await editor.lessonPress('Do it for me')
  await done()
  const group = (name: string) => editor.lesson.getByRole('group', { name, exact: true })
  await editor.lesson.getByRole('button', { name: 'Rider', exact: true }).dragTo(group('Person'))
  await editor.lesson.getByRole('button', { name: 'Ride Platform', exact: true }).dragTo(group('Software system'))
  await editor.lessonPress('Check answer')
  await done()
  await editor.lessonPress('Pick on the canvas')
  await editor.element('Rider').click()
  await expect(feedback).toContainText('Rider is a person')
  await done()
  const RIDE = ['Find a bike on the map', 'Unlock it', 'Pay for the ride']
  const order = editor.lesson.getByRole('list', { name: 'Order' }).getByRole('listitem')
  for (const [at, item] of RIDE.entries()) {
    const now = (await order.allInnerTexts()).map((text) => text.trim()).indexOf(item)
    for (let up = now; up > at; up--) await editor.lesson.getByRole('button', { name: `Move ${item} up` }).click()
    await expect(order.nth(at)).toHaveText(item)
  }
  await editor.lessonPress('Check answer')
  await expect(feedback).not.toContainText('Not right')
  await done()
  await expect(editor.workspace).toContainText('How courses work: your diagram')
  await editor.lessonPress('Do it for me')
  await expect(editor.lesson.getByRole('button', { name: 'Finish' })).toHaveAttribute('data-variant', 'default')
  await editor.lessonPress('Finish')
  await expect(editor.lesson).toContainText('7 of 7 steps done')
  // The header closes it: the end's own buttons are the next course, Review and Home (J166).
  await editor.lessonPress('Close the lesson')

  // Every step done: "Course done", and Review alone.
  await editor.learn()
  const card = editor.tutorials.getByRole('article', { name: COURSE })
  await expect(card).toContainText('Course done')
  await expect(editor.tutorials.getByRole('button', { name: `Resume ${COURSE}` })).toHaveCount(0)
  await editor.tutorials.getByRole('button', { name: `Review ${COURSE}` }).click()

  // A jump back into the course: its steps are to be done again.
  await editor.lesson.getByRole('button', { name: 'Jump to Who uses it' }).click()
  await editor.lessonPress('Jump')
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lessonStep).toHaveText('Mend the line')
  await editor.lesson.getByRole('button', { name: 'Close the lesson' }).click()

  // The card keeps that the course was finished once, and leads back in at the first step not done; Review is still there.
  await editor.learn()
  await expect(card).toContainText('Finished')
  await expect(card).not.toContainText('Course done')
  await expect(editor.tutorials.getByRole('button', { name: `Review ${COURSE}` })).toBeVisible()
  await editor.tutorials.getByRole('button', { name: `Resume ${COURSE}` }).click()
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lessonWhere).toHaveText('Module 2 of 3 · Who uses it · Step 1 of 4')
  await expect(editor.lesson.getByRole('list', { name: 'Modules' })).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

/** What a course is taken with, the lesson beside the canvas and what runs its steps: no part of the page a workspace opens with. */
const LESSON = /\/assets\/lesson-[^/]+\.js$/

test('J118 A course pressed shows at once that it opens; where the lesson does not come a card says so, and "Try again" starts the course', async ({ page, editor, consoleErrors }) => {
  const part = await partWaits(page, LESSON)
  await editor.open()
  const own = (await editor.workspace.getAttribute('aria-label'))!
  await editor.learn()
  expect(part.asked()).toBe(0)
  await editor.tutorials.getByRole('button', { name: `Start ${COURSE}` }).click()
  await expect(editor.lesson).toHaveAttribute('aria-busy', 'true')
  await expect(editor.lesson.getByRole('status')).toHaveText('Opening the course…')
  await expect(editor.errors).toHaveCount(0)
  // The learner goes on with their own diagram meanwhile.
  await editor.addElement('Software System', 'My Shop')

  part.fail()
  await expect(editor.errors).toContainText([`"${COURSE}" could not start. ${NOT_LOADED}`])
  await expect(editor.lesson).toHaveCount(0)
  await expect(editor.workspace).toHaveAttribute('aria-label', own)
  await expect(editor.element('My Shop')).toBeVisible()
  part.asItIs()
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await expect(editor.element('My Shop')).toHaveCount(0)
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J118 A course opened again whose lesson does not come says so in its column, and "Try again" there counts what was drawn meanwhile', async ({ page, context, editor, consoleErrors }) => {
  // Started in another tab: a page loaded anew takes the lesson from what WebKit remembers of it, and it always comes.
  const tab = await context.newPage()
  const before = new DiagramEditor(tab)
  await before.open()
  await before.startTutorial(COURSE)
  await expect(before.lessonStep).toHaveText('Add the platform')
  await before.waitUntilSaved()
  const course = tab.url()
  await tab.close()

  const part = await partWaits(page, LESSON)
  await page.goto(course)
  await expect.poll(part.asked).toBe(1)
  await expect(editor.lesson).toHaveAttribute('aria-busy', 'true')
  await editor.addElement('Software System', 'Ride Platform')

  part.fail()
  await expect(editor.errors).toContainText([`"${COURSE}" could not be loaded. ${NOT_LOADED}`])
  await expect(editor.lesson).toHaveAttribute('aria-busy', 'false')
  await expect(editor.lesson).toContainText('The course did not load. Your place in it is kept.')
  // Closed, it can be opened again from the top bar, as ever.
  await editor.lessonPress('Close the lesson')
  await expect(editor.lesson).toHaveCount(0)
  await expect(editor.errors).toHaveCount(0)
  await page.getByRole('button', { name: 'Resume lesson', exact: true }).click()
  await expect(editor.lesson).toContainText('The course did not load.')
  part.asItIs()
  await editor.lessonPress('Try again')
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await expect(editor.lessonCheck('Add the software system Ride Platform')).not.toContainText('Not done')
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})
