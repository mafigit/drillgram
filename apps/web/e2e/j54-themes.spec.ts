import { test, expect } from './fixtures.ts'

// J54 Choose a theme: docs/journeys.md#j54-choose-a-theme
test('J54 The theme is chosen from a menu, applies at once and is kept', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const canvas = () => page.evaluate(() => getComputedStyle(document.querySelector('.vue-flow')!).backgroundColor)
  const choose = async (name: string) => {
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('menuitemradio', { name, exact: true }).click()
  }

  const light = await ground()

  // Six themes, the one in use ticked. (The menu also holds the colour preview of the canvas, a group of its own.)
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Theme' }).getByRole('menuitemradio')).toHaveText([
    /^Light/,
    /^Dark/,
    /^Solarized Light/,
    /^Solarized Dark/,
    /^Catppuccin Latte/,
    /^Catppuccin Mocha/,
  ])
  await expect(page.getByRole('menuitemradio', { name: 'Light', exact: true })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')

  // Solarized Dark: its ground (base03) under the app, and a card on its lighter ground (base02).
  await choose('Solarized Dark')
  await expect.poll(ground).toBe('rgb(0, 43, 54)')
  const card = editor.element('Online Shop').locator('.object-card')
  await expect(card).toHaveCSS('background-color', 'rgb(7, 54, 66)')
  await expect(page.locator('html')).toHaveClass(/dark/)
  const darkCanvas = await canvas()

  // Kept over a reload.
  await page.reload()
  await expect.poll(ground).toBe('rgb(0, 43, 54)')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await expect(page.getByRole('menuitemradio', { name: 'Solarized Dark' })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')

  // Solarized Light: base3 under the app, no dark theme any more.
  await choose('Solarized Light')
  await expect.poll(ground).toBe('rgb(253, 246, 227)')
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  expect(await canvas()).not.toBe(darkCanvas)

  // Catppuccin Mocha: its base under the app, a card on surface0, a dark theme.
  await choose('Catppuccin Mocha')
  await expect.poll(ground).toBe('rgb(30, 30, 46)')
  await expect(card).toHaveCSS('background-color', 'rgb(49, 50, 68)')
  await expect(page.locator('html')).toHaveClass(/dark/)

  // Catppuccin Latte: its base under the app, no dark theme.
  await choose('Catppuccin Latte')
  await expect.poll(ground).toBe('rgb(239, 241, 245)')
  await expect(page.locator('html')).not.toHaveClass(/dark/)

  // Back to the plain ones.
  await choose('Dark')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect.poll(ground).not.toBe('rgb(0, 43, 54)')
  await choose('Light')
  await expect.poll(ground).toBe(light)
  expect(consoleErrors).toEqual([])
})

// WCAG 2.2 AA (PRODUCT.md): the quiet text of every theme on every ground it stands on.
test('J54 Muted text keeps 4.5:1 in every theme', async ({ editor, page }) => {
  await editor.open()
  // An external system is drawn on the ground measured below.
  await editor.addElement('Software System', 'Card Processor', { external: true })
  const ground = (token: string) =>
    page.evaluate((name) => {
      const probe = document.body.appendChild(document.createElement('span'))
      probe.style.backgroundColor = `var(${name})`
      const colour = getComputedStyle(probe).backgroundColor
      probe.remove()
      return colour
    }, token)
  const externalCard = () => editor.element('Card Processor').evaluate((node) => getComputedStyle(node.querySelector('.object-card')!).backgroundColor)
  const contrasts = () =>
    page.evaluate(() => {
      // A canvas pixel turns any colour (oklch, hex) into sRGB.
      const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const probe = document.body.appendChild(document.createElement('span'))
      const rgb = (token: string) => {
        probe.style.color = `var(${token})`
        pixel.clearRect(0, 0, 1, 1)
        pixel.fillStyle = getComputedStyle(probe).color
        pixel.fillRect(0, 0, 1, 1)
        return [...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3)
      }
      const luminance = (colour: number[]) => {
        const [r, g, b] = colour.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
      }
      const text = luminance(rgb('--muted-foreground'))
      const ratios = Object.fromEntries(
        ['--background', '--card', '--muted', '--external', '--popover', '--canvas'].map((ground) => {
          const [a, b] = [text, luminance(rgb(ground))].sort((x, y) => y - x)
          return [ground, Math.round(((a! + 0.05) / (b! + 0.05)) * 100) / 100]
        }),
      )
      // An external card's ground stands apart from an internal card's.
      const [card, external] = [luminance(rgb('--card')), luminance(rgb('--external'))].sort((x, y) => y - x)
      probe.remove()
      return { ...ratios, apart: Math.round(((card! + 0.05) / (external! + 0.05)) * 100) / 100 }
    })
  for (const name of ['Light', 'Dark', 'Solarized Light', 'Solarized Dark', 'Catppuccin Latte', 'Catppuccin Mocha']) {
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('menuitemradio', { name, exact: true }).click()
    await expect(page.getByRole('menuitemradio')).toHaveCount(0)
    const { apart, ...ratios } = await contrasts()
    for (const [ground, ratio] of Object.entries(ratios)) expect(ratio, `${name}: ${ground}`).toBeGreaterThanOrEqual(4.5)
    // On near-black an external card's grey must still tell from a card of ours.
    if (name === 'Dark') expect(apart, `${name}: external against a card`).toBeGreaterThanOrEqual(1.35)
    expect(await externalCard(), name).toBe(await ground('--external'))
  }
})

test('J54 The canvas is previewed in greyscale or as a colour-blind reader sees it, in this browser only', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Person', 'Customer')
  const filter = (selector: string) => page.evaluate((s) => getComputedStyle(document.querySelector(s)!).filter, selector)
  const preview = async (name: string) => {
    await page.getByRole('button', { name: 'Theme' }).click()
    await page.getByRole('group', { name: 'Colour vision' }).getByRole('menuitemradio', { name, exact: true }).click()
  }

  // Full colour by default; the choices are greyscale and the three common deficiencies.
  await page.getByRole('button', { name: 'Theme' }).click()
  await expect(page.getByRole('group', { name: 'Colour vision' }).getByRole('menuitemradio')).toHaveText([
    /^Full colour/,
    /^Greyscale/,
    /^Red-blind \(protanopia\)/,
    /^Green-blind \(deuteranopia\)/,
    /^Blue-blind \(tritanopia\)/,
  ])
  await expect(page.getByRole('menuitemradio', { name: 'Full colour' })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')
  expect(await filter('.vue-flow')).toBe('none')

  // Greyscale: the canvas, with its cards and key, loses its hue; the app around it is as it was.
  await preview('Greyscale')
  await expect.poll(() => filter('.vue-flow')).toBe('grayscale(1)')
  expect(await filter('header')).toBe('none')
  // The Theme button says that a preview is on.
  await expect(page.getByRole('button', { name: 'Theme' })).toHaveAttribute('title', 'Theme: the canvas in greyscale')

  // A simulation of each deficiency, through a filter of its own.
  await preview('Red-blind (protanopia)')
  await expect.poll(() => filter('.vue-flow')).toContain('colour-vision-protanopia')
  await preview('Green-blind (deuteranopia)')
  await expect.poll(() => filter('.vue-flow')).toContain('colour-vision-deuteranopia')
  await preview('Blue-blind (tritanopia)')
  await expect.poll(() => filter('.vue-flow')).toContain('colour-vision-tritanopia')

  // A setting of this browser: kept over a reload, and no change of the workspace.
  await page.reload()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect.poll(() => filter('.vue-flow')).toContain('colour-vision-tritanopia')
  await editor.openHistory()
  await expect(editor.changes).toHaveCount(2)
  await editor.openHistory()

  await preview('Full colour')
  await expect.poll(() => filter('.vue-flow')).toBe('none')
  await expect(page.getByRole('button', { name: 'Theme' })).toHaveAttribute('title', 'Theme')
  expect(consoleErrors).toEqual([])
})
