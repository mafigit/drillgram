import { test, expect } from './fixtures.ts'

// J120 C4 course: docs/journeys.md#j120-c4-course
// The C4 course (apps/web/src/tutorials/c4/): module 3 by hand, a jump to module 10 and "Do it for
// me" through it, then the last module, the learner's own system in a new workspace. The panel
// counts modules from 1, the course's files from 0: module 3 is "Module 4" there.

const COURSE = 'The C4 model'

test('J120 The C4 course is offered by Learn, and its System Context module is done by hand', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.learn()
  const card = editor.tutorials.getByRole('article', { name: COURSE })
  await expect(card).toContainText('About 3 hours, over several sittings')
  await expect(card).not.toContainText('Being written')
  await editor.tutorials.getByRole('button', { name: `Start ${COURSE}` }).click()
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lessonWhere).toHaveText('Module 1 · How this course works · Step 1 of 5')
  await expect(editor.element('Rider')).toBeVisible()

  // A jump to the System Context module: its start in place of the diagram.
  await editor.lessonWhere.click()
  await expect(editor.lesson.getByRole('list', { name: 'Modules' }).getByRole('listitem')).toHaveCount(17)
  await editor.lesson.getByRole('button', { name: 'Jump to System context' }).click()
  await editor.lessonPress('Jump')
  await expect(editor.lessonWhere).toHaveText('Module 4 · System context · Step 1 of 7')
  await expect(editor.element('Ride Platform')).toBeVisible()
  await editor.lessonPress('Next')

  // Its own view: made from the card's More actions, and open.
  await expect(editor.lessonStep).toHaveText('Its own view')
  const opened = editor.lessonCheck('Make the System Context view of Ride Platform and open it')
  await expect(opened).toContainText('Not done')
  // Shown whole, the course's Overview has small cards on a tablet: a learner zooms in first, as here.
  for (let press = 0; press < 2; press++) await page.getByRole('button', { name: 'Zoom in' }).click()
  await editor.contextView('Ride Platform')
  await expect(opened).not.toContainText('Not done')
  await editor.lessonPress('Next')

  // Who belongs on it: two are right, and each answer says why.
  await expect(editor.lessonStep).toHaveText('Who belongs on it?')
  await editor.lesson.getByRole('checkbox', { name: /^The Support Agent/ }).check()
  await editor.lesson.getByRole('checkbox', { name: /^The Fleet Technician/ }).check()
  await editor.lessonPress('Check answer')
  const feedback = editor.lesson.getByRole('list', { name: 'Feedback' })
  await expect(feedback).toContainText('built for staff like them')
  await expect(feedback).not.toContainText('Not right')
  await editor.lessonPress('Next')

  // The people: each says who they are, and the Support Agent gets a line in business words.
  await expect(editor.lessonStep).toHaveText('The people')
  const described = editor.lessonCheck('Each person says who they are')
  const lines = editor.lessonCheck('Each of the three people has a line to Ride Platform')
  await expect(described).toContainText('Not done')
  for (const [person, words] of [
    ['Rider', 'Rents bikes by the minute with a phone.'],
    ['Fleet Technician', 'Mends bikes and brings them where riders want them.'],
  ] as const) {
    await editor.openEditForm(person)
    const form = page.getByRole('form', { name: 'Edit person' })
    await form.getByRole('textbox', { name: 'Description' }).fill(words)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toHaveCount(0)
  }
  await expect(lines).toContainText('Support Agent has no line to Ride Platform')
  // The Support Agent has no line yet, so is on the Overview only: drawn there, they come onto this view.
  await editor.backTo('Overview')
  await editor.openEditForm('Support Agent')
  const agent = page.getByRole('form', { name: 'Edit person' })
  await agent.getByRole('textbox', { name: 'Description' }).fill('Answers riders on the phone and pays money back.')
  await agent.getByRole('button', { name: 'Save' }).click()
  await editor.connect('Support Agent', 'Ride Platform', 'Looks up rides and refunds them in')
  await expect(described).not.toContainText('Not done')
  await expect(lines).not.toContainText('Not done')
  await editor.lessonPress('Next')

  // The systems around it: the sketch's two marked external, two more added with their lines.
  await expect(editor.lessonStep).toHaveText('The systems around it')
  const external = editor.lessonCheck('Each system of another company is marked external')
  const others = editor.lessonCheck('Ride Platform gets maps from the Map Service')
  await expect(external).toContainText('Not done')
  for (const [system, words] of [
    ['Payment Provider', 'Takes payments by card, for a fee.'],
    ['Push & SMS Service', 'Sends texts and push messages to phones.'],
  ] as const) {
    await editor.openEditForm(system)
    const form = page.getByRole('form', { name: 'Edit software system' })
    await form.getByRole('textbox', { name: 'Description' }).fill(words)
    await form.getByRole('checkbox', { name: 'External' }).check()
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toHaveCount(0)
  }
  await expect(others).toContainText('There is no software system Map Service yet')
  await editor.addElement('Software System', 'Map Service', { description: 'Street maps and bike routes, rented.', external: true })
  await editor.addElement('Software System', 'Journey Planner', { description: 'Plans trips across the city by bus, train and bike.', external: true })
  await editor.connect('Ride Platform', 'Map Service', 'Gets maps and routes from')
  await editor.connect('Journey Planner', 'Ride Platform', 'Reads where bikes are free from')
  await expect(external).not.toContainText('Not done')
  await expect(others).not.toContainText('Not done')

  // The System Context view shows them all, and the module ends with what to remember.
  await editor.lessonPress('Next')
  await expect(editor.lessonStep).toHaveText('Its title and its key')
  await editor.lessonPress('Next')
  await expect(editor.lessonWhere).toHaveText('Module 4 · System context · Step 7 of 7')
  await expect(editor.lesson.getByRole('region', { name: 'What to remember' })).toContainText('One system in the middle')
  await editor.lessonPress('Next')
  await expect(editor.lessonWhere).toHaveText('Module 5 · Boxes and arrows that explain themselves · Step 1 of 7')
  expect(consoleErrors).toEqual([])
})

test("J120 A jump to the deployment module, Do it for me through it, then the learner's own system in a workspace of its own", async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to Where it runs' }).click()
  await editor.lessonPress('Jump')
  await expect(editor.lessonWhere).toHaveText('Module 11 · Where it runs · Step 1 of 9')

  // Every step of the module: "Do it for me" where there is something to do, then Next.
  const next = editor.lesson.getByRole('button', { name: 'Next', exact: true })
  for (let step = 1; step <= 9; step++) {
    await expect(editor.lessonWhere).toHaveText(`Module 11 · Where it runs · Step ${step} of 9`)
    if (await editor.lesson.getByRole('button', { name: 'Do it for me' }).isVisible()) {
      await editor.lessonPress('Do it for me')
      await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
      await expect(next).toHaveAttribute('data-variant', 'default')
    }
    if (step === 9) await expect(editor.lesson.getByRole('region', { name: 'What to remember' })).toBeVisible()
    await next.click()
  }
  // The module built both environments and recorded why the locks are simulated in development.
  await expect(editor.views.filter({ hasText: 'Development' })).toHaveCount(1)
  await expect(editor.views.filter({ hasText: 'Live' })).toHaveCount(1)
  // An environment draws its nodes nested: a node's card shows the nodes inside it, as the
  // lesson has them, also at the zoom that shows the whole view.
  await editor.views.filter({ hasText: 'Development' }).click()
  await expect(editor.inside('Dev Workstation')).toHaveText(['Docker'])
  await expect(editor.inside('Dev Workstation').first()).toBeVisible()
  // A new module begins with no panel open beside the canvas, as the course is written.
  await expect(editor.lessonWhere).toHaveText('Module 12 · The landscape · Step 1 of 8')
  await expect(editor.decisionsPanel).toHaveCount(0)
  await editor.openDecisions()
  await expect(editor.decisions).toHaveCount(1)
  await page.keyboard.press('Escape')

  // The last module: the learner's own system, in a new workspace; Bike Share stays in the course's.
  await page.evaluate(() => window.localStorage.removeItem('drillgram.tour'))
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to Your turn' }).click()
  await expect(editor.lesson).toContainText('opens a new, empty workspace')
  await editor.lessonPress('Jump')
  await expect(editor.workspace).toContainText('My system')
  await expect(editor.lessonWhere).toHaveText('Module 17 · Your turn · Step 1 of 6')
  await expect(editor.cards).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Tour' })).toHaveCount(0)
  await editor.lessonPress('Next')

  // The system in focus, drawn by hand: its checks look at the shape only, not at what it is about.
  await expect(editor.lessonStep).toHaveText('The system in focus')
  await expect(editor.lessonChecks.filter({ hasText: 'Not done' }).first()).toContainText('There is no software system yet')
  await editor.addElement('Software System', 'Allotment Booking', { description: 'Lets gardeners of the town book and pay for allotments.' })
  await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
  await next.click()

  // The rest by "Do it for me": the example joins the learner's own system.
  for (const title of ['Who uses it', 'Its neighbours', 'Its containers']) {
    await expect(editor.lessonStep).toHaveText(title)
    await editor.lessonPress('Do it for me')
    await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
    await next.click()
  }
  await expect(editor.lessonWhere).toHaveText('Module 17 · Your turn · Step 6 of 6')
  await expect(editor.lesson.getByRole('region', { name: 'What to remember' })).toBeVisible()
  // The course's last step finishes it.
  await expect(next).toHaveCount(0)
  await editor.lessonPress('Finish')
  await expect(editor.lesson).toHaveCount(0)
  await expect(editor.workspace).toContainText('My system')

  // The course's workspace keeps Bike Share.
  await editor.openWorkspace(COURSE)
  await expect(editor.element('Ride Platform')).toBeVisible()
  await expect(editor.lesson).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J120 What stands around a frame stays outside it, done by hand, and the key lies over no card', async ({ page, editor, consoleErrors }) => {
  // On a tablet the card's More actions, small at the course's fit, lies under a neighbour's
  // handle, so Move into… is out of a finger's reach (the learner's report, #57): the touch work
  // puts More actions over the selected card. Take this out when that is merged.
  test.fixme(test.info().project.name === 'tablet', 'More actions out of reach on a tablet until the touch work of #57 is merged')
  await editor.open()
  await editor.startTutorial(COURSE)
  const jump = async (module: string) => {
    await editor.lessonWhere.click()
    await editor.lesson.getByRole('button', { name: `Jump to ${module}` }).click()
    await editor.lessonPress('Jump')
    await expect(editor.lessonWhere).toContainText(` · ${module} · Step 1 of `)
  }
  // On to a step by its title: "Do it for me" on each before it that has one, then Next.
  const goTo = async (title: string) => {
    while ((await editor.lessonStep.textContent()) !== title) {
      const doIt = editor.lesson.getByRole('button', { name: 'Do it for me' })
      if (await doIt.isVisible()) {
        await doIt.click()
        await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
      }
      await editor.lessonPress('Next')
    }
  }

  // The five containers of the sketch moved into Ride Platform one by one, as the lesson asks:
  // inside it, the people and the systems around them stand around its frame, none in it.
  await jump('One vocabulary')
  await goTo('Build the nesting')
  for (const name of ['Rider App', 'Ops Console', 'Ride API', 'Ride Store', 'Smart Lock']) await editor.moveInto(name, 'Ride Platform')
  await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
  await editor.drillDown('Ride Platform')
  await expect(editor.boundary).toBeVisible()
  for (const name of ['Rider', 'Fleet Technician', 'Payment Provider', 'Push & SMS Service']) {
    expect(await editor.apart(editor.element(name), editor.boundary), `${name} stands outside the frame`).toBe(true)
  }

  // "Show me" on the key lights the whole of it, the mark of a box with parts too.
  await jump('System context')
  await goTo('Its title and its key')
  await expect(editor.keyPanel.getByText('Has parts')).toBeVisible()
  await editor.lessonPress('Show me')
  await editor.expectShownMe(editor.keyPanel)
  await page.keyboard.press('Escape')

  // The key grows as each entry says what it means: then the diagram, shown whole, is shown again
  // beside it.
  await jump('Boxes and arrows that explain themselves')
  await goTo('What the key means')
  const everyCard = ['Support Agent', 'Rider', 'Fleet Technician', 'Journey Planner', 'Ride Platform', 'Map Service', 'Payment Provider', 'Push & SMS Service']
  const keyClear = async () => {
    for (const name of everyCard) expect(await editor.apart(editor.element(name), editor.keyPanel), `the key lies over ${name}`).toBe(true)
  }
  await editor.fitToScreen()
  await expect(keyClear).toPass()
  await editor.lessonPress('Do it for me')
  await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
  await expect(keyClear).toPass()
  expect(consoleErrors).toEqual([])
})
