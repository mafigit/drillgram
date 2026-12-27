import { test, expect } from './fixtures.ts'

// Updates are user-confirmed: the "New version available" prompt only appears when a new
// service worker is waiting. The waiting state itself is covered by ReloadPrompt.spec.ts.
// Service-worker inspection is reliable only in Chromium (spike #1).
test.skip(({ browserName }) => browserName !== 'chromium', 'Service-worker tests run in Chromium only')
// About the service worker: it runs here (blocked in the other journeys, playwright.config.ts).
test.use({ serviceWorkers: 'allow' })

test('no update prompt on first load', async ({ page, editor, consoleErrors }) => {
  // The first version that runs, noted as it begins to.
  await page.addInitScript(() => {
    Object.assign(window, { firstVersion: navigator.serviceWorker.ready.then(({ active }) => active) })
  })
  await editor.open()

  // The prompt is for a newer version. The browser is asked to look for one: it does so after all it
  // was asked before, so one that was on its way is there by then. None is being installed, none waits,
  // and none has taken over: no prompt can still come.
  expect(
    await page.evaluate(async () => {
      const first = await (window as unknown as { firstVersion: Promise<ServiceWorker | null> }).firstVersion
      const registration = await navigator.serviceWorker.ready
      await registration.update()
      const { active, installing, waiting } = registration
      return { runs: first !== null, isTheFirst: active === first, installing: installing?.state, waiting: waiting?.state }
    }),
  ).toEqual({ runs: true, isTheFirst: true, installing: undefined, waiting: undefined })
  await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0)
  await expect(page.getByText('New version available')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
