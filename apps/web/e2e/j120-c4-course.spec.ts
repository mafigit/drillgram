import { test, expect } from './fixtures.ts'

// J120 C4 course: docs/journeys.md#j120-c4-course
// The C4 course (apps/web/src/tutorials/c4/): module 3 by hand, a jump to module 10 and "Do it for
// me" through it, then the last module, the learner's own system in a new workspace. The panel
// counts modules from 1, the course's files from 0: module 3 is "Module 4" there.

const COURSE = 'The C4 model'

test('J120 The C4 course is offered by Courses, and its System Context module is done by hand', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.learn()
  const card = editor.tutorials.getByRole('article', { name: COURSE })
  await expect(card).toContainText('About 3 hours, over several sittings')
  await expect(card).not.toContainText('Being written')
  await editor.tutorials.getByRole('button', { name: `Start ${COURSE}` }).click()
  await expect(editor.workspace).toContainText(COURSE)
  await expect(editor.lessonWhere).toHaveText('Module 1 of 17 · How this course works · Step 1 of 5')
  await expect(editor.element('Rider')).toBeVisible()
  // The header keeps the step's count whole, however long the module's title (#57).
  const count = editor.lessonWhere.getByText(/^Step 1 of \d+$/)
  await expect(count).toBeVisible()
  expect((await count.boundingBox())!.x + (await count.boundingBox())!.width).toBeLessThanOrEqual((await editor.lessonWhere.boundingBox())!.x + (await editor.lessonWhere.boundingBox())!.width)

  // A jump to the System Context module: its start in place of the diagram.
  await editor.lessonWhere.click()
  await expect(editor.lesson.getByRole('list', { name: 'Modules' }).getByRole('listitem')).toHaveCount(17)
  await editor.lesson.getByRole('button', { name: 'Jump to System context' }).click()
  await editor.lessonPress('Jump')
  await expect(editor.lessonWhere).toHaveText('Module 4 of 17 · System context · Step 1 of 7')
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
  await expect(feedback).toContainText('Their line writes itself')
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
  await expect(editor.lessonWhere).toHaveText('Module 4 of 17 · System context · Step 7 of 7')
  await expect(editor.lesson.getByRole('region', { name: 'What to remember' })).toContainText('One system in the middle')
  await editor.lessonPress('Next')
  await expect(editor.lessonWhere).toHaveText('Module 5 of 17 · Boxes and arrows that explain themselves · Step 1 of 7')
  expect(consoleErrors).toEqual([])
})

test("J120 A jump to the deployment module, Do it for me through it, then the learner's own system in a workspace of its own", async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to Where it runs' }).click()
  await editor.lessonPress('Jump')
  await expect(editor.lessonWhere).toHaveText('Module 11 of 17 · Where it runs · Step 1 of 9')

  // Every step of the module: "Do it for me" where there is something to do, then Next.
  const next = editor.lesson.getByRole('button', { name: 'Next', exact: true })
  for (let step = 1; step <= 9; step++) {
    await expect(editor.lessonWhere).toHaveText(`Module 11 of 17 · Where it runs · Step ${step} of 9`)
    if ((await editor.lesson.getByRole('button', { name: 'Do it for me' }).isVisible()) && (await editor.lesson.getByRole('button', { name: 'Do it for me' }).isEnabled())) {
      await editor.lessonPress('Do it for me')
      await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
      await expect(next).toHaveAttribute('data-variant', 'default')
    }
    if (step === 9) await expect(editor.lesson.getByRole('region', { name: 'What to remember' })).toBeVisible()
    if (step === 4) await expect(editor.decisionsPanel).toBeVisible()
    await editor.lessonNext()
    // The decisions the simulator's step opened go when the lesson moves on: they covered the
    // Live environment's steps (#62).
    if (step === 4) await expect(editor.decisionsPanel).toHaveCount(0)
  }
  // The module built both environments and recorded why the locks are simulated in development.
  await expect(editor.views.filter({ hasText: 'Development' })).toHaveCount(1)
  await expect(editor.views.filter({ hasText: 'Live' })).toHaveCount(1)
  // An environment draws its nodes nested: a node's card shows the nodes inside it, as the
  // lesson has them, also at the zoom that shows the whole view.
  await editor.goToView('Development')
  await expect(editor.inside('Dev Workstation')).toHaveText(['Docker'])
  await expect(editor.inside('Dev Workstation').first()).toBeVisible()
  // Live too, the last tab, on a tablet past the edge of the strip's room: reached by its buttons (#59).
  await editor.goToView('Live')
  await expect(editor.element('Cloud Region')).toBeVisible()
  await expect(editor.inside('Cloud Region').first()).toBeVisible()
  // A new module begins with no panel open beside the canvas, as the course is written.
  await expect(editor.lessonWhere).toHaveText('Module 12 of 17 · The landscape · Step 1 of 8')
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
  await expect(editor.workspace).toContainText('The C4 model: your system')
  await expect(editor.lessonWhere).toHaveText('Module 17 of 17 · Your turn · Step 1 of 6')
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
    // Its containers drawn, inside the system: its people and its neighbour stand around the
    // frame, none in it, as the course teaches for Bike Share.
    if (title === 'Its containers') {
      await expect(editor.boundary).toBeVisible()
      for (const name of ['Member', 'Librarian', 'Mail Service']) {
        await expect.poll(() => editor.apart(editor.element(name), editor.boundary), `${name} stands outside the frame`).toBe(true)
      }
    }
    await next.click()
  }
  await expect(editor.lessonWhere).toHaveText('Module 17 of 17 · Your turn · Step 6 of 6')
  await expect(editor.lesson.getByRole('region', { name: 'What to remember' })).toBeVisible()
  // The course's last step finishes it.
  await expect(next).toHaveCount(0)
  await editor.lessonPress('Finish')
  // The end of the course, and says so (#57); steps skipped above are still open (J159).
  await expect(editor.lesson.getByRole('heading', { name: 'You reached the end' })).toBeVisible()
  await editor.lessonPress('Close the lesson')
  await expect(editor.lesson).toHaveCount(0)
  await expect(editor.workspace).toContainText('The C4 model: your system')

  // The course's workspace keeps Bike Share.
  await editor.openWorkspace(COURSE)
  await expect(editor.element('Ride Platform')).toBeVisible()
  await expect(editor.lesson).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J120 The Compose file a step shows is copied with one press', async ({ page, editor, consoleErrors }) => {
  // What the page hands the clipboard, kept here: WebKit lets no test read the clipboard back.
  await page.addInitScript(() => {
    const copied: string[] = []
    Object.assign(window, { copied })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
  })
  await editor.open()
  await editor.startTutorial(COURSE)
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to Working at scale' }).click()
  await editor.lessonPress('Jump')
  // On to the step that compares with Compose, by its title: Next, past what is not done.
  const anyway = editor.lesson.getByRole('button', { name: 'Continue anyway', exact: true })
  for (let press = 0; press < 12 && (await editor.lessonStep.textContent()) !== 'Compare with what runs'; press++) {
    const where = (await editor.lessonWhere.textContent())!
    await editor.lessonPress('Next')
    await expect(editor.lessonWhere.filter({ hasNotText: where }).or(anyway)).toBeVisible()
    if (await anyway.isVisible()) await anyway.click()
    await expect(editor.lessonWhere).not.toHaveText(where)
  }
  await expect(editor.lessonStep).toHaveText('Compare with what runs')

  // The file under the text has a button of its own: pressed, the file is on the clipboard, and it says so.
  const code = editor.lesson.getByRole('code').filter({ hasText: 'services:' })
  await expect(code).toBeVisible()
  const copy = editor.lesson.getByRole('button', { name: 'Copy', exact: true })
  await copy.click()
  await expect(editor.lesson.getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
  const copied = await page.evaluate(() => (window as unknown as { copied: string[] }).copied)
  expect(copied).toEqual([(await code.textContent())!.replace(/\n$/, '')])
  expect(copied[0]).toContain('services:')
  expect(consoleErrors).toEqual([])
})

test('J120 What stands around a frame stays outside it, done by hand, and the key lies over no card', async ({ page, editor, consoleErrors }) => {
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
      if ((await doIt.isVisible()) && (await doIt.isEnabled())) {
        await doIt.click()
        await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
      }
      await editor.lessonNext()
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

test('J120 "Do it for me" shows the view in greyscale, and the next step is in full colour again', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to Notation in depth' }).click()
  await editor.lessonPress('Jump')
  const next = editor.lesson.getByRole('button', { name: 'Next', exact: true })
  const previewed = async (name: string) => {
    await editor.moreButton.click()
    await expect(page.getByRole('group', { name: 'Colour vision' }).getByRole('menuitemradio', { name, exact: true })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')
  }
  await next.click()
  await expect(editor.lessonStep).toHaveText('One colour, one meaning')
  await editor.lessonPress('Do it for me')
  await expect(next).toHaveAttribute('data-variant', 'default')
  await next.click()

  // The step asks for a look without colour: "Do it for me" shows it, and the step is done.
  await expect(editor.lessonStep).toHaveText('Without colour')
  await editor.lessonPress('Do it for me')
  await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
  await previewed('Greyscale')
  // The lesson goes on in full colour, as the text asks the learner to choose again; the step stays done.
  await next.click()
  await expect(editor.lessonStep).toHaveText('Even sizes')
  await previewed('Full colour')
  await editor.lessonPress('Back')
  await expect(editor.lessonStep).toHaveText('Without colour')
  await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J120 The key lies over no card of a container view shown whole, on a tablet too', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to From the lock to its readers' }).click()
  await editor.lessonPress('Jump')
  // On to the step that moves the telemetry out of Ride Platform: its container view, shown whole.
  while ((await editor.lessonStep.textContent()) !== 'A system of its own') {
    const doIt = editor.lesson.getByRole('button', { name: 'Do it for me' })
    if ((await doIt.isVisible()) && (await doIt.isEnabled())) {
      await doIt.click()
      await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
    }
    await editor.lessonNext()
  }
  await expect(editor.element('Ride API')).toBeVisible()
  // As the step opens it, shown whole: the key, unfolded in its corner beside the lesson, lies over
  // no card, and every card is on the canvas.
  await expect(async () => {
    const [key, canvas] = [await editor.keyPanel.boundingBox(), await editor.canvas.boundingBox()]
    if (!key || !canvas) throw new Error('The key or the canvas is not there')
    const [covered, off]: string[][] = [[], []]
    for (const card of await editor.cards.all()) {
      const box = await card.boundingBox()
      const name = (await card.getAttribute('aria-label')) ?? '?'
      if (!box) continue
      if (!(box.x + box.width <= key.x || key.x + key.width <= box.x || box.y + box.height <= key.y || key.y + key.height <= box.y)) covered.push(name)
      if (box.x < canvas.x || box.y < canvas.y || box.x + box.width > canvas.x + canvas.width || box.y + box.height > canvas.y + canvas.height) off.push(name)
    }
    expect(covered, 'cards under the key').toEqual([])
    expect(off, 'cards off the canvas').toEqual([])
  }).toPass()
  expect(consoleErrors).toEqual([])
})

test('J120 Shown whole, the course\'s views keep their cards clear of the floating controls, centred in the room left, and names whole', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  const jump = async (module: string, title: string) => {
    await editor.lessonWhere.click()
    await editor.lesson.getByRole('button', { name: `Jump to ${module}` }).click()
    await editor.lessonPress('Jump')
    await expect(editor.lessonWhere).toContainText(` · ${module} · Step 1 of `)
    while ((await editor.lessonStep.textContent()) !== title) {
      const doIt = editor.lesson.getByRole('button', { name: 'Do it for me' })
      if ((await doIt.isVisible()) && (await doIt.isEnabled())) {
        await doIt.click()
        await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
      }
      await editor.lessonNext()
    }
  }
  const controls = { 'Model views': editor.modelViewsButton, zoom: page.getByRole('button', { name: 'Zoom out' }), fit: page.getByRole('button', { name: 'Fit to screen' }) }

  // The landscape with its frames, shown whole: no card under the buttons bottom right (#62).
  await jump('The landscape', 'A frame for each organisation')
  await editor.lessonPress('Do it for me')
  await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
  await editor.fitToScreen()
  await expect(async () => expect(await editor.outOfSight(await editor.cards.all(), controls)).toEqual([])).toPass()

  // The sketch, wider than the canvas is high: shown whole, it stands in the middle of the room
  // the title above and the key and the controls below leave, not low with the room above it empty.
  await jump('One vocabulary', 'Build the nesting')
  await editor.fitToScreen()
  await expect(async () => {
    const [canvas, title] = [(await editor.canvas.boundingBox())!, (await page.locator('.view-title-panel').boundingBox())!]
    const below = [(await editor.keyPanel.boundingBox())!, (await editor.modelViewsButton.boundingBox())!, (await page.getByRole('toolbar', { name: 'Diagram tools' }).boundingBox())!]
    const cards = await Promise.all((await editor.cards.all()).map(async (card) => (await card.boundingBox())!))
    const [top, bottom] = [Math.min(...cards.map((c) => c.y)), Math.max(...cards.map((c) => c.y + c.height))]
    const [left, right] = [Math.min(...cards.map((c) => c.x)), Math.max(...cards.map((c) => c.x + c.width))]
    // What stands under the diagram, not beside it.
    const free = Math.min(canvas.y + canvas.height, ...below.filter((box) => box.x < right && left < box.x + box.width).map((box) => box.y))
    const [above, under] = [top - (title.y + title.height), free - bottom]
    expect(under, 'room between the diagram and what stands below it').toBeGreaterThanOrEqual(0)
    expect(above - under, 'the room above the diagram less the room under it').toBeLessThanOrEqual(48)
  }).toPass()

  // The code a tool drew: twenty class cards, shown whole; no name broken so that a line keeps
  // fewer than 3 letters of a word ("Mon" / "ey").
  await jump('Code', 'What the tool drew')
  await editor.fitToScreen()
  await expect(editor.canvas.locator('.vue-flow.is-far')).toHaveCount(1)
  await expect.poll(() => editor.namesWithStrandedLetters()).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('J120 Shown whole on a laptop beside the lesson, the views with room for their line labels show them, large enough to read', async ({ page, editor, consoleErrors }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await editor.open()
  await editor.startTutorial(COURSE)
  const jump = async (module: string, title: string) => {
    await editor.lessonWhere.click()
    await editor.lesson.getByRole('button', { name: `Jump to ${module}` }).click()
    await editor.lessonPress('Jump')
    await expect(editor.lessonWhere).toContainText(` · ${module} · Step 1 of `)
    while ((await editor.lessonStep.textContent()) !== title) {
      const doIt = editor.lesson.getByRole('button', { name: 'Do it for me' })
      if ((await doIt.isVisible()) && (await doIt.isEnabled())) {
        await doIt.click()
        await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
      }
      await editor.lessonNext()
    }
  }
  const labels = editor.canvas.getByTestId('relationship').locator('.vue-flow__edge-text')
  /** The labels shown and their letters' size on the screen: the font's size as large as the diagram is drawn there. */
  const shown = () =>
    labels.evaluateAll((all) =>
      all.map((text) => {
        const box = text.getBoundingClientRect()
        const size = parseFloat(getComputedStyle(text).fontSize) * ((text as SVGGraphicsElement).getScreenCTM()?.a ?? 0)
        return { text: text.textContent, size: box.width > 0 ? Math.round(size * 10) / 10 : 0 }
      }),
    )
  // The System Context view with its people and neighbours (about 0.6), the landscape with the
  // systems of the other teams (about 0.35), and the Live environment (just under 0.7).
  for (const [module, title, view] of [
    ['System context', 'Its title and its key', 'System Context View: Ride Platform'],
    ['The landscape', 'Who uses what', 'System Landscape View: Overview'],
    ['Where it runs', 'What goes on it?', 'Deployment View: Overview - Live'],
  ] as const) {
    await jump(module, title)
    await expect(editor.heading).toHaveText(view)
    await editor.fitToScreen()
    const zoom = await editor.canvas.evaluate((canvas) => Number(getComputedStyle(canvas.querySelector('.vue-flow')!).getPropertyValue('--zoom')))
    expect(zoom, view).toBeLessThan(0.7)
    await expect(labels.first()).toBeAttached()
    // Each label shown reads, its words without the technology (#77); one with no room beside its
    // line waits (#79), and most of them have room.
    await expect.poll(async () => (await shown()).filter((label) => label.size > 0 && label.size < 10 - 0.05), view).toEqual([])
    await expect.poll(async () => { const all = await shown(); return all.filter((label) => label.size > 0).length * 2 > all.length }, view).toBe(true)
  }
  expect(consoleErrors).toEqual([])
})

test('J120 Shown whole beside the lesson, on a laptop and on a tablet, the opened Cloud Region and Kubernetes Cluster say the names of their cards at 12 px or more', async ({ page, editor, hasTouch, consoleErrors }) => {
  // A laptop's 1280×720; the tablet as it is, upright (its canvas some 480 px wide beside the lesson).
  if (!hasTouch) await page.setViewportSize({ width: 1280, height: 720 })
  await editor.open()
  await editor.startTutorial(COURSE)
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to Where it runs' }).click()
  await editor.lessonPress('Jump')
  // On to the step after the live instances, each step done by "Do it for me".
  while ((await editor.lessonStep.textContent()) !== 'What goes on it?') {
    const doIt = editor.lesson.getByRole('button', { name: 'Do it for me' })
    if ((await doIt.isVisible()) && (await doIt.isEnabled())) {
      await doIt.click()
      await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
    }
    await editor.lessonNext()
  }
  // The Live environment, and the region opened as the lesson has the learner open it.
  await editor.goToView('Live')
  await editor.drillDown('Cloud Region')
  await expect(editor.heading).toHaveText(/: Cloud Region$/)
  // On a tablet with the key folded, as it starts there (J8): unfolded, the key takes the lower
  // half of the canvas, and the region with the cards around it is too tall to read above it (#66).
  const fold = editor.keyPanel.getByRole('button', { name: 'Key', exact: true })
  if (hasTouch) await fold.click()
  await editor.fitToScreen()
  const region = ['DNS', 'Load Balancer', 'CDN', 'Kubernetes Cluster', 'Managed PostgreSQL', 'Managed MQTT Broker', 'Object Storage']
  for (const name of region) await expect(editor.element(name)).toBeVisible()
  // Each name's letters on the screen: its font's size as large as the diagram is drawn there. Far
  // out a name is 12 px of the screen (main.css `.is-far`) only where the card can hold it.
  const small = () =>
    editor.canvas.locator('[data-card-name]').evaluateAll((names) =>
      names.flatMap((name) => {
        const zoom = Number(getComputedStyle(name.closest('.vue-flow')!).getPropertyValue('--zoom'))
        const size = Math.round(parseFloat(getComputedStyle(name).fontSize) * zoom * 10) / 10
        return size < 12 - 0.05 ? [`${name.textContent} ${size} px`] : []
      }),
    )
  await expect.poll(small, 'Cloud Region').toEqual([])
  if (hasTouch) await fold.click()
  // The cluster in it, opened too, with what its pods are connected to around its frame (#66).
  await editor.drillDown('Kubernetes Cluster')
  await expect(editor.heading).toHaveText(/: Kubernetes Cluster$/)
  await editor.fitToScreen()
  for (const name of ['Ride API Pod', 'Lock Gateway Pod']) await expect(editor.element(name)).toBeVisible()
  await expect.poll(small, 'Kubernetes Cluster').toEqual([])
  expect(consoleErrors).toEqual([])
})

test('J120 Shown whole beside the lesson, what runs inside the Live environment\'s nodes reads at 10 px or more, or says how many', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.startTutorial(COURSE)
  await editor.lessonWhere.click()
  await editor.lesson.getByRole('button', { name: 'Jump to Where it runs' }).click()
  await editor.lessonPress('Jump')
  while ((await editor.lessonStep.textContent()) !== 'What goes on it?') {
    const doIt = editor.lesson.getByRole('button', { name: 'Do it for me' })
    if ((await doIt.isVisible()) && (await doIt.isEnabled())) {
      await doIt.click()
      await expect(editor.lessonChecks.filter({ hasText: 'Not done' })).toHaveCount(0)
    }
    await editor.lessonNext()
  }
  const lists = editor.canvas.getByRole('list', { name: 'Inside' })
  /**
   * What a node's card shows of what runs inside it, where it cannot be read: letters under 10 px
   * of the screen (the font's size as large as the diagram is drawn there), a name cut short, or a
   * box the card cuts off. What only a screen reader reads (clipped out of sight) is not shown.
   */
  const unreadable = () =>
    lists.evaluateAll((all) =>
      all.flatMap((list) => {
        const card = list.closest('.vue-flow__node')!
        const name = card.querySelector('[data-card-name]')?.textContent ?? '?'
        const zoom = Number(getComputedStyle(list.closest('.vue-flow')!).getPropertyValue('--zoom'))
        const edge = card.getBoundingClientRect()
        return [...list.querySelectorAll('li')].flatMap((item) => {
          const box = item.getBoundingClientRect()
          if (box.width * box.height === 0 || [item, list].some((part) => getComputedStyle(part).clipPath !== 'none')) return []
          const size = Math.round(parseFloat(getComputedStyle(item).fontSize) * zoom * 10) / 10
          if (size < 10 - 0.05) return [`${name}: "${item.textContent}" ${size} px`]
          if (item.scrollWidth > item.clientWidth + 1) return [`${name}: "${item.textContent}" cut short`]
          if (box.top < edge.top || box.bottom > edge.bottom || box.left < edge.left || box.right > edge.right) return [`${name}: "${item.textContent}" off its card`]
          return []
        })
      }),
    )
  // The Live environment shown whole (about 0.7 on a laptop), then the region opened as the
  // lesson has the learner open it (about 0.4).
  await editor.goToView('Live')
  await editor.fitToScreen()
  await expect(lists.first()).toBeAttached()
  await expect.poll(unreadable, 'Live').toEqual([])
  await editor.drillDown('Cloud Region')
  await expect(editor.heading).toHaveText(/: Cloud Region$/)
  await editor.fitToScreen()
  await expect(lists.first()).toBeAttached()
  await expect.poll(unreadable, 'Cloud Region').toEqual([])
  // What a card has no room for, the bar over it names when it is selected.
  await editor.element('Kubernetes Cluster').click()
  await expect(page.getByRole('toolbar', { name: 'Selected card' })).toContainText('Inside: Ride API Pod, Lock Gateway Pod')
  expect(consoleErrors).toEqual([])
})
