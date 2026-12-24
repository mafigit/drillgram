import { expect } from '@playwright/test'
import type { Download, ElementHandle, Locator, Page } from '@playwright/test'
import { TODAYS_CANVAS, type CanvasParts } from '../support/canvas.ts'

// Page object for the diagram editor, so journey tests read like the steps a user takes.
// Selector convention (docs/agents/testing.md): role and accessible name first; `data-testid`
// only for canvas elements that have no accessible name.
// The editor features do not exist yet: each feature issue adjusts the helper it needs while
// turning its journey into a real test.

export type ElementKind = 'Box' | 'Person' | 'Software System' | 'Container' | 'Component' | 'Infrastructure Node' | 'Deployment Node'
/** What C4 asks an element to say besides its name. */
type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export type ElementDetails = { description?: string; technology?: string; external?: boolean }
export type ExportFormat = 'PNG' | 'SVG' | 'Mermaid' | 'D2' | 'PlantUML' | 'XMI' | 'SysML v2' | 'Viewer' | 'LLM'
export type DiagramKind = 'System Landscape' | 'Free-form'
/** The parts of a transition of a state machine (J105), each in a field of its own. */
/** The entries of "Model views" (J98), in their order. */
/** The entries of "Model views" (J98) in any workspace; "New sequence diagram" joins them where UML is in use (J117). */
export const MODEL_VIEWS = ['Dependency matrix', 'Model graph', 'Model tree', 'Tags and perspectives', 'Decisions'] as const
export type ModelView = (typeof MODEL_VIEWS)[number] | 'New sequence diagram' | 'Requirements'
export type TransitionParts = { trigger?: string; guard?: string; effect?: string }
/** What a marker of hints on a card or a line is called: "Hint: …", or "2 hints: …" (J87). */
const HINT_MARK = /^(Hint|\d+ hints): /

/** What of a painted card is the outline of its shape, or its rectangle: what comes first of it, but for its shadow. */
const OUTLINE = ':is(rect, path, ellipse, circle):not([data-part], [data-part] *, [fill-opacity="0.035"])'

/** The letters of each line of a text, as the browser broke it. */
function linesOfText(name: Element): string[] {
  const rows = new Map<number, string>()
  const walker = document.createTreeWalker(name, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? ''
    for (let at = 0; at < text.length; at++) {
      if (/\s/.test(text[at]!)) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + 1)
      const box = range.getBoundingClientRect()
      if (box.height === 0) continue
      const row = Math.round(box.top)
      rows.set(row, (rows.get(row) ?? '') + text[at])
    }
  }
  return [...rows.values()]
}

export class DiagramEditor {
  readonly canvas: Locator
  readonly breadcrumb: Locator
  /**
   * The scope of the open diagram, as its title names it: "Online Shop", "Online Shop - Runtime".
   * The title says the type of the diagram before it (J93), as `heading` has it.
   */
  readonly title: Locator
  /** The title of the open diagram: in C4 its type and scope, "Container View: Online Shop" (J93), else its name. */
  readonly heading: Locator
  /** The key (legend) of the open diagram. */
  readonly key: Locator
  /** The button that says which workspace is open, and opens the workspaces. */
  readonly workspace: Locator

  /** `parts`: what the canvas is made of (support/canvas.ts). Nothing else says which canvas is there. */
  constructor(readonly page: Page, private readonly parts: CanvasParts = TODAYS_CANVAS) {
    this.canvas = page.getByRole('application', { name: 'Diagram canvas' })
    this.breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' })
    // The view's title, on the canvas: a lesson beside it has a heading of the same level (J159).
    this.heading = this.canvas.getByRole('heading', { level: 2 })
    this.title = this.heading.getByTestId('view-scope')
    this.key = page.getByRole('list', { name: 'Key' })
    this.workspace = page.getByRole('button', { name: /^Workspace: / })
  }

  /**
   * Opens the app: its own address is Home (J132), where the workspace opened last is the first
   * under "Recent" (a new user's only one), which opens in the editor.
   */
  async open(): Promise<void> {
    await this.page.goto('/')
    await this.page.getByRole('list', { name: 'Recent', exact: true }).getByRole('link').first().click()
    await this.page.waitForURL(/\/w\/[^/]+/)
  }

  /** The card of the tour (J63): what a step says, and its buttons. */
  get tour(): Locator {
    return this.page.getByRole('dialog', { name: 'Tour' })
  }

  /** The name of the tour's step that is shown. */
  get tourStep(): Locator {
    return this.tour.getByRole('heading')
  }

  /**
   * Notes, in every frame from now on, where the tour's card stands while it shows the step of
   * this title (#92): read them with `tourCardPlaces`. A card that moves once shown is a "Next" a
   * quick press misses.
   */
  async watchTourCard(title: string): Promise<void> {
    await this.page.evaluate((title) => {
      const places: string[] = []
      ;(window as unknown as { tourCardPlaces: string[] }).tourCardPlaces = places
      const note = () => {
        const card = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Tour"]')
        if (card && getComputedStyle(card).visibility !== 'hidden' && card.querySelector('h1, h2, h3')?.textContent?.trim() === title) {
          const { x, y } = card.getBoundingClientRect()
          const place = `${Math.round(x)},${Math.round(y)}`
          if (places.at(-1) !== place) places.push(place)
        }
        requestAnimationFrame(note)
      }
      requestAnimationFrame(note)
    }, title)
  }

  /** The places the tour's card stood at since `watchTourCard`, each once, in their order. */
  async tourCardPlaces(): Promise<string[]> {
    return this.page.evaluate(() => (window as unknown as { tourCardPlaces: string[] }).tourCardPlaces)
  }

  /** Notes from now on each place the bar over the selected card stands at, frame by frame: read them with `cardBarPlaces`. */
  async watchCardBar(): Promise<void> {
    await this.page.evaluate(() => {
      const places: string[] = []
      ;(window as unknown as { cardBarPlaces: string[] }).cardBarPlaces = places
      const note = () => {
        const bar = document.querySelector<HTMLElement>('[role="toolbar"][aria-label="Selected card"]')
        if (bar?.checkVisibility({ visibilityProperty: true })) {
          const { x, y } = bar.getBoundingClientRect()
          const place = `${Math.round(x)},${Math.round(y)}`
          if (places.at(-1) !== place) places.push(place)
        }
        requestAnimationFrame(note)
      }
      requestAnimationFrame(note)
    })
  }

  /** The places the bar over the selected card stood at since `watchCardBar`, in their order. */
  async cardBarPlaces(): Promise<string[]> {
    return this.page.evaluate(() => (window as unknown as { cardBarPlaces: string[] }).cardBarPlaces)
  }

  /** Press a button of the tour's card: "Next", "Back", "Start the tour". */
  async tourPress(name: string): Promise<void> {
    await this.tour.getByRole('button', { name, exact: true }).click()
  }

  /**
   * Whether the tour's light is on something: its frame is around every one of them, close,
   * and all of it is on the screen.
   */
  async expectTourPointsAt(...targets: Locator[]): Promise<void> {
    const spotlight = this.page.getByTestId('tour-spotlight')
    await expect(async () => {
      const light = await spotlight.boundingBox()
      const boxes = await Promise.all(targets.map((target) => target.boundingBox()))
      if (!light || boxes.some((box) => !box)) throw new Error('The light or what it should be on is not there')
      const found = boxes.filter((box) => box !== null)
      const left = Math.min(...found.map((box) => box.x))
      const top = Math.min(...found.map((box) => box.y))
      const right = Math.max(...found.map((box) => box.x + box.width))
      const bottom = Math.max(...found.map((box) => box.y + box.height))
      // The frame leaves a few pixels of air around what it shows.
      const AIR = 12
      for (const [edge, of] of [[left - light.x, 'left'], [top - light.y, 'top'], [light.x + light.width - right, 'right'], [light.y + light.height - bottom, 'bottom']] as const) {
        expect(edge, `the ${of} edge`).toBeGreaterThanOrEqual(0)
        expect(edge, `the ${of} edge`).toBeLessThanOrEqual(AIR)
      }
    }).toPass()
    // The card that speaks is beside it, not on it.
    const [card, light] = [await this.tour.boundingBox(), await spotlight.boundingBox()]
    if (!card || !light) throw new Error('The tour is not there')
    const apart = card.x + card.width <= light.x || card.x >= light.x + light.width || card.y + card.height <= light.y || card.y >= light.y + light.height
    expect(apart, 'the card stands beside what it points at').toBe(true)
  }

  /** Take the tour (J63) from the header's menu "More", from any workspace. */
  async takeTheTourFromMore(): Promise<void> {
    await this.moreButton.click()
    await this.page.getByRole('menuitem', { name: 'Take the tour' }).click()
    await expect(this.tourStep).toHaveText('Welcome to Drillgram')
  }

  /** The round handle a line is dragged from, on an element's card: found once a line can be drawn (`takesHands`). */
  connectionHandle(name: string): Locator {
    return this.canvas.locator(this.parts.movable).getByRole('group', { name, exact: true }).getByTestId('connection-handle')
  }

  /**
   * The handle on an element's card is shown (not see-through) and at least this big on the screen,
   * to half a pixel: grown by the zoom (main.css `.tour-handle`), it is 16 px less a rounding.
   */
  async expectHandleShown(name: string, size = 16): Promise<void> {
    const handle = this.connectionHandle(name)
    await expect(handle).toBeVisible()
    await expect.poll(() => handle.evaluate((shown) => getComputedStyle(shown).opacity), `the handle of ${name} is drawn`).toBe('1')
    const shown = async () => {
      const box = await handle.boundingBox()
      return Math.min(box?.width ?? 0, box?.height ?? 0)
    }
    await expect.poll(shown, `the handle of ${name} on the screen`).toBeGreaterThanOrEqual(size - 0.5)
  }

  /** The names of the user's workspaces, as the workspace menu (J58) lists them. */
  async workspaceNames(): Promise<string[]> {
    await this.workspace.click()
    const items = this.page.getByRole('menuitemradio')
    await expect(items.first()).toBeVisible()
    const names = (await items.allInnerTexts()).map((name) => name.trim())
    await this.page.keyboard.press('Escape')
    await expect(items).toHaveCount(0)
    return names
  }

  /** Which of the things given lie under the card of the tour, by their names; empty when none does. */
  async underTheTour(things: Locator[]): Promise<string[]> {
    const card = await this.tour.boundingBox()
    if (!card) throw new Error('The tour is not there')
    const found: string[] = []
    for (const thing of things) {
      const box = await thing.boundingBox()
      if (box && box.x < card.x + card.width && card.x < box.x + box.width && box.y < card.y + card.height && card.y < box.y + box.height) {
        found.push((await thing.getAttribute('aria-label')) ?? 'something')
      }
    }
    return found
  }

  async connectAgent(): Promise<{ url: string; token: string }> {
    await this.page.getByRole('button', { name: 'Connect agent' }).click()
    const dialog = this.page.getByRole('dialog', { name: 'Connect agent' })
    await dialog.getByRole('button', { name: 'Start sharing' }).click()
    const url = dialog.getByLabel('MCP URL')
    await expect(url).toHaveValue(/\/mcp$/)
    const connection = { url: await url.inputValue(), token: await dialog.getByLabel('Bearer token').inputValue() }
    await this.page.keyboard.press('Escape')
    return connection
  }

  async checkAgentSetup(url: string, token: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Agent sharing active' }).click()
    const dialog = this.page.getByRole('dialog', { name: 'Connect agent' })
    await expect(dialog.getByRole('tabpanel', { name: 'Claude' })).toContainText('Request headers')
    await expect(dialog.getByRole('tabpanel', { name: 'Claude' })).toContainText('Authorization')

    for (const [client, command] of [['Codex', 'codex mcp add'], ['Claude Code', 'claude mcp add-json']] as const) {
      await dialog.getByRole('tab', { name: client, exact: true }).click()
      const setup = dialog.getByRole('tabpanel', { name: client, exact: true })
      await expect(setup).toContainText(command)
      await expect(setup).toContainText(url)
      await expect(setup).toContainText('DRILLGRAM_MCP_TOKEN')
      await expect(setup).not.toContainText(token)
    }
    await this.page.keyboard.press('Escape')
  }

  async disconnectAgent(): Promise<void> {
    await this.page.getByRole('button', { name: 'Agent sharing active' }).click()
    await this.page.getByRole('button', { name: 'Stop sharing' }).click()
    await expect(this.page.getByLabel('Bearer token')).toBeHidden()
  }

  /** Resolve once a service worker is active for this page (production build only). */
  async waitForServiceWorker(): Promise<void> {
    await this.page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
  }

  /** A diagram element on the canvas, by its exact name ("Customer" is not "Customer Accounts"). */
  element(name: string): Locator {
    return this.canvas.getByRole('group', { name, exact: true })
  }

  /**
   * A line as the keyboard reaches it, by its accessible name: its ends and its label, "Online
   * Shop to Billing: Pays".
   */
  line(name: string): Locator {
    return this.canvas.getByRole('button', { name, exact: true })
  }

  /** What the editor last said to a screen reader of where it is (a polite live region): "Opened Online Shop, 1 part". */
  get announcement(): Locator {
    return this.page.getByRole('status', { name: 'Where you are' })
  }

  /** What a screen reader is told by `announcement` from now on, one text after another. */
  async listen(): Promise<() => Promise<string[]>> {
    const heard = await this.announcement.evaluateHandle((region) => {
      const texts: string[] = []
      new MutationObserver(() => region.textContent && texts.push(region.textContent)).observe(region, { childList: true, characterData: true, subtree: true })
      return texts
    })
    return () => heard.jsonValue()
  }

  /** Press Tab (Shift+Tab with `back`) until the thing given has the focus: the keyboard reaches it. */
  async tabTo(target: Locator, { back = false, presses = 30 } = {}): Promise<void> {
    for (let press = 0; press < presses; press++) {
      if ((await target.count()) === 1 && (await target.evaluate((el) => el === document.activeElement))) return
      await this.page.keyboard.press(back ? 'Shift+Tab' : 'Tab')
    }
    await expect(target, `Not reached in ${presses} presses of Tab`).toBeFocused()
  }

  /**
   * How the thing with the keyboard's focus shows it (#94): its outline, else the ring its
   * box-shadow draws, as its contrast with the paper it stands on (WCAG 1.4.11 wants 3:1) and
   * its width in pixels. The paper is what the grounds of the thing's ancestors make together.
   */
  async focusRing(): Promise<{ ratio: number; width: number }> {
    return this.page.evaluate(() => {
      const focused = document.activeElement
      if (!(focused instanceof HTMLElement || focused instanceof SVGElement)) return { ratio: 1, width: 0 }
      const style = getComputedStyle(focused)
      let ring: { colour: string; width: number } | undefined
      if (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ring = { colour: style.outlineColor, width: parseFloat(style.outlineWidth) }
      else {
        // A ring of a box-shadow is one without offset or blur that spreads: the widest of them.
        for (const shadow of style.boxShadow === 'none' ? [] : style.boxShadow.split(/,(?![^(]*\))/)) {
          const parts = /^\s*(.+?)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+([\d.]+)px\s*$/.exec(shadow)
          if (!parts || Number(parts[2]) !== 0 || Number(parts[3]) !== 0 || Number(parts[4]) !== 0) continue
          if (!ring || Number(parts[5]) > ring.width) ring = { colour: parts[1]!, width: Number(parts[5]) }
        }
      }
      if (!ring) return { ratio: 1, width: 0 }
      // A canvas pixel blends the grounds as the browser does and turns any colour into sRGB.
      const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const lay = (colour: string) => {
        pixel.fillStyle = colour
        pixel.fillRect(0, 0, 1, 1)
        return [...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3)
      }
      const grounds: string[] = []
      for (let el = focused.parentElement; el; el = el.parentElement) grounds.unshift(getComputedStyle(el).backgroundColor)
      let paper = lay('#ffffff')
      for (const ground of grounds) paper = lay(ground)
      const seen = lay(ring.colour)
      const luminance = (colour: number[]) => {
        const [r, g, b] = colour.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
      }
      const [a, b] = [luminance(seen), luminance(paper)].sort((x, y) => y - x)
      return { ratio: Math.round(((a! + 0.05) / (b! + 0.05)) * 100) / 100, width: ring.width }
    })
  }

  /**
   * A relationship on the canvas, by its label: by what it says, or by its name, which says its
   * whole label where far out it shows its words without the technology (#77).
   */
  relationship(label: string): Locator {
    const named = this.canvas.locator(`[data-testid="relationship"][aria-label*=${JSON.stringify(`: ${label}`)}]`)
    return this.canvas.getByTestId('relationship').filter({ hasText: label }).or(named)
  }

  /**
   * What lies over the middle of a connector's label, by its accessible name or text: nothing when
   * the label itself is on top there (a press there reaches it), else what covers it.
   */
  async coverOfLabel(label: string): Promise<string | undefined> {
    const line = this.relationship(label)
    const box = await line.getByText(label).boundingBox()
    if (!box) throw new Error(`The label ${label} is not there`)
    // What is on top there belongs to the connector itself (its label, its marks), or covers it.
    // (Today's canvas wraps the connector in an element named "<from> to <to>: <label>".)
    return line.evaluate((own, at) => {
      const top = document.elementFromPoint(at.x, at.y)
      if (!top || own.contains(top)) return undefined
      const named = top.closest('[aria-label]')?.getAttribute('aria-label')
      if (named?.endsWith(`: ${at.label}`)) return undefined
      return named ?? top.textContent?.trim() ?? top.tagName
    }, { x: box.x + box.width / 2, y: box.y + box.height / 2, label })
  }

  /**
   * Click the empty canvas: takes the focus off any object. In the top right corner, which stays
   * free even after the diagram was zoomed to fit (that leaves a margin all around).
   */
  async clickCanvas(): Promise<void> {
    const box = await this.canvas.boundingBox()
    if (!box) throw new Error('Canvas is not visible')
    await this.canvas.click({ position: { x: box.width - 10, y: 10 } })
  }

  /** Every card on the canvas. */
  get cards(): Locator {
    return this.canvas.locator(this.parts.card)
  }

  /** Every line between cards on the canvas, the one just drawn last. */
  get lines(): Locator {
    return this.canvas.locator(this.parts.line)
  }

  /** What shows the diagram: its ground, and what is laid over all of it (the colour previews, J54). */
  get surface(): Locator {
    return this.canvas.locator(this.parts.surface)
  }

  /** The row over the canvas with the view's title. */
  get titleRow(): Locator {
    return this.canvas.locator(this.parts.titleRow)
  }

  /** How large the diagram is drawn: 1 is its own size. */
  async zoom(): Promise<number> {
    return this.canvas.evaluate((canvas, parts) => new DOMMatrixReadOnly(canvas.querySelector(parts.surface)!.querySelector<HTMLElement>(parts.camera)!.style.transform).a, this.parts)
  }

  /** How far within its card a thing on it lies, from each side of the card, px of the diagram: less than 0 where it stands out. */
  async withinItsCard(thing: Locator): Promise<{ left: number; top: number; right: number; bottom: number }> {
    return thing.evaluate((element, parts) => {
      const [own, card] = [element.getBoundingClientRect(), element.closest(parts.card)!.getBoundingClientRect()]
      const zoom = new DOMMatrixReadOnly(element.closest(parts.surface)!.querySelector<HTMLElement>(parts.camera)!.style.transform).a
      const [left, top, right, bottom] = [own.left - card.left, own.top - card.top, card.right - own.right, card.bottom - own.bottom].map((far) => Math.round((far / zoom) * 10) / 10 + 0)
      return { left: left!, top: top!, right: right!, bottom: bottom! }
    }, this.parts)
  }

  /** The size of a thing's letters on the screen, in px: its font's, as large as the diagram is drawn. */
  async lettersOnScreen(text: Locator): Promise<number> {
    return text.evaluate((el, parts) => parseFloat(getComputedStyle(el).fontSize) * new DOMMatrixReadOnly(el.closest(parts.surface)!.querySelector<HTMLElement>(parts.camera)!.style.transform).a, this.parts)
  }

  /** Where the camera stands, in the canvas's own words: the same while the view stands still. */
  async camera(): Promise<string> {
    return this.page.evaluate((camera) => document.querySelector<HTMLElement>(camera)!.style.transform, this.parts.camera)
  }

  /** Note every place the camera takes from the first moment of a page on (`cameras`): before the page is opened. */
  async noteCameras(): Promise<void> {
    await this.page.addInitScript((camera) => {
      const cameras: string[] = []
      new MutationObserver(() => {
        const now = document.querySelector<HTMLElement>(camera)?.style.transform
        if (now && now !== cameras.at(-1)) cameras.push(now)
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'], childList: true })
      Object.assign(window, { cameras })
    }, this.parts.camera)
  }

  /** The places the camera took since the page was opened, in turn (`noteCameras`). */
  async cameras(): Promise<string[]> {
    return this.page.evaluate(() => [...(window as unknown as { cameras: string[] }).cameras])
  }

  /** Whether the cards are drawn far out: name and kind alone. */
  async isFarOut(): Promise<boolean> {
    return (await this.canvas.locator(this.parts.far).count()) > 0
  }

  /** The cards are drawn far out: name and kind alone. */
  async expectFarOut(): Promise<void> {
    await expect(this.canvas.locator(this.parts.far), 'The cards are drawn far out').toHaveCount(1)
  }

  /** The labels of the lines are drawn larger, as far out. */
  async expectFarLabels(): Promise<void> {
    await expect(this.canvas.locator(this.parts.farLabels), 'The labels are drawn as far out').toHaveCount(1)
  }

  /** The line itself of a connector (`relationship`), an SVG path from its source to its target. */
  pathOf(connector: Locator): Locator {
    return connector.locator(this.parts.path)
  }

  /**
   * What shows how a card or a line looks: on Vue Flow itself, on the canvas that paints what is
   * painted of it. For its colour, its dashes, how far it has stepped back; what it is and what it
   * says is asked of the card and the line.
   */
  async drawn(shown: Locator): Promise<Locator> {
    if (this.parts.painting === undefined) return shown
    const piece = await shown.getAttribute('data-for')
    return this.canvas.locator(this.parts.painting).locator(`[data-piece="${piece}"]`)
  }

  /** How much of a card is there to see, 0 to 1: one that steps back is pale, by a mark on it or, under a perspective, as it is painted. */
  async opacityOf(card: Locator): Promise<number> {
    return this.lookOf(await this.drawn(card), (drawn) => drawn.evaluate((element) => [element, ...element.querySelectorAll(':scope > [data-faded]')].reduce((seen, one) => seen * Number(getComputedStyle(one).opacity), 1)))
  }

  /**
   * How a painted piece looks, asked in one go and of one that is in the page. The picture is the
   * page's own until the core's has come, some 300 ms after the last touch; a card the two do not
   * draw alike to the last bit is another element from then on. One taken out before it was asked
   * has no look any more, and the one in its place is asked.
   */
  private async lookOf<T>(piece: Locator, ask: (piece: ElementHandle<Element>) => Promise<T>): Promise<T> {
    for (;;) {
      const element = (await piece.elementHandle())!
      const look = await ask(element)
      if (await element.evaluate((one) => one.isConnected)) return look
    }
  }

  /**
   * Every run of words on the canvas that paints its diagram, from back to front: what it says, where it
   * starts or has its middle, px of the diagram, and how far off its width is as it is drawn from
   * what the letters of its font add up to.
   */
  async writtenOnIt(): Promise<{ says: string; x: number; y: number; off: number }[]> {
    return this.canvas.locator(this.parts.painting!).evaluate((painting) => {
      const pen = document.createElement('canvas').getContext('2d')!
      pen.textRendering = 'geometricPrecision'
      return [...painting.querySelectorAll('text')].map((run) => {
        const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(run)
        pen.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
        const says = run.textContent
        return { says, x: Number(run.getAttribute('x')), y: Number(run.getAttribute('y')), off: Math.round(Math.abs(run.getComputedTextLength() - pen.measureText(says).width) * 100) / 100 }
      })
    })
  }

  /** The line of a connector as it is drawn (`drawn`): its colour, its dashes. */
  async drawnPath(connector: Locator): Promise<Locator> {
    return this.parts.painting === undefined ? this.pathOf(connector) : (await this.drawn(connector)).locator('> path').first()
  }

  /** What a connector's label says on the canvas: hidden while it waits. */
  labelOf(connector: Locator): Locator {
    return connector.locator(this.parts.label)
  }

  /** The shape a card is drawn as: its border and ground, with all the card says in it. */
  shapeOf(card: Locator): Locator {
    return this.parts.shape === this.parts.card ? card : card.locator(this.parts.shape)
  }

  /** Whether the canvas paints its cards, apart from the elements they have for a press and a reader. */
  private get paints(): boolean {
    return this.parts.painting !== undefined
  }

  /** The shape a card has is this one (`BoxShape`), drawn as its outline; none: it is a plain rectangle. */
  async expectShape(card: Locator, shape: string | undefined): Promise<void> {
    const outline = this.paints ? card : card.getByTestId('card-shape')
    if (shape !== undefined) await expect(outline, 'The shape').toHaveAttribute('data-shape', shape)
    else if (this.paints) await expect(outline, 'No shape').not.toHaveAttribute('data-shape')
    else await expect(outline, 'No shape').toHaveCount(0)
    if (this.paints) await expect(await this.drawn(card), 'Painted as such').toHaveCount(1)
  }

  /** The shape of a card as it is drawn: whether it is as large as the card, of how many lines, how far under the card's top its name begins. */
  async shapeLook(card: Locator): Promise<{ fits: boolean; lines: number; clear: number }> {
    const outline = this.paints ? await this.outlineOf(card) : card.getByTestId('card-shape')
    const lines = this.paints ? (await this.drawn(card)).locator('path:not([data-part], [data-part] *)') : card.getByTestId('card-shape').locator('path')
    // All at one moment: the view may still be on its way to a card just made. The outline's drawing
    // is as large as the card, the outline in it 98% of that; painted, there is the outline alone.
    const from = { card: await card.elementHandle(), name: await this.nameOf(card).elementHandle(), drawnAt: this.paints ? 0.98 : 1 }
    const look = await this.lookOf(outline, (drawn) => drawn.evaluate((outline, { card, name, drawnAt }) => {
      const [drawn, box] = [outline.getBoundingClientRect(), card!.getBoundingClientRect()]
      return { fits: Math.abs(drawn.width / drawnAt - box.width) <= 2 && Math.abs(drawn.height / drawnAt - box.height) <= 2, clear: name!.getBoundingClientRect().top - box.top }
    }, from))
    return { ...look, lines: await lines.count() }
  }

  /** A card with a shape of its own has no rectangle beside: no ground and no border of one. */
  async expectNoBox(card: Locator): Promise<void> {
    if (this.paints) return expect((await this.drawn(card)).locator('rect:not([data-part], [data-part] rect)')).toHaveCount(0)
    for (const side of ['border-top-color', 'background-color']) await expect(this.shapeOf(card)).toHaveCSS(side, /rgba\(0, 0, 0, 0\)|transparent/)
  }

  /** An edge is seen around a card, or none is: that of its shape, or the ring of a selected one. */
  async expectEdge(card: Locator, seen: boolean): Promise<void> {
    const outline = await this.outlineOf(card)
    // Painted, one that is nothing to see is not there at all.
    const edge = async () => (await outline.count()) > 0 && (await outline.evaluate((path) => getComputedStyle(path).stroke !== 'none'))
    const ring = async () => this.paints && (await card.evaluate((element) => getComputedStyle(element).boxShadow !== 'none'))
    await expect.poll(async () => (await edge()) || (await ring()), 'An edge around it').toBe(seen)
  }

  /** A card has no ground of its own: the canvas is seen through it. */
  async expectNoGround(card: Locator): Promise<void> {
    const outline = await this.outlineOf(card)
    if (this.paints) await expect(await this.drawn(card)).toHaveCount(1)
    if (this.paints && (await outline.count()) === 0) return
    await expect(outline).toHaveCSS('fill', 'none')
  }

  /** The colour a card is filled with, by its name; none: it has none. */
  async expectFill(card: Locator, colour: string | undefined): Promise<void> {
    if (!this.paints) return expect(card.locator(colour === undefined ? '[data-fill]' : `[data-fill="${colour}"]`), 'The fill').toHaveCount(colour === undefined ? 0 : 1)
    if (colour === undefined) await expect(card, 'No fill').not.toHaveAttribute('data-fill')
    else await expect(card, 'The fill').toHaveAttribute('data-fill', colour)
  }

  /** The colour of the ground a card's words stand on, as the page has it: of its rectangle, or of its outline. */
  async groundOf(card: Locator): Promise<string> {
    if (this.paints) return this.lookOf((await this.drawn(card)).locator(OUTLINE).first(), (ground) => ground.evaluate((element) => getComputedStyle(element).fill))
    const outline = card.getByTestId('card-shape').locator('path').first()
    if ((await outline.count()) > 0) return outline.evaluate((ground) => getComputedStyle(ground).fill)
    return this.shapeOf(card).evaluate((ground) => getComputedStyle(ground).backgroundColor)
  }

  /** Words of a card as they are drawn, by themselves. */
  private async wordsDrawn(card: Locator, words: string): Promise<Locator> {
    if (!this.paints) return card.getByText(words, { exact: true })
    return (await this.drawn(card)).locator('text, tspan', { hasText: new RegExp(`^\\s*${words}\\s*$`) }).last()
  }

  /** Words of a card are seen whole on it: not cut off, and none left out for want of room, as a canvas that paints does with a row. */
  async expectWordsWhole(card: Locator, words: string): Promise<void> {
    const drawn = await this.wordsDrawn(card, words)
    if (!this.paints) return expect(drawn).toBeInViewport({ ratio: 1 })
    await expect(drawn).toHaveCount(1)
    const [run, box] = [await this.lookOf(drawn, (run) => run.evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect)), (await card.boundingBox())!]
    expect(run.top, `"${words}" under the top of its card`).toBeGreaterThanOrEqual(box.y)
    expect(run.bottom, `"${words}" over the foot of its card`).toBeLessThanOrEqual(box.y + box.height)
  }

  /** The colour the words of a card are drawn in, by the words. */
  async inkOf(card: Locator, words: string): Promise<string> {
    return this.lookOf(await this.wordsDrawn(card, words), (drawn) => drawn.evaluate((text) => getComputedStyle(text)[text instanceof SVGElement ? 'fill' : 'color']))
  }

  /** The font family the words of a card are drawn in, by the words: the first of those named, without quotes. */
  async familyOf(card: Locator, words: string): Promise<string> {
    const families = await this.lookOf(await this.wordsDrawn(card, words), (drawn) => drawn.evaluate((text) => getComputedStyle(text).fontFamily))
    return families.split(',')[0]!.replace(/["']/g, '').trim()
  }

  /** An icon is on a card or a frame, and its picture has come; `drawnAs`: the icon's own title, where what it stands on calls it otherwise. */
  async expectIconDrawn(card: Locator, title: string, drawnAs: string | RegExp = title): Promise<void> {
    const icon = card.getByRole('img', { name: title, exact: true })
    await expect(icon).toBeVisible()
    if (!this.paints) return expect.poll(() => icon.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), 'Its picture has come').toBe(true)
    const sign = (await this.drawn(card)).locator('[data-part=icon]', { has: this.page.locator('title', { hasText: drawnAs }) })
    await expect(sign).toHaveCount(1)
    await expect
      .poll(() => sign.evaluate(async (element) => {
        // On a tile there are two, for a light ground and for a dark one: that which is seen.
        const image = [element, ...element.querySelectorAll('image')].find((one): one is SVGImageElement => one instanceof SVGImageElement && getComputedStyle(one).display !== 'none')
        if (!image) return false
        const picture = new Image()
        picture.src = image.href.baseVal
        return picture.decode().then(() => picture.naturalWidth > 0, () => false)
      }), 'Its picture has come')
      .toBe(true)
  }

  /** The figure on the border of a person's card. */
  async figureOf(card: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(card)).locator('[data-part=figure]').first() : card.getByTestId('card-figure')
  }

  /** The figures of a card that is kept as a drawing had it (J181): its `ellipse`s, `path`s, `text`s and `image`s (`figuresOf`). */
  async drawingOf(card: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(card)).locator('[data-drawn=""]') : card.getByTestId('card-drawing')
  }

  /** Those of one kind in such a drawing. Painted, an ellipse is a path of two arcs, and each line of a text a text. */
  figuresOf(drawing: Locator, kind: 'ellipse' | 'path' | 'text' | 'line of text'): Locator {
    const painted = { ellipse: 'path[d*="A"]', path: 'path:not([d*="A"])', text: 'text', 'line of text': 'text' }
    return drawing.locator(this.paints ? painted[kind] : kind === 'line of text' ? 'tspan' : kind)
  }

  /** A card that is kept as drawn has a red, dashed edge. */
  async expectMarkedRed(card: Locator): Promise<void> {
    const edge = this.paints ? (await this.drawn(card)).locator('rect[stroke-dasharray]') : card.getByTestId('card-drawing')
    expect(await edge.evaluate((element) => {
      const { stroke, strokeDasharray, outlineColor, outlineStyle } = getComputedStyle(element)
      return element instanceof SVGElement ? { colour: stroke, dashed: strokeDasharray !== 'none' } : { colour: outlineColor, dashed: outlineStyle === 'dashed' }
    })).toEqual({ colour: 'rgb(220, 38, 38)', dashed: true })
  }

  /** What a card says it is, but for the guillemets of a code element's, which are of its look (`codeCardLook`). */
  async expectType(card: Locator, type: string): Promise<void> {
    await expect(card.getByTestId('card-type'), 'What it is').toHaveText(new RegExp(`^«?${type.replace(/[+.()]/g, '\\$&')}»?$`))
  }

  /** The line of a card that says what it is, with the sign of its kind. */
  async typeLineOf(card: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
    const parts = this.paints ? await (await this.drawn(card)).locator('[data-part=type], [data-part=kind]').all() : [card.getByTestId('card-type')]
    const boxes = await Promise.all(parts.map(async (part) => (await part.boundingBox())!))
    const [x, y] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))]
    return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y }
  }

  /** The mark on the sign that opens a box, by its name: there are parts in it. */
  async hasParts(name: string): Promise<Locator> {
    return this.paints ? (await this.drawn(this.element(name))).locator('[data-part=open] > g + circle') : this.openButton(name).getByTestId('has-parts')
  }

  /** Far out a box without parts opens where the chip of its kind is: no magnifier shows beside or under that. */
  async expectNoMagnifier(name: string): Promise<void> {
    const button = this.openButton(name)
    await expect(button).toHaveCount(1)
    if (!this.paints) return expect(button.locator('svg')).toBeHidden()
    const drawn = await this.drawn(this.element(name))
    await expect(drawn.locator('[data-part=open] [data-part=kind]'), 'It opens where its chip is').toHaveCount(1)
    await expect(drawn.locator('[data-part=open] > g > circle + path'), 'A magnifier').toHaveCount(0)
  }

  /**
   * How far a press opens a box, by its name, in px of the screen: `beside`, at the most beside its card
   * and what is painted of the sign there; `size`, all of it.
   */
  async openReach(name: string): Promise<{ beside: number; size: { width: number; height: number } }> {
    const card = this.element(name)
    const sign = this.paints ? (await this.drawn(card)).locator('[data-part=open]') : this.openButton(name).locator('svg')
    const boxes = await Promise.all([card, sign].map(async (one) => ((await one.count()) > 0 && (await one.isVisible()) ? one.boundingBox() : null)))
    return this.openButton(name).evaluate((button, boxes) => {
      const seen = boxes.filter((box) => box !== null)
      const { left, top, right, bottom } = button.getBoundingClientRect()
      const own = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
      let beside = 0
      for (let x = Math.floor(left) - 40.5; x < right + 40; x++) {
        for (let y = Math.floor(top) - 40.5; y < bottom + 40; y++) {
          if (!document.elementsFromPoint(x, y).some((on) => on === button || button.contains(on))) continue
          Object.assign(own, { left: Math.min(own.left, x), top: Math.min(own.top, y), right: Math.max(own.right, x), bottom: Math.max(own.bottom, y) })
          beside = Math.max(beside, Math.min(...seen.map((box) => Math.max(box.x - x, x - box.x - box.width, box.y - y, y - box.y - box.height))))
        }
      }
      return { beside, size: { width: own.right - own.left + 1, height: own.bottom - own.top + 1 } }
    }, boxes)
  }

  /** The colour of the sign that opens a box, by its name. */
  async openSignInk(name: string): Promise<string> {
    if (!this.paints) return this.openButton(name).evaluate((sign) => getComputedStyle(sign).color)
    return this.lookOf((await this.drawn(this.element(name))).locator('[data-part=open] g').first(), (sign) => sign.evaluate((element) => getComputedStyle(element).stroke))
  }

  /** Where the sign that opens a box stands on the screen, by the box's name. */
  async openSignBox(name: string): Promise<{ x: number; y: number; width: number; height: number }> {
    const sign = this.paints ? (await this.drawn(this.element(name))).locator('[data-part=open] g').first() : this.openButton(name).locator('svg')
    return this.lookOf(sign, (drawn) => drawn.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return { x, y, width, height }
    }))
  }

  /** The round badge of a code element, with its letter. */
  async codeBadgeOf(card: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(card)).locator('text[data-part=icon]') : card.getByTestId('code-badge')
  }

  /** The letters of a card's name as they are drawn: for how they stand, slanted or upright. */
  async nameDrawnOf(card: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(card)).locator('[data-part=title]').first() : this.nameOf(card)
  }

  /** Where the words of a card's name start and end on the screen, and on how many lines of 18.75 px of the diagram they stand. */
  async nameLaidOn(card: Locator): Promise<{ left: number; right: number; lines: number }> {
    if (this.paints)
      return this.lookOf(await this.drawn(card), (drawn) => drawn.evaluate((piece) => {
        const lines = [...piece.querySelectorAll('text[data-part=title]')].map((line) => line.getBoundingClientRect())
        return { left: Math.min(...lines.map((line) => line.left)), right: Math.max(...lines.map((line) => line.right)), lines: lines.length }
      }))
    const zoom = await this.zoom()
    return this.nameOf(card).evaluate((name, zoom) => {
      const range = document.createRange()
      range.selectNodeContents(name)
      const { left, right, height } = range.getBoundingClientRect()
      return { left, right, lines: Math.round(height / zoom / 18.75) }
    }, zoom)
  }

  /** A card whose sign says what it is has its name for a screen reader alone: nobody sees it. */
  async expectNameUnseen(card: Locator, name: string): Promise<void> {
    if (!this.paints) return expect(card.getByText(name, { exact: true })).toBeHidden()
    await expect(await this.drawn(card), 'It is drawn').toHaveCount(1)
    await expect((await this.drawn(card)).getByText(name, { exact: true }), 'Its name on it').toHaveCount(0)
  }

  /** The keywords over the name of a box of UML or of SysML, in guillemets. */
  keywordsOf(card: Locator): Locator {
    return card.getByTestId(/^(uml-keywords|sysml-keyword)$/)
  }

  /** A line of the diagram is seen. One that runs straight up has no width, and so counts as hidden by its element. */
  async expectLineSeen(line: Locator): Promise<void> {
    if (!this.paints) return expect(line).toBeVisible()
    await expect(line).toHaveCount(1)
    await expect.poll(async () => (await this.drawnPath(line)).evaluateAll((all) => (all as SVGPathElement[]).map((path) => path.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && path.getTotalLength() > 0)), 'It is drawn').toEqual([true])
  }

  /** The letters of a card's name on the screen, px, line by line as they are drawn, and the room they take. */
  async nameLook(card: Locator): Promise<{ size: number; box: { x: number; y: number; width: number; height: number }; lines: string[] }> {
    if (!this.paints) {
      const name = this.nameOf(card)
      return { size: await this.lettersOnScreen(name), box: (await name.boundingBox())!, lines: await name.evaluate(linesOfText) }
    }
    const drawn = (await this.drawn(card)).locator('[data-part=title]')
    await expect(drawn.first(), 'Its name is drawn').toBeVisible()
    return drawn.evaluateAll((all) => {
      const texts = all.flatMap((one) => (one instanceof SVGTextElement ? one : [...one.querySelectorAll('text')]))
      const boxes = texts.map((text) => text.getBoundingClientRect())
      const [x, y] = [Math.min(...boxes.map((box) => box.left)), Math.min(...boxes.map((box) => box.top))]
      return {
        size: Math.min(...texts.map((text) => parseFloat(getComputedStyle(text).fontSize) * text.getScreenCTM()!.a)),
        box: { x, y, width: Math.max(...boxes.map((box) => box.right)) - x, height: Math.max(...boxes.map((box) => box.bottom)) - y },
        // A hyphen where a word goes on is not of the name.
        lines: texts.map((text, at) => (at < texts.length - 1 ? text.textContent.replace(/-$/, '') : text.textContent).replace(/\s/g, '')),
      }
    })
  }

  /** How wide each line of a card's name is drawn, and whether a word of it goes on after a hyphen. */
  async brokenName(card: Locator): Promise<{ lines: number[]; hyphen: boolean }> {
    if (this.paints) {
      const lines = await (await this.drawn(card)).locator('text[data-part=title]').evaluateAll((all) => all.map((line) => ({ width: line.getBoundingClientRect().width, said: line.textContent })))
      return { lines: lines.map(({ width }) => width), hyphen: lines.slice(0, -1).some(({ said }) => said.endsWith('-')) }
    }
    return this.nameOf(card).evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const rows = new Map<number, number>()
      for (const rect of range.getClientRects()) if (rect.width > 0) rows.set(Math.round(rect.top), (rows.get(Math.round(rect.top)) ?? 0) + rect.width)
      return { lines: [...rows.values()], hyphen: element.textContent.includes('\u00ad') }
    })
  }

  /** The names of cards that are cut in a letter: wider than there is room for them, by their words. */
  async namesCut(): Promise<string[]> {
    if (!this.paints) return this.cardNames.evaluateAll((all) => (all.length === 0 ? ['no name to look at'] : all.filter((name) => name.scrollWidth > name.clientWidth + 1).map((name) => name.textContent ?? '')))
    return this.canvas.evaluate((canvas, parts) => {
      const names = [...canvas.querySelectorAll(parts.drawnName)]
      if (names.length === 0) return ['no name to look at']
      return names.flatMap((name) => {
        const card = canvas.querySelector(`${parts.card}[data-for="${CSS.escape(name.closest('[data-piece]')!.getAttribute('data-piece')!)}"]`)!.getBoundingClientRect()
        const box = name.getBoundingClientRect()
        return box.left < card.left - 1 || box.right > card.right + 1 ? [name.textContent ?? ''] : []
      })
    }, this.parts)
  }

  /** The sign of a card's kind: before what it is, or far out the chip on its corner. */
  async kindSignOf(card: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(card)).locator('g[data-part=kind]') : card.getByTestId('card-kind')
  }

  /** The colour of the edge over a card, which says its kind far out. */
  async topEdgeOf(card: Locator): Promise<string> {
    if (!this.paints) return this.shapeOf(card).evaluate((shape) => getComputedStyle(shape).borderTopColor)
    return (await this.drawn(card)).locator('[data-edge]').evaluate((edge) => getComputedStyle(edge).fill)
  }

  /** The text of a card shows these words on the canvas, or waits. */
  async expectText(card: Locator, words: string, shown = true): Promise<void> {
    if (!this.paints) return shown ? expect(card.getByText(words)).toBeVisible() : expect(card.getByText(words)).toBeHidden()
    const drawn = await this.drawn(card)
    await expect(drawn, 'The card is drawn').toHaveCount(1)
    // Each line of it is a text of its own.
    const said = () => drawn.locator('[data-part=text] text').evaluateAll((texts) => texts.map((text) => text.textContent.trim()).join(' '))
    if (shown) await expect.poll(said, 'Its text').toContain(words)
    else await expect.poll(said, 'Its text waits').toBe('')
  }

  /** How large the text of a card is written, px of the diagram. */
  async textSizeOf(card: Locator): Promise<number> {
    if (this.paints) return (await this.drawn(card)).locator('[data-part=text] text').first().evaluate((text) => parseFloat(getComputedStyle(text).fontSize))
    return this.textOf(card).evaluate((text) => parseFloat(getComputedStyle(text).fontSize))
  }

  /** What is seen of a line's label, one to the frame's too: painted, there is none while it waits. */
  async shownLabelOf(connector: Locator): Promise<Locator> {
    if (this.paints) return (await this.drawn(connector)).locator('text[data-part=label]')
    return (await connector.getAttribute('data-testid')) === 'boundary-relationship' ? connector : this.labelOf(connector)
  }

  /** How wide the words on a line are on the screen, px; 0 while they wait. */
  async labelWidth(label: string): Promise<number> {
    const line = this.relationship(label)
    const words = this.paints ? await this.shownLabelOf(line) : line.getByText(label, { exact: true })
    return (await words.count()) > 0 ? ((await words.boundingBox())?.width ?? 0) : 0
  }

  /** The letters of a label on the screen, px. */
  async labelSizeOf(connector: Locator): Promise<number> {
    return (await this.shownLabelOf(connector)).evaluate((text) => parseFloat(getComputedStyle(text).fontSize) * (text as SVGGraphicsElement).getScreenCTM()!.a)
  }

  /** The letters of the name on a frame around cards on the screen, px. */
  async frameNameSize(frame: Locator): Promise<number> {
    if (this.paints) return (await this.drawn(frame)).locator('text[data-part=title]').evaluate((text) => parseFloat(getComputedStyle(text).fontSize) * (text as SVGTextElement).getScreenCTM()!.a)
    return this.frameNameOf(frame).evaluate((name) => (parseFloat(getComputedStyle(name).fontSize) * name.getBoundingClientRect().height) / (name as HTMLElement).offsetHeight)
  }

  /** What a frame around cards is, in words ("[VM]"), shows under its name. */
  async frameKindOf(frame: Locator, words: string): Promise<Locator> {
    return this.paints ? (await this.drawn(frame)).locator('text', { hasText: words }) : frame.getByText(words)
  }

  /** The letters of the opened box's name on its frame, and of its kind, on the screen, px; none of what waits. */
  async boundaryNameSizes(name: string, kind: string): Promise<{ name?: number; kind?: number }> {
    if (this.paints) {
      const drawn = await this.drawn(this.boundary)
      await expect(drawn, 'The frame is drawn').toHaveCount(1)
      return drawn.evaluate((frame, said) => {
        const sizeOf = (words: string) => {
          const text = [...frame.querySelectorAll('text')].find((one) => one.textContent.trim() === words)
          return text && parseFloat(getComputedStyle(text).fontSize) * text.getScreenCTM()!.a
        }
        return { name: sizeOf(said.name), kind: sizeOf(said.kind) }
      }, { name, kind })
    }
    // The font's size times what it is drawn at.
    const sizeOf = (part: Locator) =>
      part.evaluate((el: HTMLElement) => {
        const box = el.getBoundingClientRect()
        return box.width > 0 && box.height > 0 ? (box.height / el.offsetHeight) * parseFloat(getComputedStyle(el).fontSize) : undefined
      })
    return { name: await sizeOf(this.boundaryName.getByText(name, { exact: true })), kind: await sizeOf(this.boundaryName.getByText(kind)) }
  }

  /** How round the corners of a card's rectangle are, px of the diagram. */
  async cornerOf(card: Locator): Promise<number> {
    if (this.paints) return Number((await (await this.outlineOf(card)).getAttribute('rx')) ?? 0)
    return this.shapeOf(card).evaluate((shape) => parseFloat(getComputedStyle(shape).borderTopLeftRadius))
  }

  /** What holds the field a card's name or its text is being written in, in place: the card, or what stands over its painting, of one card at a time. */
  writingOn(card: Locator): Locator {
    return this.paints ? this.canvas.getByTestId('card-in-place') : card
  }

  /** The name on a card, as it is drawn. */
  nameOf(card: Locator): Locator {
    return card.locator(this.parts.cardName)
  }

  /** The names of all cards. */
  get cardNames(): Locator {
    return this.canvas.locator(this.parts.cardName)
  }

  /** The outline of a card whose shape is no rectangle. */
  async outlineOf(card: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(card)).locator(OUTLINE).first() : card.locator(this.parts.outline)
  }

  /** The words of a card under its name. */
  textOf(card: Locator): Locator {
    return card.locator(this.parts.text)
  }

  /** The name on a frame around cards (`group`). */
  frameNameOf(frame: Locator): Locator {
    return frame.locator(this.parts.frameName)
  }

  /** A card or a line is selected, or is not. */
  async expectSelected(thing: Locator, selected = true): Promise<void> {
    const mark = new RegExp(`(^|\\s)${this.parts.selected}(\\s|$)`)
    if (selected) await expect(thing, 'Selected').toHaveClass(mark)
    else await expect(thing, 'Not selected').not.toHaveClass(mark)
  }

  /** The cards that are selected. */
  get selectedCards(): Locator {
    return this.canvas.locator(`${this.parts.card}.${this.parts.selected}`)
  }

  /** The card with the keyboard's focus. */
  get focusedCard(): Locator {
    return this.canvas.locator(`${this.parts.card}:focus`)
  }

  /** The line with the keyboard's focus. */
  get focusedLine(): Locator {
    return this.canvas.locator(`${this.parts.line}:focus`)
  }

  /** What has the keyboard's focus on the canvas, or holds what has it: a card or a line, and its name; null when neither. */
  async focusOnCanvas(): Promise<{ what: 'card' | 'line'; name: string } | null> {
    return this.page.evaluate((parts) => {
      const at = document.activeElement?.closest(`${parts.card}, ${parts.line}`)
      return at ? { what: at.matches(parts.card) ? ('card' as const) : ('line' as const), name: at.getAttribute('aria-label') ?? '' } : null
    }, this.parts)
  }

  /** The boxes of all cards on the screen, taken at one moment. */
  async cardBoxes(): Promise<{ x: number; y: number; width: number; height: number }[]> {
    return this.cards.evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x, y, width, height })))
  }

  /** Whether any of a card shows on the canvas. */
  async inSight(name: string): Promise<boolean> {
    return this.element(name).evaluate((card, surface) => {
      const box = card.getBoundingClientRect()
      const canvas = card.closest(surface)!.getBoundingClientRect()
      return box.right > canvas.left && box.left < canvas.right && box.bottom > canvas.top && box.top < canvas.bottom
    }, this.parts.surface)
  }

  /** Those of some points of the screen that keep `room` px clear of every card. */
  async clearOfCards(points: Point[], room: number): Promise<Point[]> {
    const cards = await this.cardBoxes()
    if (cards.length === 0) throw new Error('There is no card to keep clear of')
    return points.filter((p) => cards.every((card) => p.x < card.x - room || p.x > card.x + card.width + room || p.y < card.y - room || p.y > card.y + card.height + room))
  }

  /** The first of some points of the screen with nothing but empty canvas there, and `reach` px right of and below it. */
  async firstEmptyPoint(points: Point[], reach: number): Promise<Point | undefined> {
    return this.page.evaluate(
      ({ points, reach, empty }) => points.find(({ x, y }) => [0, reach / 2, reach].every((by) => document.elementFromPoint(x + by, y + by)?.matches(empty))),
      { points, reach, empty: this.parts.empty },
    )
  }

  /** Where a press on a card meets the card itself, from its corner: no button of it, and nothing that lies over it. Undefined where there is no such place. */
  async pressPointOf(card: Locator): Promise<Point | undefined> {
    return card.evaluate((node, handle) => {
      const box = node.getBoundingClientRect()
      for (const [x, y] of [[0.5, 0.5], [0.5, 0.85], [0.5, 0.15], [0.15, 0.5], [0.85, 0.5]] as const) {
        const hit = document.elementFromPoint(box.left + box.width * x, box.top + box.height * y)
        // Not on its badge or another button of it: they open the box or do their own thing.
        if (hit && node.contains(hit) && !hit.closest(`button, a, ${handle}`)) return { x: box.width * x, y: box.height * y }
      }
      return undefined
    }, this.parts.handle)
  }

  /** The length of all lines between cards together, in px of the diagram: a path's points from bend to bend (a round bend's corner is its control point). */
  async lengthOfLines(): Promise<number> {
    return this.relationships.evaluateAll((all, path) =>
      all
        .map((connector) => {
          const numbers = (connector.querySelector(path)?.getAttribute('d')?.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number)
          let sum = 0
          for (let i = 2; i + 1 < numbers.length; i += 2) sum += Math.abs(numbers[i]! - numbers[i - 2]!) + Math.abs(numbers[i + 1]! - numbers[i - 1]!)
          return sum
        })
        .reduce((a, b) => a + b, 0), this.parts.path,
    )
  }

  /** The labels a selected card brought out on its lines, as they are drawn: their boxes on the screen. */
  async litLabelBoxes(): Promise<{ x: number; y: number; width: number; height: number }[]> {
    return this.page.evaluate((lit) =>
      [...document.querySelectorAll(lit)]
        .map((label) => label.getBoundingClientRect())
        .filter((box) => box.width > 0 && box.height > 0)
        .map((box) => ({ x: box.x, y: box.y, width: box.width, height: box.height })), this.parts.litLabel,
    )
  }

  /** The labels of lines a canvas has painted, once two frames have passed: whose, what each says and in which size. */
  private async labelsPainted(): Promise<{ line: string; says: string; size: string }[]> {
    return this.canvas.evaluate(async (canvas, parts) => {
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
      return [...canvas.querySelectorAll(`${parts.drawnLine} ${parts.drawnLabel}`)].map((label) => ({ line: label.closest('[data-piece]')!.getAttribute('data-piece')!, says: label.textContent.trim(), size: getComputedStyle(label).fontSize }))
    }, this.parts)
  }

  /** No line answers a pointer that lies over it but did not come to it: none says its whole label, and one that waits goes on waiting. */
  async expectNoLinePointedAt(): Promise<void> {
    await expect(this.lines).not.toHaveCount(0)
    // Painted, it would say its technology too: "Places orders in [HTTPS/JSON]".
    if (this.paints) return expect.poll(async () => (await this.labelsPainted()).filter(({ says }) => says.endsWith(']'))).toEqual([])
    await expect(this.canvas.locator(`${this.parts.line}:hover ${this.parts.pointedLabel}`)).toHaveCount(0)
    await expect(this.canvas.locator(`${this.parts.line}:hover ${this.parts.waitingLabel}`)).toBeHidden()
  }

  /** A line comes under the mouse, which did not move, as the browser says it: no line answers. */
  async expectNoAnswerToALineUnderTheMouse(): Promise<void> {
    if (this.paints) {
      const before = await this.labelsPainted()
      expect(before).not.toEqual([])
      await this.lines.first().dispatchEvent('pointerover', { pointerType: 'mouse', bubbles: true })
      return expect(await this.labelsPainted()).toEqual(before)
    }
    await this.lines.first().dispatchEvent('pointerover', { pointerType: 'mouse', bubbles: true })
    await expect(this.canvas.locator(this.parts.pointedLabel)).toHaveCount(0)
  }

  /**
   * The labels of lines that lie under something, in words: under the badge of a box with parts,
   * or under a panel over the canvas (the key, the zoom buttons, the status, the toolbar, #78).
   */
  async labelsUnderBadgesAndPanels(): Promise<string[]> {
    return this.canvas.evaluate((canvas, parts) => {
      const badges = [...canvas.querySelectorAll(parts.badge)].flatMap((badge) => {
        const box = badge.getBoundingClientRect()
        return box.width > 0 ? [{ box, of: badge.closest(parts.card)?.getAttribute('aria-label') ?? '' }] : []
      })
      const panels = [...canvas.querySelectorAll(parts.panel), ...document.querySelectorAll('[role="toolbar"][aria-label="Diagram tools"]')]
        .map((panel) => ({ box: panel.getBoundingClientRect(), of: panel.getAttribute('aria-label') ?? panel.textContent?.trim().slice(0, 20) ?? '' }))
        .filter(({ box }) => box.width > 0)
      const grounds = [...canvas.querySelectorAll(parts.drawnLine)].flatMap((line) => [...line.querySelectorAll(parts.drawnGround)])
      if (grounds.length === 0 || badges.length + panels.length === 0) return [`nothing to look at: ${grounds.length} labels, ${badges.length} badges, ${panels.length} panels`]
      return grounds.flatMap((ground) => {
        const a = ground.getBoundingClientRect()
        if (a.width === 0) return []
        const says = ground.parentElement?.querySelector(parts.drawnLabel)?.textContent?.trim() ?? ''
        const meets = (b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
        return [
          ...badges.filter(({ box }) => meets(box)).map(({ of }) => `"${says}" lies under the badge of "${of}"`),
          ...panels.filter(({ box }) => meets(box)).map(({ of }) => `"${says}" lies under the panel "${of}"`),
        ]
      })
    }, this.parts)
  }

  /** The names of cards whose letters are under `least` px of the screen, with their size: none is all well. */
  async namesUnder(least: number): Promise<string[]> {
    if (this.paints)
      return this.canvas.locator(this.parts.drawnName).evaluateAll((names, least) =>
        names.length === 0 ? ['no name to look at'] : names.flatMap((name) => (name.localName === 'g' ? [...name.querySelectorAll('text')] : [name as SVGTextElement])).flatMap((line) => {
          const size = Math.round(parseFloat(getComputedStyle(line).fontSize) * line.getScreenCTM()!.a * 10) / 10
          return size < least - 0.05 ? [`${line.textContent} ${size} px`] : []
        }), least,
      )
    return this.cardNames.evaluateAll((names, { least, parts }) =>
      names.length === 0 ? ['no name to look at'] : names.flatMap((name) => {
        const zoom = new DOMMatrixReadOnly(name.closest(parts.surface)!.querySelector<HTMLElement>(parts.camera)!.style.transform).a
        const size = Math.round(parseFloat(getComputedStyle(name).fontSize) * zoom * 10) / 10
        return size < least - 0.05 ? [`${name.textContent} ${size} px`] : []
      }), { least, parts: this.parts },
    )
  }

  /** The same of the names as they are drawn, of the frames around cards too, by how large their letters are on the screen; none is all well. */
  async drawnNamesUnder(least: number): Promise<string[]> {
    return this.canvas.evaluate((canvas, { least, parts }) => {
      const zoom = new DOMMatrixReadOnly(canvas.querySelector<HTMLElement>(parts.camera)!.style.transform).a
      const names = [...canvas.querySelectorAll(`${parts.drawnName}, ${parts.drawnFrameName}`)].flatMap((name): Element[] => (name.localName === 'g' ? [...name.querySelectorAll('text')] : [name]))
      if (names.length === 0) return ['no name to look at']
      return names.flatMap((name) => {
        const scale = name instanceof SVGGraphicsElement ? Math.hypot(name.getScreenCTM()!.a, name.getScreenCTM()!.b) : zoom
        const size = parseFloat(getComputedStyle(name).fontSize) * scale
        return size < Math.min(least, 34 * zoom) - 0.05 ? [`${name.textContent} ${size.toFixed(1)} px`] : []
      })
    }, { least, parts: this.parts })
  }

  /**
   * What the cards of nodes show of what runs inside them (their lists "Inside"), where it cannot
   * be read: letters under 10 px of the screen, a name cut short, or a box the card cuts off. What
   * only a screen reader reads (clipped out of sight) is not shown.
   */
  async insideListFaults(): Promise<string[]> {
    if (this.paints)
      return this.canvas.evaluate((canvas, parts) => {
        const cards = [...canvas.querySelectorAll<HTMLElement>(parts.card)].filter((card) => card.querySelector('ul[aria-label=Inside]'))
        return cards.length === 0 ? ['no list to look at'] : cards.flatMap((card) => {
          const name = card.querySelector(parts.cardName)?.textContent ?? '?'
          const edge = card.getBoundingClientRect()
          return [...canvas.querySelectorAll<SVGTextElement>(`${parts.painting} [data-piece="${CSS.escape(card.dataset.for!)}"] [data-part=inside] text`)].flatMap((item) => {
            const box = item.getBoundingClientRect()
            const said = item.lastChild?.textContent ?? ''
            const size = Math.round(parseFloat(getComputedStyle(item).fontSize) * item.getScreenCTM()!.a * 10) / 10
            if (size < 10 - 0.05) return [`${name}: "${said}" ${size} px`]
            if (said.endsWith('…')) return [`${name}: "${said}" cut short`]
            if (box.top < edge.top || box.bottom > edge.bottom || box.left < edge.left || box.right > edge.right) return [`${name}: "${said}" off its card`]
            return []
          })
        })
      }, this.parts)
    return this.canvas.getByRole('list', { name: 'Inside' }).evaluateAll((all, parts) =>
      all.length === 0 ? ['no list to look at'] : all.flatMap((list) => {
        const card = list.closest(parts.card)!
        const name = card.querySelector(parts.cardName)?.textContent ?? '?'
        const zoom = new DOMMatrixReadOnly(list.closest(parts.surface)!.querySelector<HTMLElement>(parts.camera)!.style.transform).a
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
      }), this.parts,
    )
  }

  /**
   * How a card of code looks (J46), read as a class box: the corner of its shape, the marks around
   * what it is, the tops of its parts from above, the line under its name, its badge and its icon.
   */
  async codeCardLook(card: Locator) {
    if (this.paints) return this.lookOf(await this.drawn(card), (drawn) => drawn.evaluate((piece, outline) => {
      const at = (of: string) => piece.querySelector<SVGGraphicsElement>(of)!
      const box = (of: string) => at(of).getBoundingClientRect()
      const [ground, line, type] = [at(outline), at(':scope line'), [...piece.querySelectorAll('[data-part=type]')].map((one) => one.textContent).join('')]
      const badge = piece.querySelector('circle[data-part=icon]')!
      const [round, icon, name] = [badge.getBoundingClientRect(), box('g[data-part=icon]:has(> title), image[data-part=icon]'), box('[data-part=title]')]
      return {
        corner: Number(ground.getAttribute('rx') ?? 0),
        quotes: [`"${type.at(0)}"`, `"${type.at(-1)}"`],
        order: [box('[data-part=type]').top, name.top, line.getBoundingClientRect().top, box('[data-part=text]').top],
        line: parseFloat(getComputedStyle(line).strokeWidth),
        lineWidth: line.getBoundingClientRect().width / ground.getBoundingClientRect().width,
        badge: { letter: at('text[data-part=icon]').textContent!.trim(), round: String(Number(badge.getAttribute('r')) + parseFloat(getComputedStyle(badge).strokeWidth) / 2), leftOfName: round.right <= name.left },
        icon: { underType: icon.top >= box('[data-part=type]').bottom - 1, inRow: Math.abs((icon.top + icon.bottom) / 2 - (round.top + round.bottom) / 2) <= 1, afterBadge: icon.left >= round.right },
        slanted: getComputedStyle(at('[data-part=title]')).fontStyle,
      }
    }, OUTLINE))
    return this.shapeOf(card).evaluate((card, parts) => {
      const top = (el: Element | null) => el!.getBoundingClientRect().top
      const type = card.querySelector('[data-testid="card-type"]')!
      const name = card.querySelector(parts.cardName)!
      const badge = card.querySelector('[data-testid="code-badge"]')!
      const head = name.closest(parts.nameRow)!
      return {
        corner: parseFloat(getComputedStyle(card).borderTopLeftRadius),
        quotes: [getComputedStyle(type, '::before').content, getComputedStyle(type, '::after').content],
        order: [top(type), top(name), head.getBoundingClientRect().bottom, top(card.querySelector(parts.text))],
        line: parseFloat(getComputedStyle(head).borderBottomWidth),
        lineWidth: head.getBoundingClientRect().width / card.getBoundingClientRect().width,
        badge: { letter: badge.textContent!.trim(), round: getComputedStyle(badge).borderTopLeftRadius, leftOfName: badge.getBoundingClientRect().right <= name.getBoundingClientRect().left },
        // The language's icon stands in the row of the name: under what it is, beside the badge.
        icon: (() => {
          const [icon, row] = [card.querySelector(parts.icon)!.getBoundingClientRect(), badge.getBoundingClientRect()]
          return { underType: icon.top >= type.getBoundingClientRect().bottom - 1, inRow: Math.abs((icon.top + icon.bottom) / 2 - (row.top + row.bottom) / 2) <= 1, afterBadge: icon.left >= row.right }
        })(),
        slanted: getComputedStyle(name).fontStyle,
      }
    }, this.parts)
  }

  /** The lines to the frame of the opened box as they are drawn: the colour of each, whether it is dashed, the colour of its label. */
  async boundaryLineLooks(): Promise<{ line: string; dashed: boolean; label: string }[]> {
    if (!this.paints) {
      return this.page.evaluate(() => {
        const all = (testId: string) => [...document.querySelectorAll(`[data-testid="${testId}"]`)].map((one) => getComputedStyle(one))
        const labels = all('boundary-relationship')
        return all('boundary-connector').map(({ stroke, strokeDasharray }, at) => ({ line: stroke, dashed: strokeDasharray !== 'none', label: labels[at]!.color }))
      })
    }
    return this.canvas.locator(`${this.parts.painting} [data-piece^="frameLine:"]`).evaluateAll((pieces) =>
      pieces.map((piece) => {
        const [line, label] = [getComputedStyle(piece.querySelector(':scope > path')!), getComputedStyle(piece.querySelector('text[data-part=label]')!)]
        return { line: line.stroke, dashed: line.strokeDasharray !== 'none', label: label.fill }
      }),
    )
  }

  /** The arrowhead of a line to the frame of the opened box, as it is drawn; null where there is none. */
  async boundaryArrowLook(): Promise<{ fill: string; stroke: string } | null> {
    return this.page.evaluate(({ boundaryArrow, painting }) => {
      const marker = painting && /#([^")]+)/.exec(document.querySelector(`${painting} [data-piece^="frameLine:"] > path`)?.getAttribute('marker-end') ?? '')?.[1]
      const head = painting ? marker && document.getElementById(marker)?.firstElementChild : document.querySelector(boundaryArrow)
      return head ? { fill: getComputedStyle(head).fill, stroke: getComputedStyle(head).stroke } : null
    }, this.parts)
  }

  /**
   * Which of the things given lie wrong on the screen, in words; empty when all is well. Each
   * is on the screen with all of it, and under none of what stands over the canvas' edges.
   */
  async outOfSight(things: Locator[], over: Record<string, Locator>): Promise<string[]> {
    const screen = this.page.viewportSize()
    if (!screen) throw new Error('The page has no size')
    if (things.length === 0) return ['nothing to look at']
    // What is not there covers nothing (the minimap of a diagram in sight, J45): `boundingBox` would wait for it.
    const covers = await Promise.all(Object.entries(over).map(async ([name, locator]) => ({ name, box: (await locator.count()) > 0 ? await locator.boundingBox() : null })))
    // All of them asked at once, each for its box and its name together: one after the other, the 22
    // cards of the example took a busy WebKit longer than a poll waits (J9 on a tablet).
    const seen = await Promise.all(
      things.map((thing) =>
        thing.evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return { name: el.getAttribute('aria-label') ?? el.getAttribute('data-testid') ?? 'something', box: el.getClientRects().length > 0 ? { x, y, width, height } : null }
        }),
      ),
    )
    const found: string[] = []
    for (const { name, box } of seen) {
      if (!box) {
        found.push(`"${name}" is not there`)
        continue
      }
      // A hair of a pixel is no cut: at a fractional zoom a card can be that far off a whole one.
      if (box.x < -0.5 || box.y < -0.5 || box.x + box.width > screen.width + 0.5 || box.y + box.height > screen.height + 0.5) found.push(`"${name}" is cut off by the edge of the screen`)
      for (const cover of covers) {
        const c = cover.box
        if (c && box.x < c.x + c.width && c.x < box.x + box.width && box.y < c.y + c.height && c.y < box.y + box.height) found.push(`"${name}" lies under the ${cover.name}`)
      }
    }
    return found
  }

  /** Points along a connector's line, a few pixels apart, where they are on the screen. */
  async pointsAlong(connector: Locator): Promise<Point[]> {
    return this.pointsOfPath(this.pathOf(connector))
  }

  /** Points along an SVG path, a few pixels apart, where they are on the screen. */
  async pointsOfPath(line: Locator): Promise<Point[]> {
    return line.evaluate((path: SVGPathElement) => {
      const toScreen = path.getScreenCTM()!
      const length = path.getTotalLength()
      const points = []
      for (let at = 0; at <= length; at += 3) {
        const p = path.getPointAtLength(at).matrixTransform(toScreen)
        points.push({ x: p.x, y: p.y })
      }
      return points
    })
  }

  /**
   * How far an end of a connector's line is from the outline a card is drawn as (a diamond, a
   * bubble), in pixels of the screen: 0 when the line reaches the outline.
   */
  async gapToOutline(connector: Locator, end: 'start' | 'end', card: string): Promise<number> {
    const tip = await this.pathOf(connector).evaluate((path: SVGPathElement, end) => {
      const p = path.getPointAtLength(end === 'start' ? 0 : path.getTotalLength()).matrixTransform(path.getScreenCTM()!)
      return { x: p.x, y: p.y }
    }, end)
    const outline = await this.pointsOfPath(await this.outlineOf(this.element(card)))
    // To the outline between the points taken along it, not to those points alone: they are 3 px
    // apart, so along a straight side the nearest one can be 1.5 px off where the line ends.
    const toPiece = (a: Point, b: Point) => {
      const [dx, dy] = [b.x - a.x, b.y - a.y]
      const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, ((tip.x - a.x) * dx + (tip.y - a.y) * dy) / (dx * dx + dy * dy)))
      return Math.hypot(a.x + t * dx - tip.x, a.y + t * dy - tip.y)
    }
    return Math.min(...outline.map((p, i) => toPiece(p, outline[(i + 1) % outline.length]!)))
  }

  /**
   * How many pieces of a connector's line are neither upright nor level. A bend is drawn round:
   * there the two pieces count as they run into the corner.
   */
  async slantedPieces(connector: Locator): Promise<number> {
    const path = await this.pathOf(connector).getAttribute('d')
    // Every command of the path (M, L, Q) takes points: x, then y.
    const numbers = (path?.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number)
    if (numbers.length < 4) throw new Error(`Not a line: ${path}`)
    let slanted = 0
    for (let i = 2; i + 1 < numbers.length; i += 2) {
      const [x, y, nextX, nextY] = [numbers[i - 2]!, numbers[i - 1]!, numbers[i]!, numbers[i + 1]!]
      if (Math.abs(nextX - x) > 0.01 && Math.abs(nextY - y) > 0.01) slanted++
    }
    return slanted
  }

  /**
   * Which labels lie wrong, in words; empty when all is well. A label lies on no card, on no
   * other label and on no connector, its own included.
   */
  async labelsInTheWay(labels: string[], cards: Locator[]): Promise<string[]> {
    type Box = { x: number; y: number; width: number; height: number }
    const overlap = (a: Box, b: Box) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    const boxOf = async (locator: Locator) => {
      const box = await locator.boundingBox()
      if (!box) throw new Error('Not visible')
      return box
    }
    const found: string[] = []
    const texts = await Promise.all(labels.map((label) => boxOf(this.relationship(label).getByText(label))))
    const cardBoxes = await Promise.all(cards.map(boxOf))
    const lines = await Promise.all(labels.map((label) => this.pointsAlong(this.relationship(label))))
    for (const [i, label] of labels.entries()) {
      const box = texts[i]!
      if (cardBoxes.some((card) => overlap(box, card))) found.push(`"${label}" lies on a card`)
      for (const [j, other] of labels.entries()) {
        if (j > i && overlap(box, texts[j]!)) found.push(`"${label}" lies on the label "${other}"`)
        // A point of a line counts when it is inside the text, a pixel away from its edge.
        const hit = lines[j]!.some(
          (p) => p.x > box.x + 1 && p.x < box.x + box.width - 1 && p.y > box.y + 1 && p.y < box.y + box.height - 1,
        )
        if (hit) found.push(`"${label}" lies on the connector "${other}"`)
      }
    }
    return found
  }

  /** Every relationship or connector on the canvas. */
  get relationships(): Locator {
    return this.canvas.getByTestId('relationship')
  }

  /** Open "Add shape" in the toolbar and pick a shape from its library: Box from Basic, the rest from C4. */
  async pickShape(kind: ElementKind, how: 'click' | 'tap' = 'click'): Promise<void> {
    const press = (locator: Locator) => (how === 'tap' ? locator.tap() : locator.click())
    await press(this.page.getByRole('button', { name: 'Add shape' }))
    await press(this.page.getByRole('tab', { name: kind === 'Box' ? 'Basic' : 'C4' }))
    await press(this.page.getByRole('button', { name: `Add ${kind}`, exact: true }))
  }

  /** Press a button of the toolbar ("Add shape", "Add sticky note") and drag it to a point of the screen. */
  async dragFromToolbar(button: string, to: { x: number; y: number }): Promise<void> {
    const from = await this.page.getByRole('toolbar', { name: 'Diagram tools' }).getByRole('button', { name: button, exact: true }).boundingBox()
    if (!from) throw new Error(`"${button}" is not visible`)
    const grab = { x: from.x + from.width / 2, y: from.y + from.height / 2 }
    await this.page.mouse.move(grab.x, grab.y)
    await this.page.mouse.down()
    await this.page.mouse.move(grab.x, grab.y - 6)
    await this.page.mouse.move(to.x, to.y, { steps: 10 })
    await this.page.mouse.up()
  }

  async addElement(kind: ElementKind, name: string, details: ElementDetails = {}): Promise<Locator> {
    await this.pickShape(kind)
    if (details.technology !== undefined) {
      await this.page.getByRole('textbox', { name: 'Technology' }).fill(details.technology)
    }
    if (details.description !== undefined) {
      await this.page.getByRole('textbox', { name: 'Description' }).fill(details.description)
    }
    if (details.external) await this.page.getByRole('checkbox', { name: 'External' }).check()
    await this.page.getByRole('textbox', { name: 'Title' }).fill(name)
    await this.page.keyboard.press('Enter')
    return this.element(name)
  }

  async connect(from: string, to: string, label?: string, technology?: string): Promise<void> {
    await this.connectionHandle(from).dragTo(this.element(to))
    if (label !== undefined) {
      const labelField = this.page.getByRole('textbox', { name: 'Relationship label' })
      if (technology !== undefined) {
        await this.page.getByRole('textbox', { name: 'Relationship technology' }).fill(technology)
      }
      await labelField.fill(label)
      await this.page.keyboard.press('Enter')
    }
  }

  /** The line in the hand, from its card to the pointer. */
  get handLine(): Locator {
    return this.canvas.locator(this.parts.handLine)
  }

  /** Take hold of a card's handle and go by these points of the window with the line, without letting go. */
  async holdLine(from: string, ...by: Point[]): Promise<void> {
    const handle = this.connectionHandle(from)
    await handle.hover()
    await this.page.mouse.down()
    for (const { x, y } of by) await this.page.mouse.move(x, y, { steps: 5 })
  }

  async rename(from: string, to: string): Promise<void> {
    // On the name: a double-click elsewhere on the card opens its text.
    await this.element(from).getByText(from, { exact: true }).dblclick()
    await this.page.getByRole('textbox', { name: 'Title' }).fill(to)
    await this.page.keyboard.press('Enter')
  }

  /** A hand can move what is on the canvas: at once on Vue Flow's, once its part of the core is there on the one that paints. */
  async takesHands(): Promise<void> {
    await expect(this.canvas.locator(this.parts.movable), 'What is on the canvas can be moved').toHaveCount(1)
  }

  /** Whether that is so at this moment. */
  async takesHandsNow(): Promise<boolean> {
    return (await this.canvas.locator(this.parts.movable).count()) > 0
  }

  /** Drag a card by an offset; `grip` is where it is held, as parts of its width and height (the middle by default). */
  async move(name: string, by: { x: number; y: number }, grip = { x: 0.5, y: 0.5 }): Promise<void> {
    await this.takesHands()
    const box = await this.element(name).boundingBox()
    if (!box) throw new Error(`Element "${name}" is not visible`)
    const start = { x: box.x + box.width * grip.x, y: box.y + box.height * grip.y }
    const end = { x: start.x + by.x, y: start.y + by.y }
    await this.expectViewStands(end, `Where "${name}" is dragged to`)
    await this.page.mouse.move(start.x, start.y)
    await this.page.mouse.down()
    await this.page.mouse.move(end.x, end.y, { steps: 5 })
    await this.page.mouse.up()
  }

  /**
   * Press on the middle of a card and move it by an offset, without letting go. The offset is in
   * pixels of the diagram; `scale` is how many screen pixels one of them takes (on a small screen
   * the diagram is shown smaller). Let go with `page.mouse.up()`.
   */
  async hold(name: string, by: { x: number; y: number }, scale = 1): Promise<void> {
    await this.takesHands()
    const box = await this.element(name).boundingBox()
    if (!box) throw new Error(`Element "${name}" is not visible`)
    const grab = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const end = { x: grab.x + by.x * scale, y: grab.y + by.y * scale }
    await this.expectViewStands(end, `Where "${name}" is held`)
    await this.page.mouse.move(grab.x, grab.y)
    await this.page.mouse.down()
    // A drag begins once the pointer has moved more than a pixel, and the card follows from
    // where the pointer is then. A real hand moves a few pixels at a time; a first step of 40 px
    // would leave the card that far behind.
    const length = Math.hypot(by.x, by.y) || 1
    await this.page.mouse.move(grab.x + (3 * by.x) / length, grab.y + (3 * by.y) / length)
    await this.page.mouse.move(end.x, end.y, { steps: 8 })
  }

  /**
   * Where a card or a line is taken to is not at the edge of the canvas: there the view runs on under what is
   * held, further the slower the machine is, and nothing is any more where the test takes it to be. A journey
   * that means the view to run takes hold with moves of its own (J194).
   */
  private async expectViewStands(end: Point, what: string): Promise<void> {
    const canvas = await this.canvas.boundingBox()
    if (!canvas) throw new Error('Canvas is not visible')
    const inside = Math.min(end.x - canvas.x, canvas.x + canvas.width - end.x, end.y - canvas.y, canvas.y + canvas.height - end.y)
    expect(inside, `${what} is where the view stands still, 40 px or more from the edge of the canvas`).toBeGreaterThanOrEqual(40)
  }

  /** The middle of a card, to let go over it what is in the hand. */
  private async whereToLetGo(target: string): Promise<Point> {
    const end = await centre(this.element(target))
    await this.expectViewStands(end, `The middle of "${target}"`)
    return end
  }

  /** Drag a card by its middle and let it go over the middle of another one: a sticky note is stuck on it so. */
  async dropOnto(name: string, target: string): Promise<void> {
    await this.takesHands()
    const grab = await centre(this.element(name))
    const end = await this.whereToLetGo(target)
    await this.page.mouse.move(grab.x, grab.y)
    await this.page.mouse.down()
    await this.page.mouse.move(grab.x + 3, grab.y)
    await this.page.mouse.move(end.x, end.y, { steps: 10 })
    await this.page.mouse.up()
  }

  /** The pin on a sticky note that is stuck on a card, which names that card; a press takes it off. */
  pinOf(note: string): Locator {
    return this.element(note).getByRole('button', { name: /^Stuck on / })
  }

  /** The dashed lines from each sticky note that is stuck on a card to that card. */
  get tethers(): Locator {
    return this.paints ? this.canvas.locator(`${this.parts.painting} [data-piece^="tether:"]`) : this.canvas.getByTestId('note-tether')
  }

  /** A card shows that it takes the note in the hand, or that it takes none. */
  async expectTakesNote(card: Locator, takes = true): Promise<void> {
    if (!this.paints) return expect(card.locator('[data-takes-note]'), 'It takes the note').toHaveCount(takes ? 1 : 0)
    const mark = this.canvas.getByTestId('takes-note')
    await expect(mark, 'A card takes the note').toHaveCount(takes ? 1 : 0)
    if (!takes) return
    const [around, box] = [(await mark.boundingBox())!, (await card.boundingBox())!]
    expect([around.x, around.y, around.width].map(Math.round), 'It is this card').toEqual([box.x, box.y, box.width].map(Math.round))
  }

  /**
   * Select a card and drag one of its corners by an offset in pixels of the diagram; `scale` is
   * how many screen pixels one of them takes. `select`: where the card is clicked to select it, its
   * name (the default) or the card (a UML class's name stands under the card's tools, #43).
   */
  async resize(name: string, corner: Corner, by: Point, scale = 1, select: 'name' | 'card' = 'name'): Promise<void> {
    const grab = await this.holdCorner(name, corner, by, scale, select)
    await this.page.mouse.move(grab.x + by.x * scale, grab.y + by.y * scale, { steps: 8 })
    await this.page.mouse.up()
  }

  /**
   * The same, but the mouse stays down: the card is still being resized. Gives where the corner
   * was grabbed, on the screen, so the test can move on from there.
   */
  async holdCorner(name: string, corner: Corner, by: Point, scale = 1, select: 'name' | 'card' = 'name'): Promise<Point> {
    await this.takesHands()
    const card = this.element(name)
    await (select === 'name' ? card.getByText(name, { exact: true }) : card).click()
    const handle = card.getByTestId(`resize-${corner}`)
    const box = await handle.boundingBox()
    if (!box) throw new Error(`The corner ${corner} of "${name}" is not visible`)
    const grab = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await this.page.mouse.move(grab.x, grab.y)
    await this.page.mouse.down()
    await this.page.mouse.move(grab.x + by.x * scale, grab.y + by.y * scale, { steps: 8 })
    return grab
  }

  async delete(name: string): Promise<void> {
    await this.element(name).click()
    await this.page.keyboard.press('Delete')
  }

  /**
   * Press an action of a card's menu "More actions": tags, leaving it off a view, where it is used,
   * comparing it with Docker Compose, its System Context view. The card is selected first.
   */
  async cardAction(name: string, action: string): Promise<void> {
    const finger = await this.openCardMenu(name)
    const item = this.page.getByRole('menuitem', { name: action, exact: true })
    if (finger) await item.tap()
    else await item.click()
  }

  /**
   * Select a card and open its "More actions": zoomed far out in the bar over it, which then has
   * the card's actions, its own chip waiting (J169); nearer on the card's own button, a finger's
   * size there (#57). Whether the pointer is a finger, as the menu is then pressed.
   */
  async openCardMenu(name: string): Promise<boolean> {
    const finger = await this.page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    const far = await this.isFarOut()
    const more = far ? this.selectedCardButton('More actions') : this.element(name).getByRole('button', { name: 'More actions' })
    if (finger) await this.element(name).tap()
    else await this.element(name).click()
    if (finger) await more.tap()
    else await more.click()
    return finger
  }

  /** Select a card and open its "Where used" (J88): its views, connections, flows and deployment. */
  async whereUsed(name: string): Promise<void> {
    await this.cardAction(name, 'Where used')
  }

  /** Select a card on the Overview and open its System Context view (J95), made the first time. */
  async contextView(name: string): Promise<void> {
    await this.cardAction(name, 'Open System Context view')
  }

  /**
   * The boundary of the box the opened box stands in (J96): dashed around the frame and the cards
   * of the other parts of that box.
   */
  get enclosing(): Locator {
    return this.canvas.getByTestId('enclosing')
  }

  /** Whether a card stands inside the boundary of the box around the opened one (J96). */
  async insideEnclosing(name: string): Promise<boolean> {
    const frame = await this.enclosing.boundingBox()
    const card = await this.element(name).boundingBox()
    if (!frame || !card) return false
    return card.x >= frame.x && card.y >= frame.y && card.x + card.width <= frame.x + frame.width && card.y + card.height <= frame.y + frame.height
  }

  /** Whether a card stands clear of the boundary of the box around the opened one (J96). */
  async outsideEnclosing(name: string): Promise<boolean> {
    const frame = await this.enclosing.boundingBox()
    const card = await this.element(name).boundingBox()
    if (!frame || !card) return false
    return card.x >= frame.x + frame.width || card.x + card.width <= frame.x || card.y >= frame.y + frame.height || card.y + card.height <= frame.y
  }

  /** The panel that says where a box is used (J88). */
  usages(name: string): Locator {
    return this.page.getByRole('region', { name: `Where used: ${name}`, exact: true })
  }

  /** "Model views", with the zoom bottom right (J98): one menu of the other ways to look at the model. */
  get modelViewsButton(): Locator {
    return this.page.getByRole('button', { name: 'Model views', exact: true })
  }

  /** The menu "Model views" opens. */
  get modelViewsMenu(): Locator {
    return this.page.getByRole('menu', { name: 'Model views' })
  }

  /** An entry of "Model views" by its name; one that opens a panel is checked while it is open. */
  modelViewEntry(name: ModelView): Locator {
    const menu = this.modelViewsMenu
    return menu.getByRole('menuitem', { name, exact: true }).or(menu.getByRole('menuitemcheckbox', { name, exact: true }))
  }

  /** Press an entry of "Model views", the menu opened first. */
  async modelView(name: ModelView): Promise<void> {
    if (!(await this.modelViewsMenu.isVisible())) await this.modelViewsButton.click()
    await this.modelViewEntry(name).click()
    await expect(this.modelViewsMenu).toBeHidden()
  }

  /** Open the dependency matrix of the box that is open, or of the Overview (J88). */
  async openMatrix(): Promise<void> {
    await this.modelView('Dependency matrix')
  }

  /** The dependency matrix (J88). */
  get matrix(): Locator {
    return this.page.getByRole('dialog', { name: /^Dependency matrix/ })
  }

  /** Lay the open diagram out with the layout engine. */
  async arrange(): Promise<void> {
    await this.arrangeButton.click()
  }

  /** The whole of the key, bottom left of the canvas: its name, the mark of a box with parts and its list (`key`). */
  get keyPanel(): Locator {
    return this.canvas.getByRole('region', { name: 'Key', exact: true })
  }

  /** What a deployment node's card says runs inside it (J83): an item each, its nodes and what is deployed in it. */
  inside(name: string): Locator {
    return this.element(name).getByRole('list', { name: 'Inside' }).getByRole('listitem')
  }

  /** The frame around the parts of the object the open diagram is about. */
  get boundary(): Locator {
    return this.canvas.getByTestId('boundary')
  }

  /** Whether a card stands inside the frame of the opened box (J83: deployed in a deployment node). */
  async insideBoundary(name: string): Promise<boolean> {
    const frame = await this.boundary.boundingBox()
    const card = await this.element(name).boundingBox()
    if (!frame || !card) return false
    return card.x >= frame.x && card.y >= frame.y && card.x + card.width <= frame.x + frame.width && card.y + card.height <= frame.y + frame.height
  }

  /** The lines of the connectors between a card and the frame, in the order of their labels. */
  get boundaryConnectors(): Locator {
    return this.canvas.locator(this.parts.frameLinePath)
  }

  /** The connections of the open diagram's object itself: they run between a card and the frame. */
  /** The frames around cards of the open view (groups), in the order they were made. */
  get groups(): Locator {
    return this.canvas.getByTestId('card-group')
  }

  /** The frame with a name: its label is a button with that name. */
  group(name: string): Locator {
    return this.groups.filter({ has: this.page.getByRole('button', { name: `Group ${name}`, exact: true }) })
  }

  /** The fill of a frame with that name (J86), under the cards: its colour and how much of it, 0 to 1; none when it has no opacity. */
  async groupFill(name: string): Promise<{ colour: string; opacity: number } | undefined> {
    const frame = this.paints ? await this.group(name).getAttribute('data-frame') : undefined
    const fill = this.canvas.locator(this.paints ? `${this.parts.painting} [data-piece="groupFill:${frame}"] rect` : `[data-testid="group-fill"][data-group="${name}"]`)
    if ((await fill.count()) === 0) return undefined
    return fill.evaluate((ground) => {
      const { backgroundColor, opacity, fill, fillOpacity } = getComputedStyle(ground)
      return ground instanceof SVGElement ? { colour: fill, opacity: Number(fillOpacity) } : { colour: backgroundColor, opacity: Number(opacity) }
    })
  }

  /** How a frame around cards is drawn: the colour of its line and whether that is dashed, the colour of its name, whether the name has a ground of its own. */
  async frameLook(frame: Locator): Promise<{ line: string; dashed: boolean; name: string; onGround: boolean }> {
    if (!this.paints) {
      return frame.evaluate((element) => {
        const [line, label] = [getComputedStyle(element), element.querySelector('button')!]
        return { line: line.borderTopColor, dashed: line.borderTopStyle === 'dashed', name: getComputedStyle(label.querySelector('strong')!).color, onGround: getComputedStyle(label).backgroundColor !== 'rgba(0, 0, 0, 0)' }
      })
    }
    return this.lookOf(await this.drawn(frame), (drawn) => drawn.evaluate((piece) => {
      const [line, name] = [piece.querySelector('rect:not([data-part])')!, piece.querySelector('text[data-part=title]')!].map((one) => getComputedStyle(one))
      return { line: line!.stroke, dashed: line!.strokeDasharray !== 'none', name: name!.fill, onGround: piece.querySelector('rect[data-part=title]') !== null }
    }))
  }

  /** The signs of UML on a card or a line, as they are drawn: a component's icon, an artifact's sheet, the ball and socket of an assembly. */
  async signOn(thing: Locator, sign: 'component-icon' | 'artifact-sign' | 'uml-assembly'): Promise<Locator> {
    if (!this.paints) return thing.getByTestId(sign)
    // The sheet stands in the corner of a class box by itself, drawn thinner than anything else there.
    return (await this.drawn(thing)).locator(sign === 'artifact-sign' ? '[data-uml-card] > path[stroke-width="1.2"]' : `[data-${sign}]`)
  }

  /** What stands in the corner of an interaction's frame: "ref" or "sd". */
  async interactionTagOf(name: string): Promise<Locator> {
    const card = this.element(name)
    return this.paints ? (await this.drawn(card)).locator('[data-interaction-node] > [data-part=keywords]') : card.getByTestId('frame-tag')
  }

  /** The sign that opens a box, by its name: a square in a square with a dot where it has parts, else a magnifier. */
  async expectOpenSign(name: string, sign: 'parts' | 'magnifier'): Promise<void> {
    const parts = sign === 'parts' ? 1 : 0
    const button = this.openButton(name)
    await expect(button).toHaveCount(1)
    const drawn = this.paints ? (await this.drawn(this.element(name))).locator('[data-part=open]') : button
    await expect(drawn.locator(this.paints ? 'rect + rect' : 'svg.lucide-square-square'), 'A square in a square').toHaveCount(parts)
    await expect(drawn.locator(this.paints ? 'circle + path' : 'svg.lucide-zoom-in'), 'A magnifier').toHaveCount(1 - parts)
    await expect(await this.hasParts(name), 'The dot of what has parts').toHaveCount(parts)
  }

  /** How the compartments of a class are drawn: the name, the attributes, the operations under each other; all inside the card; how wide the line over the operations is. */
  async compartmentsOf(card: Locator): Promise<{ order: boolean; inside: boolean; line: number }> {
    const [drawn, name, box] = [this.paints ? await this.drawn(card) : this.shapeOf(card), await this.nameDrawnOf(card), await card.elementHandle()]
    const parts = this.paints ? ['[data-compartment=attributes]', '[data-compartment=operations]', '[data-compartment=operations] > line'] : ['[aria-label=Attributes]', '[aria-label=Operations]', '[aria-label=Operations]']
    return drawn.evaluate((node, { parts, name, box }) => {
      const [card, title, attributes, operations] = [box!, name!, node.querySelector(parts[0]!)!, node.querySelector(parts[1]!)!].map((part) => part.getBoundingClientRect())
      const line = node.querySelector(parts[2]!)!
      const { stroke, strokeWidth, borderTopWidth } = getComputedStyle(line)
      return {
        order: title!.bottom <= attributes!.top + 1 && attributes!.bottom <= operations!.top + 1,
        inside: operations!.bottom <= card!.bottom + 1 && attributes!.left >= card!.left - 1,
        line: line instanceof SVGElement ? (stroke === 'none' ? 0 : parseFloat(strokeWidth)) : parseFloat(borderTopWidth),
      }
    }, { parts, name: await name.elementHandle(), box })
  }

  /** How large the keywords on all cards, or the names beside all ports, are drawn on the screen: px of it, by their words. */
  async sizesOnScreen(what: 'keywords' | 'port names'): Promise<{ words: string; size: number }[]> {
    const painted = { keywords: '[data-sysml-card] > [data-part=keywords]', 'port names': ':is([data-sysml-port], [data-uml-port]) > text[data-part=title]' }
    const drawn = this.paints ? this.canvas.locator(this.parts.painting!).locator(painted[what]) : this.canvas.getByTestId(what === 'keywords' ? 'sysml-keyword' : 'port-name')
    await expect(drawn, `There are ${what}`).not.toHaveCount(0)
    return drawn.evaluateAll((all) =>
      all.map((text) => {
        const scale = text instanceof SVGGraphicsElement ? text.getScreenCTM()!.a : text.getBoundingClientRect().height / (text as HTMLElement).offsetHeight
        return { words: text.textContent ?? '', size: parseFloat(getComputedStyle(text).fontSize) * scale }
      }),
    )
  }

  /** An interface a card or a port offers with a ball, or asks for with a socket, by its name. */
  async expectInterface(card: Locator, way: 'provided' | 'required', name: string): Promise<void> {
    if (this.paints) await expect((await this.drawn(card)).locator(`[data-uml-${way}]`), `The interface ${way}`).toHaveAttribute(`data-uml-${way}`, name)
    else await expect(card.getByTestId(`uml-${way}`), `The interface ${way}`).toHaveAttribute('data-interface', name)
  }

  /** The name beside a port, with its type. */
  async portNameOf(port: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(port)).locator('text[data-part=title]') : port.getByTestId('port-name')
  }

  /** What stands at an end of a line: an arrow, a triangle, a diamond; 'none' where the line only ends there. */
  async expectEndMark(line: Locator, end: 'source' | 'target', mark: string): Promise<void> {
    if (!this.paints) return expect(line.getByTestId(new RegExp(`^(uml|sysml)-end-${end}$`)), `Its ${end}`).toHaveAttribute('data-mark', mark)
    const drawn = (await this.drawn(line)).locator(`[data-part=${end}]:is([data-uml-end], [data-sysml-end])`)
    await expect(await this.drawn(line), 'It is drawn').toHaveCount(1)
    if (mark === 'none') return expect(drawn, `Its ${end}`).toHaveCount(0)
    await expect.poll(() => drawn.evaluateAll((signs) => (signs as SVGElement[]).map(({ dataset }) => dataset.umlEnd ?? dataset.sysmlEnd)), `Its ${end}`).toEqual([mark])
  }

  /** Those of these lines that end in this sign, at this end or at either. */
  async endingIn(lines: Locator, mark: string, end?: 'source' | 'target'): Promise<Locator[]> {
    const sign = this.paints
      ? `${end ? `[data-part=${end}]` : ''}:is([data-uml-end="${mark}"], [data-sysml-end="${mark}"])`
      : `${end ? `[data-testid$="-end-${end}"]` : ''}[data-mark="${mark}"]`
    const all = await lines.all()
    const signs = await Promise.all(all.map(async (line) => (await this.drawn(line)).locator(sign).count()))
    return all.filter((_, at) => signs[at]! > 0)
  }

  /** These words stand beside an end of a line: its multiplicity, its role, its guard. */
  async expectEndSays(line: Locator, end: 'source' | 'target', words: string | RegExp): Promise<void> {
    if (!this.paints) return expect(line.getByTestId(`uml-end-${end}`), `Beside its ${end}`).toContainText(words)
    await expect((await this.drawn(line)).locator(`[data-part=${end}][data-uml-end-text]`).filter({ hasText: words }), `Beside its ${end}`).toHaveCount(1)
  }

  /** All the words beside this end of these lines, in no order. */
  async wordsAtEnds(lines: Locator, end: 'source' | 'target'): Promise<string[]> {
    const all = await Promise.all((await lines.all()).map(async (line) => (this.paints ? (await this.drawn(line)).locator(`[data-part=${end}][data-uml-end-text]`) : line.getByTestId(`uml-end-${end}`).locator('text')).allTextContents()))
    return all.flat().map((words) => words.trim())
  }

  /** The arrows on a line for what flows along it (SysML), each the way it goes: 'forward', 'back'. */
  async flowsAlong(line: Locator): Promise<(string | null)[]> {
    const drawn = this.paints ? (await this.drawn(line)).locator('[data-sysml-flow]') : line.getByTestId('sysml-flow')
    return drawn.evaluateAll((arrows) => arrows.map((arrow) => arrow.getAttribute('data-direction')))
  }

  /** The arrow in the square of a SysML port points into its box, or out of it. */
  async expectPortDirection(port: Locator, direction: 'in' | 'out', box: Locator): Promise<void> {
    if (!this.paints) return expect(port.getByTestId('port-direction'), 'Its arrow').toHaveAttribute('data-direction', direction)
    const [at, inside] = await Promise.all([port, box].map(async (one) => (await one.boundingBox())!))
    // A port stands on the border: its box lies that way.
    const [x, y] = [inside!.x + inside!.width / 2 - at!.x - at!.width / 2, inside!.y + inside!.height / 2 - at!.y - at!.height / 2]
    const [across, down] = [Math.abs(x) - inside!.width / 2, Math.abs(y) - inside!.height / 2]
    const inwards = across > down ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up'
    const outwards = { right: 'left', left: 'right', down: 'up', up: 'down' }[inwards]
    await expect((await this.drawn(port)).locator('[data-port-direction]'), 'Its arrow').toHaveAttribute('data-port-direction', direction === 'in' ? inwards : outwards!)
  }

  /** The sign a card is drawn as, or that is drawn on it, is that of this node: of an activity, an interaction overview or of SysML. An 'Action' has none: it is a card as any. */
  async expectNode(card: Locator, metaclass: string): Promise<void> {
    if (!this.paints) return expect(card.getByTestId(/^(activity|interaction|sysml)-node$/), 'The node').toHaveAttribute('data-node', metaclass)
    // A control node of SysML is drawn by UML's sign for it: what it is stands around that.
    await expect(await this.drawn(card), 'It is drawn').toHaveCount(1)
    const drawn = (await this.drawn(card)).locator(':is([data-activity-node], [data-interaction-node], [data-sysml-node])').first()
    await expect.poll(() => drawn.evaluateAll((signs) => (signs as SVGElement[]).map(({ dataset }) => dataset.sysmlNode ?? dataset.interactionNode ?? dataset.activityNode)), 'The node').toEqual(metaclass === 'Action' ? [] : [metaclass])
  }

  /** UML's rake, in the corner of an action that calls an activity. */
  async rakeOn(card: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(card)).locator('[data-activity-node="CallBehaviorAction"] > path').last() : card.getByTestId('activity-rake')
  }

  /** The stick figure of a SysML actor. */
  async stickFigureOf(card: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(card)).locator('[data-stick-figure]') : card.getByTestId('sysml-stick-figure')
  }

  /** The name and the type under the diamond where the ends of a connection meet. */
  junctionNameOf(card: Locator): Locator {
    return this.paints ? this.nameOf(card) : card.getByTestId('junction-name')
  }

  /** The sign of a card's kind: the colour it is drawn in, and how much of it is in the tile it stands on. */
  async kindSignLook(card: Locator): Promise<{ ink: string; ground: number }> {
    if (!this.paints) {
      return card.getByTestId('card-kind').evaluate((sign) => ({ ink: getComputedStyle(sign).color, ground: Number(/\/ ([\d.]+)\)$/.exec(getComputedStyle(sign).backgroundColor)?.[1]) }))
    }
    return this.lookOf((await this.drawn(card)).locator('g[data-part=kind]'), (drawn) => drawn.evaluate((sign) => {
      const tile = getComputedStyle(sign.querySelector('rect')!)
      const ink = [...sign.querySelectorAll(':scope > :not(rect), :scope > :not(rect) *')].map((line) => getComputedStyle(line).stroke).find((stroke) => stroke !== 'none')!
      return { ink, ground: tile.fill === ink ? Number(tile.fillOpacity) : NaN }
    }))
  }

  /** Words of a card that are too long for it end in "…" where they are cut. */
  async expectCut(card: Locator, part: 'uml-keywords'): Promise<void> {
    if (this.paints) await expect((await this.drawn(card)).locator('[data-part=keywords]'), 'Cut').toHaveText(/…$/)
    else expect(await card.getByTestId(part).evaluate((said) => said.scrollWidth > said.clientWidth && getComputedStyle(said).textOverflow), 'Cut').toBe('ellipsis')
  }

  /** The colour on the screen at a point of a card, near its bottom left, whatever lies over it: `[r, g, b]`. */
  async colourOnCard(name: string): Promise<number[]> {
    const box = (await this.element(name).boundingBox())!
    const shot = await this.page.screenshot({ clip: { x: box.x + 14, y: box.y + box.height - 14, width: 1, height: 1 } })
    return this.page.evaluate(async (png) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' }))
      const context = new OffscreenCanvas(1, 1).getContext('2d')!
      context.drawImage(bitmap, 0, 0)
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    }, shot.toString('base64'))
  }

  /** Select cards and put them in a frame: a new one with this name, or the one that has it. */
  async groupCards(names: string[], name: string, what?: string, style?: string): Promise<void> {
    await this.element(names[0]!).click()
    for (const other of names.slice(1)) await this.selectAlso(other)
    await this.page.getByRole('button', { name: 'Group', exact: true }).click()
    const form = this.page.getByRole('form', { name: 'Group the selection' })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    if (what !== undefined) await form.getByRole('textbox', { name: 'What it is' }).fill(what)
    // A style by the words the form gives it: "Partition" (J106).
    if (style !== undefined) await form.getByRole('combobox', { name: 'Style' }).selectOption({ label: style })
    await form.getByRole('button', { name: 'Group', exact: true }).click()
  }

  /**
   * The button on a frame that deletes it, by the frame's name (#90). It shows only while the
   * frame is pointed at, has the focus or has its cards selected; else it is not there to find.
   */
  frameDelete(name: string): Locator {
    return this.page.getByRole('button', { name: `Delete the group ${name}`, exact: true })
  }

  /** Delete a frame with its own button: the frame pointed at first, with a finger its name tapped (which selects its cards). */
  async deleteFrame(name: string): Promise<void> {
    const label = this.page.getByRole('button', { name: `Group ${name}`, exact: true })
    const finger = await this.page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    if (finger) await label.tap()
    else await label.hover()
    await this.frameDelete(name).click()
  }

  /** Delete an added view: with the bin in its tab, or on a touch screen from the tab's menu (#90). */
  async deleteView(name: string): Promise<void> {
    const finger = await this.page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    if (finger) await this.page.getByRole('button', { name: `Actions of the view ${name}`, exact: true }).click()
    await this.page.getByRole('button', { name: `Delete the view ${name}`, exact: true }).click()
  }

  /** Delete in the canvas's toolbar: the selected cards, or the chosen line (#90). */
  get toolbarDelete(): Locator {
    return this.page.getByRole('toolbar', { name: 'Diagram tools' }).getByRole('button', { name: 'Delete', exact: true })
  }

  /** The tabs of the views of the open box, the first view first. */
  get views(): Locator {
    return this.page.getByRole('tablist', { name: 'Views' }).getByRole('tab')
  }

  /**
   * Go to a view by its tab, as a finger reaches it where the tabs are wider than their room (#59):
   * the strip's "More views" or "Earlier views" until the tab is all in sight there, then the tab.
   */
  async goToView(name: string): Promise<void> {
    const finger = await this.page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    const press = (locator: Locator) => (finger ? locator.tap() : locator.click())
    const tab = this.views.filter({ hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })
    // Where the tab is against the part of the strip in sight: -1 before it, 1 after it, 0 all in it.
    const where = () =>
      tab.evaluate((element) => {
        const strip = element.closest('[role="tablist"]')!.getBoundingClientRect()
        const box = element.getBoundingClientRect()
        return box.left < strip.left - 0.5 ? -1 : box.right > strip.right + 0.5 ? 1 : 0
      })
    for (let presses = 0; ; presses++) {
      const side = await where()
      if (side === 0) break
      if (presses === 12) throw new Error(`The tab "${name}" stays out of sight`)
      await press(this.page.getByRole('button', { name: side > 0 ? 'More views' : 'Earlier views' }))
      // The strip may glide: the next look waits until the tab stands still.
      let before = ''
      await expect
        .poll(async () => {
          const now = JSON.stringify(await tab.boundingBox())
          const still = now === before
          before = now
          return still
        })
        .toBe(true)
    }
    await press(tab)
    await expect(tab).toHaveAttribute('aria-selected', 'true')
  }

  /**
   * The names of cards broken in a word so that a line keeps fewer than 3 of its letters ("Mon" /
   * "ey"), as they are drawn now. A name breaks between its words: at a space, a hyphen, or where a
   * word of a name written as one ("PerMinuteTariff") begins; inside a word only 3 letters or more
   * from either end of it.
   */
  /**
   * The cards whose description shows but cannot be read whole (J9): cut short, out of its card,
   * or zoomed out under 10 px of the screen (but a drawing's text, J180). "Online Shop: cut" and the like; none is all well.
   */
  async descriptionFaults(): Promise<string[]> {
    if (this.paints) return this.paintedTextFaults()
    return this.canvas.locator(this.parts.description).evaluateAll((texts, parts) =>
      texts.length === 0 ? ['no text to look at'] : texts.flatMap((text) => {
        const element = text as HTMLElement
        if (!element.checkVisibility({ visibilityProperty: true })) return []
        const card = element.closest(parts.shape) as HTMLElement
        const name = card.querySelector(parts.cardName)?.textContent ?? '?'
        const zoom = new DOMMatrixReadOnly(element.closest(parts.surface)!.querySelector<HTMLElement>(parts.camera)!.style.transform).a
        const faults: string[] = []
        if (element.scrollHeight > element.clientHeight + 1) faults.push(`${name}: cut`)
        if (element.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom + 0.5) faults.push(`${name}: out of its card`)
        // A drawing's text (J180) shows small far out, as the drawing does.
        if (zoom < 0.9 && !card.matches(parts.drawnText) && parseFloat(getComputedStyle(element).fontSize) * zoom < 10 - 0.01) faults.push(`${name}: under 10 px`)
        return faults
      }), this.parts,
    )
  }

  /** The same of painted names: a word goes on in the next line with 3 letters or more on either, by the hyphen it is broken at, and else a line ends where a word does. */
  private async paintedStrandedLetters(): Promise<string[]> {
    return this.canvas.evaluate((canvas, parts) => {
      const cards = [...canvas.querySelectorAll(parts.drawnCard!)].flatMap((card) => {
        const lines = [...card.querySelectorAll('[data-part=title]')].map((line) => line.textContent.trim())
        const name = canvas.querySelector(`${parts.card}[data-for="${CSS.escape(card.getAttribute('data-piece')!)}"] ${parts.cardName}`)?.textContent.trim()
        return lines.length > 0 && name ? [{ name, lines }] : []
      })
      if (cards.length === 0) return ['no name to look at']
      return cards.flatMap(({ name, lines }) => {
        let at = 0
        const stranded = lines.slice(0, -1).some((line) => {
          const [whole, broken] = [name.startsWith(line, at), line.endsWith('-') && name.startsWith(line.slice(0, -1), at)]
          if (!whole && !broken) return true
          at += whole ? line.length : line.length - 1
          const [before, after] = [/[^\s\-_./]*$/.exec(name.slice(0, at))![0], /^[^\s\-_./]*/.exec(name.slice(at))![0]]
          const begins = /[a-z0-9]$/.test(before) && /^[A-Z]/.test(after) || /[A-Z]$/.test(before) && /^[A-Z][a-z]/.test(after)
          while (/\s/.test(name[at] ?? '')) at++
          return before !== '' && after !== '' && !begins && (before.length < 3 || after.length < 3)
        })
        return stranded ? [`${name}: ${lines.join(' | ')}`] : []
      })
    }, this.parts)
  }

  /** The same where the texts are painted: each says all the card says, as large as it is read, inside its card, or it is not there. */
  private async paintedTextFaults(): Promise<string[]> {
    return this.canvas.locator(this.parts.description).evaluateAll((texts, parts) => {
      if (texts.length === 0) return ['no text to look at']
      const words = (said: string) => said.replace(/\s/g, '')
      return texts.flatMap((text) => {
        const card = text.closest<HTMLElement>(parts.card)!
        const canvas = card.closest(parts.surface)!
        const zoom = new DOMMatrixReadOnly(canvas.querySelector<HTMLElement>(parts.camera)!.style.transform).a
        const name = card.querySelector(parts.cardName)?.textContent ?? '?'
        const drawn = canvas.querySelector(`${parts.painting} [data-piece="${CSS.escape(card.dataset.for!)}"]`)
        // Out of sight it is not painted.
        const lines = [...(drawn?.querySelectorAll<SVGTextElement>('[data-part=text] text') ?? [])]
        if (lines.length === 0) return []
        const faults: string[] = []
        const own = drawn!.querySelector('[data-drawn-text]') !== null
        if (!own && words(lines.map((line) => line.textContent).join('')) !== words(text.textContent ?? '')) faults.push(`${name}: cut`)
        if (Math.max(...lines.map((line) => line.getBoundingClientRect().bottom)) > card.getBoundingClientRect().bottom + 0.5) faults.push(`${name}: out of its card`)
        // A drawing's text (J180) shows small far out, as the drawing does.
        if (zoom < 0.9 && !own && lines.some((line) => parseFloat(getComputedStyle(line).fontSize) * line.getScreenCTM()!.a < 10 - 0.01)) faults.push(`${name}: under 10 px`)
        return faults
      })
    }, { ...this.parts, painting: this.parts.painting! })
  }

  async namesWithStrandedLetters(): Promise<string[]> {
    if (this.paints) return this.paintedStrandedLetters()
    return this.cardNames.evaluateAll((names) =>
      names.length === 0 ? ['no name to look at'] : names.flatMap((name) => {
        const text = name.textContent ?? ''
        const walker = document.createTreeWalker(name, NodeFilter.SHOW_TEXT)
        // Each letter drawn, with its place in the name: a space at the end of a line is drawn as nothing.
        const letters: { at: number; top: number }[] = []
        let offset = 0
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const words = node.textContent ?? ''
          for (let at = 0; at < words.length; at++) {
            const range = document.createRange()
            range.setStart(node, at)
            range.setEnd(node, at + 1)
            const box = [...range.getClientRects()].find((rect) => rect.width > 0)
            if (box) letters.push({ at: offset + at, top: box.top })
          }
          offset += words.length
        }
        const between = (before: number, after: number) => {
          const [last, first] = [text[after - 1] ?? '', text[after] ?? '']
          return /\s/.test(text.slice(before + 1, after)) || /[\s\-_./]/.test(last) || (/[a-z0-9]/.test(last) && /[A-Z]/.test(first)) || (/[A-Z]/.test(last) && /[A-Z]/.test(first) && /[a-z]/.test(text[after + 1] ?? ''))
        }
        // How many letters of its word stand before a place in the name, and after it.
        const wordStart = (at: number) => {
          let start = at
          while (start > 0 && !between(start - 1, start)) start--
          return start
        }
        const wordEnd = (at: number) => {
          let end = at
          while (end < text.length && !between(end - 1, end)) end++
          return end
        }
        const stranded = (at: number) => at - wordStart(at) < 3 || wordEnd(at) - at < 3
        const broken = letters.some((letter, at) => at > 0 && letter.top > letters[at - 1]!.top + 2 && !between(letters[at - 1]!.at, letter.at) && stranded(letter.at))
        return broken ? [text] : []
      }),
    )
  }

  /** Add a view of the open box; it opens. `empty`: without the cards of the view it is made from. */
  async addView(name: string, options: { empty?: boolean } = {}): Promise<void> {
    await this.page.getByRole('button', { name: 'New view' }).click()
    const form = this.page.getByRole('form', { name: 'New view' })
    if (options.empty) await form.getByRole('checkbox', { name: 'Start with the cards of this view' }).uncheck()
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    await form.getByRole('button', { name: 'Add view' }).click()
  }

  /**
   * The button beside the view tabs that says the open view's notation (J89): "Notation", or
   * "Notation: UML class diagram". It opens the choice, so the tabs' row stays short.
   */
  get notation(): Locator {
    return this.page.getByRole('button', { name: /^Notation/ })
  }

  /** The form of a SysML view's own data in "Notation" (SysML 8/10, J147): its filters and viewpoints. */
  get sysmlViewForm(): Locator {
    return this.page.getByRole('form', { name: 'SysML view' })
  }

  /**
   * Change the open SysML view's filters and viewpoints (J147), one a line, its doc, aliases and
   * whether it is a view or a view def (#103), or the box it is a view of, and save; "Notation" stays open (Escape closes it). A line that does not read is said at its field.
   */
  async editSysmlView(change: { filters?: string; viewpoints?: string; viewOf?: string; doc?: string; aliases?: string; isA?: 'view' | 'view def' }): Promise<void> {
    if ((await this.sysmlViewForm.count()) === 0) await this.notation.click()
    if (change.isA !== undefined) await this.sysmlViewForm.getByRole('combobox', { name: 'Is a' }).selectOption({ label: change.isA })
    if (change.doc !== undefined) await this.sysmlViewForm.getByRole('textbox', { name: 'Doc' }).fill(change.doc)
    if (change.aliases !== undefined) await this.sysmlViewForm.getByRole('textbox', { name: 'Aliases' }).fill(change.aliases)
    if (change.filters !== undefined) await this.sysmlViewForm.getByRole('textbox', { name: 'Filters' }).fill(change.filters)
    if (change.viewpoints !== undefined) await this.sysmlViewForm.getByRole('textbox', { name: 'Viewpoints' }).fill(change.viewpoints)
    if (change.viewOf !== undefined) await this.sysmlViewForm.getByRole('combobox', { name: 'A view of' }).selectOption({ label: change.viewOf })
    const save = this.sysmlViewForm.getByRole('button', { name: 'Save the view' })
    await save.click()
    await expect(this.sysmlViewForm).not.toHaveAttribute('aria-busy', 'true')
  }

  /** Pick the notation of the open view (J89): "UML class diagram", or "Any shapes" for none. */
  async setNotation(label: string): Promise<void> {
    await this.notation.click()
    await this.pickNotation(label)
    await this.page.keyboard.press('Escape')
  }

  /**
   * In the open notation picker, press a choice: "Any shapes", "C4 diagram", or one of UML's,
   * which wait under "UML…" while the workspace uses no UML (J117), or SysML's, under "SysML…" (J140).
   */
  async pickNotation(label: string): Promise<void> {
    const choices = this.page.getByRole('radiogroup', { name: 'Notation' })
    await expect(choices).toBeVisible()
    const choice = choices.getByRole(label.endsWith('…') ? 'button' : 'radio', { name: label, exact: true })
    const fold = choices.getByRole('button', { name: label.startsWith('SysML') ? 'SysML…' : 'UML…' })
    if ((await choice.count()) === 0 && (await fold.getAttribute('aria-expanded')) !== 'true') await fold.click()
    await choice.click()
  }

  /** Open "Style" of a box's form (J127): its shape, and what it is in UML where UML is in use. */
  async openBoxStyle(form: Locator): Promise<void> {
    const style = form.getByRole('button', { name: 'Style', exact: true })
    if ((await style.getAttribute('aria-expanded')) !== 'true') await style.click()
    await expect(style).toHaveAttribute('aria-expanded', 'true')
  }

  /**
   * Add a UML class from the UML library (J89): its attributes and operations a row each, as UML
   * writes them; `abstract` ticks it. `from` another classifier of another library: a stereotype
   * of the library "UML profile", its tags its attributes (J111).
   */
  async addClass(name: string, members: { attributes?: string[]; operations?: string[]; abstract?: boolean; from?: [library: string, shape: string] } = {}): Promise<Locator> {
    const [library, shape] = members.from ?? ['UML', 'Class']
    await this.page.getByRole('button', { name: 'Add shape' }).click()
    await this.pickLibrary(library)
    await this.page.getByRole('button', { name: `Add ${shape}`, exact: true }).click()
    const form = this.page.getByRole('form', { name: 'New box' })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    for (const [group, row, lines] of [['Attributes', 'Attribute', members.attributes], ['Operations', 'Operation', members.operations]] as const) {
      const rows = form.getByRole('group', { name: group }).getByRole('textbox', { name: row, exact: true })
      for (const [at, line] of (lines ?? []).entries()) {
        if (at > 0) await rows.nth(at - 1).press('Enter')
        await rows.nth(at).fill(line)
      }
    }
    if (members.abstract) await form.getByRole('checkbox', { name: 'Abstract' }).check()
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    return this.element(name)
  }

  /** Draw a line from a card's handle to the middle of another card. */
  private async drawLine(from: string, to: string): Promise<void> {
    // In small moves (testing.md): moved there at once, the pointer reached a small card (a
    // control node of J106) before it was ready to take the line, and nothing was connected.
    const handle = this.connectionHandle(from)
    await handle.hover()
    const [start, end] = [await centre(handle), await this.whereToLetGo(to)]
    await this.page.mouse.move(start.x, start.y)
    await this.page.mouse.down()
    await this.page.mouse.move(end.x, end.y, { steps: 5 })
    await this.page.mouse.up()
  }

  /**
   * Connect two cards as a UML relationship (J89): picked in the form that opens on the new line,
   * with a multiplicity at each end and a role at the target's, a flow's guard (J106), and a label
   * when one is given.
   */
  async connectAs(from: string, to: string, kind: string, ends: { source?: string; target?: string; role?: string; guard?: string; label?: string } = {}): Promise<void> {
    await this.drawLine(from, to)
    await this.openLineStyle()
    await this.page.getByRole('combobox', { name: 'UML relationship' }).selectOption(kind)
    if (ends.source !== undefined) await this.page.getByRole('textbox', { name: 'Source multiplicity' }).fill(ends.source)
    if (ends.target !== undefined) await this.page.getByRole('textbox', { name: 'Target multiplicity' }).fill(ends.target)
    if (ends.role !== undefined) await this.page.getByRole('textbox', { name: 'Target role' }).fill(ends.role)
    // The guard of a flow (J106), without its brackets: the line draws them.
    if (ends.guard !== undefined) await this.page.getByRole('textbox', { name: 'Guard' }).fill(ends.guard)
    const label = this.page.getByRole('textbox', { name: 'Relationship label' })
    if (ends.label !== undefined) await label.fill(ends.label)
    await label.press('Enter')
  }

  /**
   * Add a shape of the SysML library (J140) by the words the library gives it ("Part def",
   * "Port"): the attributes and ports of its compartments a row each, as SysML writes them
   * (`mass : Real`), a usage's type.
   */
  async addSysml(shape: string, name: string, details: { attributes?: string[]; ports?: string[]; type?: string } = {}): Promise<Locator> {
    await this.page.getByRole('button', { name: 'Add shape' }).click()
    await this.pickLibrary('SysML')
    await this.page.getByRole('button', { name: `Add ${shape}`, exact: true }).click()
    const form = this.page.getByRole('form', { name: /^New / })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    const sysml = form.getByRole('group', { name: 'SysML', exact: true })
    if (details.type !== undefined) await sysml.getByRole('textbox', { name: 'Type', exact: true }).fill(details.type)
    for (const [group, row, lines] of [['attributes', 'Attribute', details.attributes], ['ports', 'Port', details.ports]] as const) {
      const rows = sysml.getByRole('group', { name: group, exact: true }).getByRole('textbox', { name: row, exact: true })
      for (const [at, line] of (lines ?? []).entries()) {
        if (at > 0) await rows.nth(at - 1).press('Enter')
        await rows.nth(at).fill(line)
      }
    }
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    return this.element(name)
  }

  /** Connect two cards as a SysML relationship (J140): picked under "SysML relationship" in the form that opens on the new line. */
  async connectSysml(from: string, to: string, kind: string): Promise<void> {
    await this.drawLine(from, to)
    await this.openLineStyle()
    await this.page.getByRole('combobox', { name: 'SysML relationship' }).selectOption(kind)
    await this.page.getByRole('textbox', { name: 'Relationship label' }).press('Enter')
  }

  /**
   * Draw a SysML transition (J145): a line picked as "Transition" under "SysML relationship", its
   * trigger, guard and effect each in a field of its own.
   */
  async connectSysmlTransition(from: string, to: string, parts: TransitionParts = {}): Promise<void> {
    await this.drawLine(from, to)
    await this.openLineStyle()
    await this.page.getByRole('combobox', { name: 'SysML relationship' }).selectOption('Transition')
    await this.fillTransition(parts)
  }

  /** The relationships on the canvas that are SysML relationships of a metaclass (J140). */
  sysmlRelationship(metaclass: string): Locator {
    return this.relationships.and(this.page.locator(`[data-sysml="${metaclass}"]`))
  }

  /**
   * Add a node of a UML activity from the "UML activity" library (J106): an action, an object
   * node or a control node, by the words the library gives it ("Decision Node").
   */
  async addActivityNode(label: string, name: string): Promise<Locator> {
    await this.page.getByRole('button', { name: 'Add shape' }).click()
    await this.page.getByRole('tab', { name: 'UML activity', exact: true }).click()
    await this.page.getByRole('button', { name: `Add ${label}`, exact: true }).click()
    const form = this.page.getByRole('form', { name: 'New box' })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    return this.element(name)
  }

  /**
   * Add a shape of a UML library by the words the library gives it (J110): a "Node" from "UML
   * deployment", a "Package" from "UML"; `stereotypes` typed as the form takes them ("device").
   */
  async addUmlShape(library: string, label: string, name: string, details: { stereotypes?: string } = {}): Promise<Locator> {
    await this.page.getByRole('button', { name: 'Add shape' }).click()
    await this.pickLibrary(library)
    await this.page.getByRole('button', { name: `Add ${label}`, exact: true }).click()
    const form = this.page.getByRole('form', { name: /^New / })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    if (details.stereotypes !== undefined) await form.getByRole('textbox', { name: 'Stereotypes' }).fill(details.stereotypes)
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    return this.element(name)
  }

  /**
   * Add an object of a class from the UML library (J110): its class typed under "Instance of", then
   * the value of each slot the class's attributes give it (`{ total: '42' }`, written `total = 42`).
   */
  async addObjectOf(name: string, classifier: string, values: Record<string, string>): Promise<Locator> {
    await this.page.getByRole('button', { name: 'Add shape' }).click()
    await this.page.getByRole('tab', { name: 'UML', exact: true }).click()
    await this.page.getByRole('button', { name: 'Add Object', exact: true }).click()
    const form = this.page.getByRole('form', { name: 'New box' })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    await form.getByRole('combobox', { name: 'Instance of' }).fill(classifier)
    const rows = form.getByRole('group', { name: 'Slots' }).getByRole('textbox', { name: 'Slot', exact: true })
    const said = () => rows.evaluateAll((all) => all.map((field) => (field as HTMLInputElement).value))
    for (const [feature, value] of Object.entries(values)) {
      // The row the class gave the attribute: "total = ".
      await expect.poll(async () => (await said()).some((row) => row.startsWith(`${feature} =`)), { message: `a slot for ${feature}` }).toBe(true)
      const at = (await said()).findIndex((row) => row.startsWith(`${feature} =`))
      await rows.nth(at).fill(`${feature} = ${value}`)
    }
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    return this.element(name)
  }

  /**
   * Add a UML port to a card (J109): "Add port" in its menu "More actions", then the port's form:
   * its name, its type, the interfaces it provides and requires (by name, commas between).
   */
  async addPort(box: string, name: string, port: { type?: string; provided?: string; required?: string } = {}): Promise<Locator> {
    await this.cardAction(box, 'Add port')
    return this.fillPortForm(name, port)
  }

  /**
   * Add a UML port to the frame of the opened box (J109): "Add port" in the frame's menu "More
   * actions", as on its card, then the port's form. The port is the opened box's, on its frame.
   */
  async addPortOnFrame(name: string, port: { type?: string; provided?: string; required?: string } = {}): Promise<Locator> {
    await this.boundary.getByRole('button', { name: 'More actions' }).click()
    await this.page.getByRole('menuitem', { name: 'Add port', exact: true }).click()
    return this.fillPortForm(name, port)
  }

  /** The form of a new port, its title with the cursor: filled in and added. */
  private async fillPortForm(name: string, port: { type?: string; provided?: string; required?: string }): Promise<Locator> {
    const form = this.page.getByRole('form', { name: 'New box' })
    await this.expectCursorStaysIn(form.getByRole('textbox', { name: 'Title' }))
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    if (port.type !== undefined) await form.getByRole('textbox', { name: 'Type', exact: true }).fill(port.type)
    if (port.provided !== undefined) await form.getByRole('textbox', { name: 'Provided interfaces' }).fill(port.provided)
    if (port.required !== undefined) await form.getByRole('textbox', { name: 'Required interfaces' }).fill(port.required)
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    return this.element(name)
  }

  /**
   * Add a node of a UML interaction overview (J116) from its library: an "Interaction Use" or an
   * "Inline Interaction", naming the interaction of a sequence diagram by that diagram's name, or
   * none (a new one is made when it is opened).
   */
  async addInteractionNode(label: 'Interaction Use' | 'Inline Interaction', name: string, interaction?: string): Promise<Locator> {
    await this.page.getByRole('button', { name: 'Add shape' }).click()
    await this.page.getByRole('tab', { name: 'UML interaction overview', exact: true }).click()
    await this.page.getByRole('button', { name: `Add ${label}`, exact: true }).click()
    const form = this.page.getByRole('form', { name: 'New box' })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    if (interaction !== undefined) await form.getByRole('combobox', { name: 'Interaction' }).selectOption({ label: interaction })
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    return this.element(name)
  }

  /** The relationships on the canvas that are UML relationships of a metaclass (J89). */
  umlRelationship(metaclass: string): Locator {
    return this.relationships.and(this.page.locator(`[data-uml="${metaclass}"]`))
  }

  /**
   * Draw a transition of a state machine (J105), from a card to another or back to itself: the
   * trigger, the guard and the effect each in a field of its own. A loop is drawn by leaving the
   * card and coming back onto it.
   */
  async connectTransition(from: string, to: string, parts: TransitionParts = {}): Promise<void> {
    const handle = this.connectionHandle(from)
    if (from !== to) await handle.dragTo(this.element(to))
    else {
      const grip = (await handle.boundingBox())!
      const card = (await this.element(from).boundingBox())!
      await this.page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
      await this.page.mouse.down()
      await this.page.mouse.move(card.x + card.width + 60, card.y + card.height / 2, { steps: 5 })
      await this.page.mouse.move(card.x + card.width / 2, card.y + card.height / 2, { steps: 5 })
      await this.page.mouse.up()
    }
    await this.openLineStyle()
    await this.page.getByRole('combobox', { name: 'UML relationship' }).selectOption('Transition')
    await this.fillTransition(parts)
  }

  /** Open the form of a transition by its label and change some of its parts (J105). */
  async editTransition(label: string, parts: TransitionParts): Promise<void> {
    await this.dblclickLabel(label)
    await this.fillTransition(parts)
  }

  private async fillTransition(parts: TransitionParts): Promise<void> {
    for (const [field, value] of [['Trigger', parts.trigger], ['Guard', parts.guard], ['Effect', parts.effect]] as const) {
      if (value !== undefined) await this.page.getByRole('textbox', { name: field, exact: true }).fill(value)
    }
    await this.page.getByRole('textbox', { name: 'Trigger', exact: true }).press('Enter')
  }

  /** An entry of the key (J92) by the words that name it, with what it means beside them. */
  keyEntry(words: string): Locator {
    const exact = new RegExp(`^\\s*${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`)
    return this.key.getByRole('listitem').filter({ has: this.page.getByTestId('key-words').filter({ hasText: exact }) })
  }

  /** Say what an entry of the key means (J92): press it, type, Enter. An empty text takes the meaning off. */
  async mean(words: string, meaning: string): Promise<void> {
    await this.key.getByRole('button', { name: `What ${words} means`, exact: true }).click()
    const field = this.key.getByRole('textbox', { name: `Meaning of ${words}` })
    await field.fill(meaning)
    await field.press('Enter')
    await expect(field).toHaveCount(0)
  }

  /** The header's menu "More" (J129): the lock, the themes and, without a server, the site. */
  get moreButton(): Locator {
    return this.page.getByRole('button', { name: 'More', exact: true })
  }

  /**
   * Open "Display" in "More" (J178): the themes and the colour preview, in a submenu of their
   * own. The pointer goes into it as a hand moves it, along its entry, so it stays open.
   */
  async display(): Promise<Locator> {
    await this.moreButton.click()
    const item = this.page.getByRole('menuitem', { name: /^Display/ })
    await item.click()
    const sub = this.page.getByRole('menu').filter({ has: this.page.getByRole('group', { name: 'Theme' }) })
    await expect(sub).toBeVisible()
    const from = (await item.boundingBox())!
    const to = (await sub.boundingBox())!
    const y = Math.min(Math.max(from.y + from.height / 2, to.y + 8), to.y + to.height - 8)
    const x = to.x > from.x ? to.x + 12 : to.x + to.width - 12
    await this.page.mouse.move(x, y, { steps: 8 })
    return sub
  }

  /** Choose a theme (J54) or a colour preview (#51) in "Display": the menu closes. */
  async chooseDisplay(name: string, group: 'Theme' | 'Colour vision' = 'Theme'): Promise<void> {
    const sub = await this.display()
    await sub.getByRole('group', { name: group }).getByRole('menuitemradio', { name, exact: true }).click()
    await expect(this.page.getByRole('menuitemradio')).toHaveCount(0)
  }

  /** Open a workspace file (J64) of this name with these entries of its log: "Import workspace" in the menu of the workspaces. */
  async importWorkspace(name: string, entries: object[]): Promise<void> {
    await this.workspace.click()
    const choosing = this.page.waitForEvent('filechooser')
    await this.page.getByRole('menuitem', { name: 'Import workspace' }).click()
    await (await choosing).setFiles({ name: 'workspace.drillgram.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'drillgram-workspace', version: 1, name, entries })) })
  }

  /** Lock or unlock the workspace in this browser (J66): "Lock" in the menu "More". */
  async toggleLock(): Promise<void> {
    await this.moreButton.click()
    await this.page.getByRole('menuitemcheckbox', { name: 'Lock', exact: true }).click()
  }

  /** Whether "Lock" in the menu "More" is ticked (J66). */
  async expectLocked(locked: boolean): Promise<void> {
    await this.moreButton.click()
    await expect(this.page.getByRole('menuitemcheckbox', { name: 'Lock', exact: true })).toHaveAttribute('aria-checked', String(locked))
    await this.page.keyboard.press('Escape')
  }

  /** Tick or untick "Arrange for short lines" in the menu "More" (J131): how Arrange lays the diagram out, in this browser. */
  async toggleShortLines(): Promise<void> {
    await this.moreButton.click()
    await this.page.getByRole('menuitemcheckbox', { name: 'Arrange for short lines', exact: true }).click()
  }

  /** Whether "Arrange for short lines" in the menu "More" is ticked (J131). */
  async expectShortLines(on: boolean): Promise<void> {
    await this.moreButton.click()
    await expect(this.page.getByRole('menuitemcheckbox', { name: 'Arrange for short lines', exact: true })).toHaveAttribute('aria-checked', String(on))
    await this.page.keyboard.press('Escape')
  }

  /** "Decisions" in the header (J101); below 1024 px it is in the menu "More" (J129). */
  async toggleDecisions(): Promise<void> {
    const button = this.page.getByRole('button', { name: 'Decisions', exact: true })
    if (await button.isVisible()) return button.click()
    await this.moreButton.click()
    await this.page.getByRole('menuitem', { name: 'Decisions' }).click()
  }

  /** "About this site" in the menu "More" (J62, J71): the app without a server. */
  async aboutSite(): Promise<void> {
    await this.moreButton.click()
    await this.page.getByRole('menuitem', { name: 'About this site' }).click()
  }

  /** The error cards in the top right corner, the oldest first. */
  get errors(): Locator {
    return this.page.getByRole('list', { name: 'Errors' }).getByRole('alert')
  }

  get boundaryRelationships(): Locator {
    return this.canvas.getByTestId('boundary-relationship')
  }

  /** Where their labels stand. */
  get boundaryLabels(): Locator {
    return this.canvas.locator(this.parts.frameLineLabel)
  }

  /** The name on the frame of the opened box, with its kind. */
  get boundaryName(): Locator {
    return this.canvas.getByTestId('boundary-name')
  }

  /**
   * Which lines and labels lie on the name of a frame, in words; empty when all is well. The
   * names of the frames around cards (groups) and of the opened box's frame; every relationship
   * and every connector to the frame, with its label.
   */
  async overFrameNames(): Promise<string[]> {
    type Box = { x: number; y: number; width: number; height: number }
    const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    const names: { name: string; box: Box }[] = []
    for (const frame of await this.groups.all()) {
      const button = frame.getByRole('button', { name: /^Group / })
      const box = await button.boundingBox()
      if (box) names.push({ name: (await button.getAttribute('aria-label'))!.replace(/^Group /, ''), box })
    }
    if ((await this.boundaryName.count()) > 0) {
      const box = await this.boundaryName.boundingBox()
      if (box) names.push({ name: (await this.boundaryName.innerText()).replace(/\s+/g, ' ').trim(), box })
    }
    const lines: { name: string; points: Point[]; label?: Box }[] = []
    for (const line of await this.relationships.all()) {
      const name = (await line.getAttribute('aria-label')) ?? 'a line'
      // The aria-label says "From to To: label".
      const said = name.split(': ').slice(1).join(': ')
      const label = said ? ((await line.getByText(said, { exact: true }).boundingBox()) ?? undefined) : undefined
      lines.push({ name, points: await this.pointsAlong(line), label })
    }
    const toFrame = await this.boundaryConnectors.all()
    const labels = await this.boundaryLabels.all()
    for (const [i, line] of toFrame.entries()) {
      const label = labels[i] ? ((await labels[i].boundingBox()) ?? undefined) : undefined
      lines.push({ name: `the connector to the frame ${i + 1}`, points: await this.pointsOfPath(line), label })
    }
    if (names.length === 0 || lines.length === 0) return [`nothing to look at: ${names.length} names, ${lines.length} lines`]
    const found: string[] = []
    for (const { name, box } of names) {
      for (const line of lines) {
        // A point of a line counts when it is inside the name, a pixel away from its edge.
        const on = line.points.some((p) => p.x > box.x + 1 && p.x < box.x + box.width - 1 && p.y > box.y + 1 && p.y < box.y + box.height - 1)
        if (on) found.push(`"${line.name}" runs over the name "${name}"`)
        if (line.label && overlap(line.label, box)) found.push(`the label of "${line.name}" lies on the name "${name}"`)
      }
    }
    return found
  }

  /**
   * Open the form of a card: select it, then press "Edit" on its corner; zoomed far out, in the
   * bar over it, which then has the card's actions (J169).
   */
  async openEditForm(name: string): Promise<void> {
    await this.element(name).click()
    const far = await this.isFarOut()
    await (far ? this.selectedCardButton('Edit') : this.element(name).getByRole('button', { name: 'Edit' })).click()
  }

  /** Open the form of a relationship: double-click its label. */
  async openRelationshipForm(label: string): Promise<void> {
    await this.dblclickLabel(label)
  }

  /**
   * Open "Style" in the open form of a line: its colour, line style, UML kind and constraint wait
   * under it. Open already (remembered, or the line has a style of its own), it stays open.
   */
  async openLineStyle(): Promise<void> {
    const style = this.page.getByRole('button', { name: 'Style', exact: true })
    if ((await style.getAttribute('aria-expanded')) !== 'true') await style.click()
    await expect(style).toHaveAttribute('aria-expanded', 'true')
  }

  /**
   * Double-click a connector's label. The text itself lets the pointer through to the box behind
   * it, which belongs to the connector: so the click is aimed at the text without waiting for the
   * text to take it. Where the label cannot be pressed, a user picks the line out first
   * (`chooseLine`): far out it waits until its line is pointed at or chosen, on a touch screen
   * too (#72), and the bar over a selected card may lie over it (#73). Chosen, the label shows,
   * and nothing lies over it.
   */
  private async dblclickLabel(label: string): Promise<void> {
    const text = this.relationship(label).getByText(label)
    if (!(await text.isVisible()) || (await this.coverOfLabel(label)) !== undefined) {
      await this.chooseLine(label)
      await expect(text).toBeVisible()
      expect(await this.coverOfLabel(label), `What lies over the label "${label}" of the chosen line`).toBeUndefined()
    }
    await text.dblclick({ force: true })
  }

  /**
   * Press a line, as a user picks it out (#72): at a point of it where the line itself is on top
   * and no card is within a finger's width; with a finger on a touch screen. It is chosen: drawn
   * in ink, and far out its label shows. Fails where no such point is: the line is not drawn
   * where it can be pressed.
   */
  async chooseLine(label: string): Promise<void> {
    const line = this.relationship(label)
    const free = await this.freePointOf(label)
    const finger = await this.page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    await (finger ? this.page.touchscreen.tap(free.x, free.y) : this.page.mouse.click(free.x, free.y))
    await this.expectSelected(line)
  }

  /** Point at a line with the mouse, where the line itself is on top and no card is near (`chooseLine`). */
  async pointAtLine(label: string): Promise<void> {
    const free = await this.freePointOf(label)
    await this.page.mouse.move(free.x, free.y)
  }

  /** A point of a line clear of the cards, where nothing lies over it (`chooseLine`). */
  private async freePointOf(label: string): Promise<Point> {
    const line = this.relationship(label)
    const points = await this.pointsAlong(line)
    // The line's own element under the point: its name may say more than the label (a UML
    // stereotype: "plug to out: «delegate» hands on").
    const free = await line.evaluate((self, { points, card }) => {
      const cards = [...document.querySelectorAll(card)].map((card) => card.getBoundingClientRect())
      const clear = (p: { x: number; y: number }) => cards.every((card) => p.x < card.left - 12 || p.x > card.right + 12 || p.y < card.top - 12 || p.y > card.bottom + 12)
      const own = (p: { x: number; y: number }) => document.elementFromPoint(p.x, p.y)?.closest('[data-testid="relationship"]') === self
      // On whole pixels, and the line on top 3 px around too: at the very edge of what lies over
      // the line (the bar of a selected card), WebKit gave the press to that (J95).
      const around = (p: { x: number; y: number }) => [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([dx, dy]) => own({ x: p.x + dx!, y: p.y + dy! }))
      return points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })).find((p) => clear(p) && around(p))
    }, { points, card: this.parts.card })
    expect(free, `A point of the line "${label}" clear of the cards, where nothing lies over it`).toBeDefined()
    return free!
  }

  /**
   * An OCL constraint on a relationship (#42): "Add constraint" in the form of the line, then the
   * OCL under "Constraint", added.
   */
  async addConstraintOnRelationship(label: string, specification: string): Promise<void> {
    await this.dblclickLabel(label)
    await this.openLineStyle()
    await this.page.getByRole('button', { name: 'Add constraint' }).click()
    const form = this.page.getByRole('form', { name: 'New box' })
    await form.getByRole('textbox', { name: 'Constraint' }).fill(specification)
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(form).toHaveCount(0)
  }

  /** Open a connector's label with a double-click on it, and give it another one. */
  async relabel(label: string, to: string, technology?: string): Promise<void> {
    await this.dblclickLabel(label)
    const field = this.page.getByRole('textbox', { name: 'Relationship label' })
    await expect(field).toHaveValue(label)
    if (technology !== undefined) {
      await this.page.getByRole('textbox', { name: 'Relationship technology' }).fill(technology)
    }
    await field.fill(to)
    await this.page.keyboard.press('Enter')
  }

  /** Open a connector's label with a double-click on it, and delete the connector. */
  async deleteRelationship(label: string): Promise<void> {
    await this.dblclickLabel(label)
    await this.page.getByRole('button', { name: 'Delete relationship' }).click()
  }

  /** Open the icons of a card: select it, then press the button on its corner. */
  async openIconPicker(name: string): Promise<void> {
    await this.element(name).click()
    await this.element(name).getByRole('button', { name: 'Icons' }).click()
  }

  /** The panel icons are picked from. */
  get iconPicker(): Locator {
    return this.page.getByRole('dialog', { name: 'Icons' })
  }

  /** A point on the canvas, as parts of its width and height (0.5, 0.5 is the middle). */
  async canvasPoint(across: number, down: number): Promise<Point> {
    const box = await this.canvas.boundingBox()
    if (!box) throw new Error('Canvas is not visible')
    return { x: Math.round(box.x + box.width * across), y: Math.round(box.y + box.height * down) }
  }

  /** Right-click the canvas at a point of the screen: opens the quick menu around it. */
  async openQuickMenu(at: Point): Promise<void> {
    await this.page.mouse.click(at.x, at.y, { button: 'right' })
  }

  /** The round menu a right-click on the empty canvas opens. */
  get quickMenu(): Locator {
    return this.page.getByRole('menu', { name: 'Quick menu' })
  }

  /** Add a card to the selection: a click with Ctrl held (Cmd on a Mac). */
  async selectAlso(name: string): Promise<void> {
    await this.element(name).click({ modifiers: ['ControlOrMeta'] })
  }

  /** Select cards by drawing a frame around them on the canvas, with Shift held; `midway` with the hand half way. */
  async selectFrame(names: string[], midway?: () => Promise<void>): Promise<void> {
    const boxes = await Promise.all(names.map((name) => this.element(name).boundingBox()))
    const found = boxes.filter((box) => box !== null)
    if (found.length !== names.length) throw new Error('Not every card is visible')
    const MARGIN = 8
    const left = Math.min(...found.map((box) => box.x)) - MARGIN
    const top = Math.min(...found.map((box) => box.y)) - MARGIN
    const right = Math.max(...found.map((box) => box.x + box.width)) + MARGIN
    const bottom = Math.max(...found.map((box) => box.y + box.height)) + MARGIN
    await this.page.keyboard.down('Shift')
    await this.page.mouse.move(left, top)
    await this.page.mouse.down()
    await this.page.mouse.move((left + right) / 2, (top + bottom) / 2, { steps: 4 })
    await midway?.()
    await this.page.mouse.move(right, bottom, { steps: 4 })
    await this.page.mouse.up()
    await this.page.keyboard.up('Shift')
  }

  /** "Arrange", which is "Stop arranging" while the layout engine works: at rest once `aria-busy` is false. */
  get arrangeButton(): Locator {
    return this.page.getByRole('button', { name: /^(Arrange|Stop arranging)$/ })
  }

  /**
   * Every value an attribute of the element takes from now on, in order. The browser notes a
   * value only when the page had the time to show it: a value set and taken back in one go, with
   * the page standing still in between, is never seen.
   */
  async recordAttribute(locator: Locator, name: string): Promise<() => Promise<(string | null)[]>> {
    const seen = await locator.evaluateHandle((element, attribute) => {
      const values: (string | null)[] = []
      new MutationObserver(() => values.push(element.getAttribute(attribute))).observe(element, {
        attributes: true,
        attributeFilter: [attribute],
      })
      return values
    }, name)
    return () => seen.jsonValue()
  }

  // Exact: the note of an arrangement (J125) has an "Undo" of its own.
  async undo(): Promise<void> {
    await this.page.getByRole('button', { name: 'Undo', exact: true }).click()
  }

  async redo(): Promise<void> {
    await this.page.getByRole('button', { name: 'Redo', exact: true }).click()
  }

  /**
   * From now on all that moves by itself stands where it begins, and so does the page's clock: a test
   * looks at the moments it steps to (`motionAt`), and not at how far a machine has come. For a reader
   * who wants to see things move, unless `less`. Until `motionGoesOn`.
   */
  async holdMotion({ less = false } = {}): Promise<void> {
    await this.page.emulateMedia({ reducedMotion: less ? 'reduce' : 'no-preference' })
    await this.page.clock.pauseAt((await this.page.evaluate(() => Date.now())) + 5000)
    // Every test's page has all motion of its styles off (fixtures.ts).
    if (!less) await this.page.evaluate(() => document.querySelectorAll('[data-no-motion]').forEach((style) => style.remove()))
    await this.page.evaluate(() => {
      const stand = (motion: Animation) => {
        motion.pause()
        motion.currentTime = Number(document.documentElement.dataset.motionAt ?? 0)
      }
      const { animate } = Element.prototype
      Element.prototype.animate = function (...what) {
        const motion = animate.apply(this, what)
        stand(motion)
        return motion
      }
      for (const begun of ['transitionrun', 'animationstart']) document.addEventListener(begun, () => document.getAnimations().forEach(stand), { capture: true })
    })
  }

  /** All that moves by itself is so many ms on its way from here on, what begins only then too. */
  async motionAt(ms: number): Promise<void> {
    await this.page.evaluate((ms) => {
      document.documentElement.dataset.motionAt = String(ms)
      for (const motion of document.getAnimations()) {
        motion.pause()
        motion.currentTime = ms
      }
    }, ms)
  }

  /** Where the middle of a card is drawn on the screen, as it moves: to the pixel. */
  async middleDrawn(card: Locator): Promise<{ x: number; y: number }> {
    if (!this.paints) {
      const { x, y, width, height } = (await this.shapeOf(card).boundingBox())!
      return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
    }
    // Found and asked in one: what is painted of a card is another element once its picture is.
    const piece = await card.getAttribute('data-for')
    return this.canvas.locator(this.parts.painting!).evaluate((painting, piece) => {
      const { x, y, width, height } = painting.querySelector(`[data-piece="${piece}"]`)!.getBoundingClientRect()
      return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
    }, piece)
  }

  /** The page's clock is moved on, for what waits for it, and goes on by itself again. */
  async motionGoesOn(): Promise<void> {
    await this.page.clock.runFor(2000)
    await this.page.clock.resume()
  }

  /** How much of a connector is seen as it is drawn: 1 all, 0 nothing, with what it stands in. */
  async seenOf(connector: Locator): Promise<number> {
    return this.lookOf(await this.drawn(connector), (drawn) => drawn.evaluate((element) => {
      let seen = 1
      for (let on: Element | null = element; on; on = on.parentElement) seen *= Number(getComputedStyle(on).opacity)
      return seen
    }))
  }

  /** What undo, redo or Arrange just changed, in words (J125). */
  get changeNote(): Locator {
    return this.page.getByTestId('change-note')
  }

  /** The note's chip, with its words and its "Undo" (J125). */
  get changeNoteChip(): Locator {
    return this.page.locator('[data-change-note]')
  }

  /** "Undo" in the note of an arrangement or a delete (J125, J151). */
  get changeNoteUndo(): Locator {
    return this.changeNoteChip.getByRole('button', { name: 'Undo' })
  }

  /** Show the history: the timeline and the change log. */
  async openHistory(): Promise<void> {
    await this.page.getByRole('button', { name: 'History' }).click()
  }

  /** The history panel: the timeline, the change log and what a change would drop. */
  get history(): Locator {
    return this.page.getByRole('complementary', { name: 'History' })
  }

  /** The entries of the change log, oldest first. */
  get changes(): Locator {
    return this.page.getByRole('list', { name: 'Change log' }).getByRole('listitem')
  }

  get timeline(): Locator {
    return this.page.getByRole('slider', { name: 'Timeline' })
  }

  /** The bar over the canvas while the timeline shows the past (J150): which change, "Back to now", "Restore this version". */
  get pastBar(): Locator {
    return this.page.getByRole('region', { name: 'Viewing the past' })
  }

  /** Pick a change in the open history by its number (1: the first): the diagram as it was after it. */
  async pickChange(number: number): Promise<void> {
    await this.changes.nth(number - 1).getByRole('button').click()
  }

  /** The count of hints in the header (J87): "3 hints", "1 hint", "No hints" (its icon alone) or "Hints off". */
  get hintCount(): Locator {
    return this.page.getByRole('button', { name: /^(\d+ hints?|No hints|Hints off)$/ })
  }

  /** The panel the count opens: the hints of the workspace and its rule sets. */
  get hintsPanel(): Locator {
    return this.page.getByRole('complementary', { name: 'Hints' })
  }

  /** The hints in the panel, one line each. */
  get hints(): Locator {
    return this.hintsPanel.getByRole('list', { name: 'Hints found' }).getByRole('listitem')
  }

  /**
   * Open the hints: press the count in the header. The count opens and closes them, so they must
   * be closed first: a failure then says which of the two went wrong (J87 on WebKit, once, #45).
   */
  async openHints(): Promise<void> {
    await expect(this.hintsPanel, 'The hints are open already: pressing the count would close them').toHaveCount(0)
    await this.hintCount.click()
    await expect(this.hintsPanel, 'The count was pressed and the hints did not open').toBeVisible()
  }

  /** Press a hint in the panel: its view opens with its card or line. */
  async goToHint(text: string): Promise<void> {
    await this.hints.filter({ hasText: text }).getByRole('button', { name: text }).click()
  }

  /** Press a hint's pencil ("Open its form"): its card's form, or its line's. */
  async editHint(text: string): Promise<void> {
    await this.hints.filter({ hasText: text }).getByRole('button', { name: 'Open its form' }).click()
  }

  /** Ignore a hint where it is ("Ignore here"). */
  async ignoreHint(text: string): Promise<void> {
    await this.hints.filter({ hasText: text }).getByRole('button', { name: 'Ignore here' }).click()
  }

  /** The switch of a rule set in the hints panel ("C4 rules"). */
  ruleSet(name: string): Locator {
    return this.hintsPanel.getByRole('switch', { name: `${name} rules` })
  }

  /** The marker of hints on a card: pressed, it opens the hints. */
  hintMark(name: string): Locator {
    return this.element(name).getByRole('button', { name: HINT_MARK })
  }

  /** Every marker of hints on the canvas, on cards and on lines. */
  get hintMarks(): Locator {
    return this.canvas.getByRole('button', { name: HINT_MARK })
  }

  /**
   * Drag the timeline's handle to after the change with this number (0: before the first one),
   * without letting go. Let go with `page.mouse.up()`.
   */
  async holdTimelineAt(position: number): Promise<void> {
    const box = await this.timeline.boundingBox()
    if (!box) throw new Error('The timeline is not visible')
    const last = Number(await this.timeline.getAttribute('max'))
    const now = Number(await this.timeline.inputValue())
    // The handle of a range input is about 16 px wide and stays inside the track.
    const HANDLE = 16
    const x = (value: number) => box.x + HANDLE / 2 + (value / last) * (box.width - HANDLE)
    const y = box.y + box.height / 2
    await this.page.mouse.move(x(now), y)
    await this.page.mouse.down()
    await this.page.mouse.move(x(position), y, { steps: 5 })
  }

  /**
   * Zoom into an element: a software system opens its System Context diagram, and from there its
   * Container diagram; a container opens its Component diagram.
   */
  async drillDown(name: string): Promise<void> {
    await this.openButton(name).click()
  }

  /** The bar over the selected card, zoomed far out. */
  get selectedCardToolbar(): Locator {
    return this.page.getByRole('toolbar', { name: 'Selected card' })
  }

  /** A button of the bar over the selected card, zoomed far out: "Open", "Edit", "More actions". */
  selectedCardButton(name: string): Locator {
    return this.page.getByRole('toolbar', { name: 'Selected card' }).getByRole('button', { name, exact: true })
  }

  /** The magnifier on an element's card that opens it. */
  openButton(name: string): Locator {
    return this.element(name).getByRole('button', { name: new RegExp(`^Open ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(,|$)`) })
  }

  /** Go back up by clicking a breadcrumb entry: "Overview", a system's name or "Containers". */
  async backTo(level: string): Promise<void> {
    await this.breadcrumb.getByRole('link', { name: level }).click()
  }

  /** The breadcrumb's entry of the open box: where the editor is (`aria-current="page"`). */
  get openLevel(): Locator {
    return this.breadcrumb.locator('[aria-current="page"]')
  }

  /**
   * Whether all of its words are seen: none cut off by its own end ("Web S…"), and none by a box
   * around it that hides what runs over its edge.
   */
  async whole(thing: Locator): Promise<boolean> {
    return thing.evaluate((element) => {
      const box = element.getBoundingClientRect()
      if (box.width === 0 || element.scrollWidth > element.clientWidth) return false
      for (let around = element.parentElement; around; around = around.parentElement) {
        if (getComputedStyle(around).overflowX === 'visible') continue
        const edge = around.getBoundingClientRect()
        if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5) return false
      }
      return true
    })
  }

  /**
   * The screen says which box is open (#70): its breadcrumb entry whole, or, where even that has no
   * room, the title over the canvas, on the screen and whole.
   */
  async expectOpenBoxNamed(name: string): Promise<void> {
    await expect(this.openLevel).toHaveText(name)
    // A container's diagram names its system first: "Web Shop - Shop API" (J93).
    await expect(this.title).toContainText(name)
    await expect
      .poll(async () => (await this.whole(this.openLevel)) || ((await this.onScreen(this.title)) && (await this.whole(this.title)) && (await this.title.boundingBox())!.width > 20))
      .toBe(true)
  }

  /** The header button of the File menu: Import, Export, Share, Clear. It spins while an export is made. */
  get fileButton(): Locator {
    return this.page.getByRole('button', { name: 'File', exact: true })
  }

  /**
   * Open the File menu and go down its entries, e.g. ['Export', 'PNG'] or ['Clear workspace']. Into
   * a submenu the pointer goes as a hand moves it, along its entry: a jump across the menu would
   * leave the entry for another and close the submenu.
   */
  async fileMenu(path: string[]): Promise<void> {
    await this.fileButton.click()
    for (const [i, entry] of path.entries()) {
      const item = this.page.getByRole('menuitem', { name: entry, exact: i < path.length - 1 }).first()
      await item.click()
      if (i === path.length - 1) break
      const from = (await item.boundingBox())!
      const sub = this.page.getByRole('menu').last()
      await expect(sub).toBeVisible()
      const to = (await sub.boundingBox())!
      const y = Math.min(Math.max(from.y + from.height / 2, to.y + 8), to.y + to.height - 8)
      const x = to.x > from.x ? to.x + 12 : to.x + to.width - 12
      await this.page.mouse.move(x, y, { steps: 8 })
    }
  }

  async exportAs(format: ExportFormat): Promise<Download> {
    const download = this.page.waitForEvent('download')
    await this.fileMenu(['Export', format])
    return download
  }

  // Helpers for journeys J9 to J18. Their features do not exist yet (see the note at the top).

  /** Ctrl + wheel over the canvas centre; a negative delta zooms in. Desktop only. */
  async zoomWithWheel(deltaY: number): Promise<void> {
    const mid = await centre(this.canvas)
    await this.page.mouse.move(mid.x, mid.y)
    await this.page.keyboard.down('Control')
    await this.page.mouse.wheel(0, deltaY)
    await this.page.keyboard.up('Control')
  }

  /** Drag the empty canvas, starting at the middle of its right edge. */
  async pan(by: Point, midway?: () => Promise<void>): Promise<void> {
    const box = await this.canvas.boundingBox()
    if (!box) throw new Error('Canvas is not visible')
    // From the empty canvas near its right edge: a card there would be dragged instead.
    const heights = [0.5, 0.35, 0.65, 0.2, 0.8].map((at) => ({ x: box.x + box.width - 20, y: box.y + box.height * at }))
    const empty = await this.page.evaluate(
      ({ points, empty }) => points.findIndex((p) => document.elementFromPoint(p.x, p.y)?.matches(empty) === true),
      { points: heights, empty: this.parts.empty },
    )
    const start = heights[Math.max(0, empty)]!
    await this.page.mouse.move(start.x, start.y)
    await this.page.mouse.down()
    await this.page.mouse.move(start.x + by.x / 2, start.y + by.y / 2, { steps: 3 })
    await midway?.()
    await this.page.mouse.move(start.x + by.x, start.y + by.y, { steps: 3 })
    await this.page.mouse.up()
  }

  /** Hold M and press a number: the view is that camera mark (J73). */
  async setMark(n: number): Promise<void> {
    await this.page.keyboard.down('m')
    await this.page.keyboard.press(String(n))
    await this.page.keyboard.up('m')
  }

  /** Press M, then a number: the view goes to that camera mark (J73). */
  async jumpToMark(n: number): Promise<void> {
    await this.page.keyboard.press('m')
    await this.page.keyboard.press(String(n))
  }

  async fitToScreen(): Promise<void> {
    await this.page.getByRole('button', { name: 'Fit to screen' }).click()
  }

  async newDiagram(kind: DiagramKind, name: string): Promise<void> {
    await this.page.getByRole('button', { name: 'New diagram' }).click()
    await this.page.getByRole('menuitem', { name: kind }).click()
    await this.page.getByRole('textbox', { name: 'Diagram name' }).fill(name)
    await this.page.keyboard.press('Enter')
  }

  async openDiagram(name: string): Promise<void> {
    await this.page.getByRole('navigation', { name: 'Diagrams' }).getByRole('link', { name }).click()
  }

  /** Place an object that is already in the model on the open diagram. */
  async addExisting(name: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Add existing object' }).click()
    await this.page.getByRole('option', { name }).click()
  }

  /** Open the command palette, search and open the first result. */
  async searchAndOpen(text: string): Promise<void> {
    await this.page.keyboard.press('ControlOrMeta+k')
    await this.page.getByRole('combobox', { name: 'Search' }).fill(text)
    await this.page.keyboard.press('Enter')
  }

  /** Give an element a tag (J12) with "Tags" on its card; the group and the tag are made when they are new. */
  async tag(element: string, group: string, tag: string): Promise<void> {
    await this.cardAction(element, 'Tags')
    const form = this.page.getByRole('form', { name: `Tags of ${element}` })
    await this.expectCursorStaysIn(form.getByRole('combobox', { name: 'Tag group' }))
    await form.getByRole('combobox', { name: 'Tag group' }).fill(group)
    await form.getByRole('combobox', { name: 'Tag name' }).fill(tag)
    await this.page.keyboard.press('Enter')
    await expect(form).toBeHidden()
  }

  /** The panel of the tags and perspectives (J12). */
  get tagsPanel(): Locator {
    return this.page.getByRole('complementary', { name: 'Tags and perspectives' })
  }

  /** Open the panel of the tags, from "Model views". */
  async openTags(): Promise<void> {
    if (await this.tagsPanel.isVisible()) return
    await this.modelView('Tags and perspectives')
    await expect(this.tagsPanel).toBeVisible()
  }

  /** A tag in the panel, by its name. */
  tagEntry(name: string): Locator {
    return this.tagsPanel.getByRole('listitem', { name, exact: true })
  }

  /** Switch the focus on a tag, or hiding it, on or off, in the panel of the tags. */
  async toggleTag(action: 'Focus' | 'Hide', tag: string): Promise<void> {
    await this.openTags()
    await this.tagsPanel.getByRole('button', { name: `${action} ${tag}`, exact: true }).click()
  }

  /** Switch the perspective of a tag group on or off (J12). */
  async perspective(group: string): Promise<void> {
    await this.openTags()
    await this.tagsPanel.getByRole('button', { name: `Perspective ${group}`, exact: true }).click()
  }

  /** The badge a perspective puts on a card: its tag of the perspective's group. */
  perspectiveBadge(name: string): Locator {
    return this.element(name).getByTestId('perspective-badge')
  }

  /** Rename a tag in the panel of the tags. */
  async renameTag(name: string, to: string): Promise<void> {
    await this.tagEntry(name).getByRole('button', { name: `Rename the tag ${name}` }).click()
    await this.tagsPanel.getByRole('textbox', { name: 'Tag name' }).fill(to)
    await this.page.keyboard.press('Enter')
  }

  /** The note of a view that says what it leaves off (J94): "Left off this view". */
  get leftOffNote(): Locator {
    return this.page.getByRole('note', { name: 'Left off this view' })
  }

  /** Leave a card off the open view with the button on it (J94). */
  async leaveOff(name: string): Promise<void> {
    await this.cardAction(name, 'Leave off this view')
  }

  /** Show a card that was left off the open view again, from its note (J94). */
  async showAgain(name: string): Promise<void> {
    await this.leftOffNote.getByRole('button', { name: `Show ${name} again` }).click()
  }

  /**
   * Move a box into another box, or out to the top (J121): "Move into…" in "More actions" on its
   * card, then the place picked by its name in the list ("The top: on the Overview", "Ride API, in
   * Ride Platform").
   */
  async moveInto(name: string, into: string): Promise<void> {
    await this.cardAction(name, 'Move into…')
    await this.page.getByRole('dialog', { name: `Move "${name}" into` }).getByRole('option', { name: into, exact: true }).click()
  }

  /** The list of "Change kind…" of a box (J122), once it is open. */
  kindDialog(name: string): Locator {
    return this.page.getByRole('dialog', { name: `Change the kind of "${name}"` })
  }

  /**
   * Change a box's kind (J122): "Change kind…" in "More actions" on its card, then the kind picked
   * by its name and library in the list ("Software System (C4)", "Box (Basic)").
   */
  async changeKind(name: string, to: string): Promise<void> {
    await this.cardAction(name, 'Change kind…')
    await this.kindDialog(name).getByRole('option', { name: to, exact: true }).click()
  }

  /** The list "Convert to Drillgram shape" of a card kept as drawn (J181) opens, once it is open. */
  convertDialog(name: string): Locator {
    return this.page.getByRole('dialog', { name: `Convert "${name}" to a Drillgram shape` })
  }

  /**
   * Convert a card kept as drawn (J181) to a shape of ours: its button "Convert to Drillgram shape",
   * then the kind picked by its name and library in the list ("Database (Basic)").
   */
  async convertDrawing(name: string, to: string): Promise<void> {
    await this.element(name).getByRole('button', { name: 'Convert to Drillgram shape' }).click()
    await this.convertDialog(name).getByRole('option', { name: to, exact: true }).click()
  }

  /** Open the whole model as a graph (J98), from the controls of the canvas; the dialog. */
  async openModelGraph(): Promise<Locator> {
    await this.modelView('Model graph')
    return this.page.getByRole('dialog', { name: 'Model graph' })
  }

  /** The nodes of the model's graph (J98), one per box. */
  get graphNodes(): Locator {
    return this.page.getByRole('dialog', { name: 'Model graph' }).getByTestId('graph-node')
  }

  /** A node of the model's graph by its name and type: "API [Container: Go]". */
  graphNode(name: string): Locator {
    return this.page.getByRole('dialog', { name: 'Model graph' }).getByRole('button', { name, exact: true })
  }

  /** Drag the empty corner of the model's graph (J98) by an offset: it pans. */
  async dragGraph(by: Point): Promise<void> {
    const box = await this.page.getByRole('dialog', { name: 'Model graph' }).getByTestId('graph-canvas').boundingBox()
    if (!box) throw new Error('The graph is not visible')
    const start = { x: box.x + box.width - 12, y: box.y + 12 }
    await this.page.mouse.move(start.x, start.y)
    await this.page.mouse.down()
    await this.page.mouse.move(start.x + by.x, start.y + by.y, { steps: 5 })
    await this.page.mouse.up()
  }

  /** Save the model's graph (J98) as a picture or as nodes and edges. */
  async exportGraph(format: 'SVG' | 'PNG' | 'JSON'): Promise<Download> {
    const download = this.page.waitForEvent('download')
    await this.page.getByRole('dialog', { name: 'Model graph' }).getByRole('button', { name: `Export the graph as ${format}` }).click()
    return download
  }

  /** Open the model as a tree (J98), from the controls of the canvas; the dialog. */
  async openModelTree(): Promise<Locator> {
    await this.modelView('Model tree')
    return this.page.getByRole('dialog', { name: 'Model tree' })
  }

  /** A line of the model's tree by its name and type: "API [Container: Go]". */
  treeLine(name: string): Locator {
    return this.page.getByRole('dialog', { name: 'Model tree' }).getByRole('button', { name, exact: true })
  }

  /** The item of the model's tree whose line has this name, with the lines under it. */
  treeItem(name: string): Locator {
    return this.page
      .getByRole('dialog', { name: 'Model tree' })
      .getByRole('treeitem')
      .filter({ has: this.page.getByRole('button', { name, exact: true }) })
      .first()
  }

  /** Add a flow (J13) to the box that is open, beside its views; it opens. */
  async newFlow(name: string): Promise<void> {
    await this.page.getByRole('button', { name: 'New flow' }).click()
    const form = this.page.getByRole('form', { name: 'New flow' })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    await form.getByRole('button', { name: 'Add flow' }).click()
  }

  /** The steps of the open flow, in their order. */
  get flowSteps(): Locator {
    return this.page.getByRole('list', { name: 'Steps' }).getByRole('listitem')
  }

  /**
   * Add a step to the open flow along the relationship with this label, with a text of its own;
   * `reply`: the other way round.
   */
  async addFlowStep(relationshipLabel: string, text: string, options: { technology?: string; reply?: boolean } = {}): Promise<void> {
    const form = this.page.getByRole('form', { name: 'Add step' })
    await form.getByRole('combobox', { name: 'Along' }).click()
    await this.page.getByRole('textbox', { name: 'Find a connection' }).fill(relationshipLabel)
    await this.page.getByRole('listbox', { name: 'Connections' }).getByRole('option', { name: relationshipLabel }).first().click()
    await form.getByRole('checkbox', { name: 'Reply' }).setChecked(options.reply ?? false)
    await form.getByRole('textbox', { name: 'Step technology' }).fill(options.technology ?? '')
    await form.getByRole('textbox', { name: 'Step text' }).fill(text)
    await form.getByRole('button', { name: 'Add step' }).click()
    await expect(form.getByRole('textbox', { name: 'Step text' })).toHaveValue('')
  }

  /**
   * Add a UML sequence diagram (J107) to the box that is open, beside its views; it opens. Asked
   * for in the notation picker, where it always is (J117); on a view with no picker (a sequence
   * diagram's own), in "Model views", where it is once UML is in use.
   */
  async newSequenceDiagram(name: string): Promise<void> {
    const sequence = this.page.getByRole('complementary', { name: 'Sequence' })
    await expect(this.notation.or(sequence).first()).toBeVisible()
    if (await this.notation.isVisible()) {
      await this.notation.click()
      await this.pickNotation('New sequence diagram…')
    } else await this.modelView('New sequence diagram')
    const form = this.page.getByRole('form', { name: 'New sequence diagram' })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    await form.getByRole('button', { name: 'Add sequence diagram' }).click()
    await expect(this.page.getByRole('complementary', { name: 'Sequence' })).toBeVisible()
  }

  /**
   * Add a SysML sequence view (SysML 7/10, J146) to the box that is open, beside its views; it
   * opens. Asked for in the notation picker, under "SysML…".
   */
  async newSysmlSequenceView(name: string): Promise<void> {
    await this.notation.click()
    await this.pickNotation('New SysML sequence view…')
    const form = this.page.getByRole('form', { name: 'New SysML sequence view' })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    await form.getByRole('button', { name: 'Add sequence view' }).click()
    await expect(this.page.getByRole('complementary', { name: 'Sequence' })).toBeVisible()
  }

  /**
   * Draw the interaction of the open sequence diagram again as a communication diagram (J112): a
   * view of its own beside it, which opens.
   */
  async newCommunicationDiagram(name: string): Promise<void> {
    await this.page.getByRole('button', { name: 'New communication diagram' }).click()
    const form = this.page.getByRole('form', { name: 'New communication diagram' })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    await form.getByRole('button', { name: 'Add communication diagram' }).click()
    await expect(this.page.getByRole('complementary', { name: 'Communication' })).toBeVisible()
  }

  /**
   * Draw the interaction of the open sequence diagram again as a timing diagram (J115): a view of
   * its own beside it, which opens.
   */
  async newTimingDiagram(name: string): Promise<void> {
    await this.page.getByRole('button', { name: 'New timing diagram' }).click()
    const form = this.page.getByRole('form', { name: 'New timing diagram' })
    await form.getByRole('textbox', { name: 'Title' }).fill(name)
    await form.getByRole('button', { name: 'Add timing diagram' }).click()
    await expect(this.page.getByRole('complementary', { name: 'Timing' })).toBeVisible()
  }

  /** The lifelines of the open sequence (J97, J107), left to right: a dashed line down from each card. */
  get lifelines(): Locator {
    return this.paints ? this.canvas.locator(`${this.parts.painting} [data-piece^="lifeline:"]`) : this.canvas.getByTestId('lifeline')
  }

  /** The dot of an event occurrence on its lifeline (J146), without the name beside it. */
  async dotOf(event: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(event)).locator('circle') : event
  }

  /** The activations on them (J107): from a call to its reply. */
  get activations(): Locator {
    return this.paints ? this.canvas.locator(`${this.parts.painting} [data-piece^="activation:"]`) : this.canvas.getByTestId('activation')
  }

  /** The arrow of a message, of a sequence or of a timing diagram. */
  async messageLineOf(message: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(message)).locator('> path').first() : message.getByTestId(/^(sequence|message|timing-message)-line$/)
  }

  /** What a message says, with its ground: where a hand takes it. */
  messageLabelOf(message: Locator): Locator {
    return this.paints ? message.locator(this.parts.labelGround) : message.getByTestId(/^(sequence|message)-label$/)
  }

  /** The guards in a combined fragment (J107), each in brackets. */
  async guardsOf(fragment: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(fragment)).locator('text[data-part=guard]') : fragment.getByTestId('fragment-guard')
  }

  /** The states a band of a timing diagram (J115) names at their levels, or the values in it. */
  async statesOf(timeline: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(timeline)).locator('text[data-part=level], text[data-part=value]') : timeline.getByTestId(/^(state-name|timeline-value)$/)
  }

  /** The bar of a constraint of a timing diagram (J115), from its first time to its last. */
  async constraintBarOf(constraint: Locator): Promise<Locator> {
    return this.paints ? (await this.drawn(constraint)).locator('path') : constraint.getByTestId('time-constraint-line')
  }

  /** The bands of the open timing diagram, top to bottom (J115): `data-style` says state or value. */
  get timelines(): Locator {
    return this.canvas.getByTestId('timeline')
  }

  /** The state changes on the open timing diagram (J115), each a point to press or drag. */
  get stateChanges(): Locator {
    return this.canvas.getByTestId('state-change')
  }

  /** The constraints on the open timing diagram (J115), each its text. */
  get timeConstraints(): Locator {
    return this.canvas.getByTestId('time-constraint')
  }

  /** The messages on the open timing diagram (J115). */
  get timingMessages(): Locator {
    return this.canvas.getByTestId('timing-message')
  }

  /** On a timing diagram (J115): from a time on, a lifeline is in a state. */
  async addStateChange(lifeline: string, at: number, state: string): Promise<void> {
    const form = this.page.getByRole('form', { name: 'Add state change' })
    await form.getByRole('combobox', { name: 'Lifeline' }).selectOption({ label: lifeline })
    await form.getByRole('spinbutton', { name: 'At' }).fill(String(at))
    await form.getByRole('textbox', { name: 'State' }).fill(state)
    await form.getByRole('button', { name: 'Add state change' }).click()
    await expect(form.getByRole('textbox', { name: 'State' })).toHaveValue('')
  }

  /** On a timing diagram (J115): a duration constraint from one time to another, or a time constraint at one. */
  async addTimeConstraint(lifeline: string, from: number, to: number | undefined, text: string): Promise<void> {
    const form = this.page.getByRole('form', { name: 'Add constraint' })
    await form.getByRole('combobox', { name: 'Lifeline' }).selectOption({ label: lifeline })
    await form.getByRole('spinbutton', { name: 'From' }).fill(String(from))
    if (to !== undefined) await form.getByRole('spinbutton', { name: 'To' }).fill(String(to))
    await form.getByRole('textbox', { name: 'Constraint' }).fill(text)
    await form.getByRole('button', { name: 'Add constraint' }).click()
    await expect(form.getByRole('textbox', { name: 'Constraint' })).toHaveValue('')
  }

  /** On a timing diagram (J115): draw a lifeline as a "State line" or a "Value lifeline". */
  async setTimeline(lifeline: string, style: 'State line' | 'Value lifeline'): Promise<void> {
    await this.page.getByRole('combobox', { name: `Timeline of ${lifeline}` }).selectOption({ label: style })
  }

  /**
   * Wait until the server has every change of this browser: its outbox (lib/outbox.ts) is empty.
   * A reload does not need it: it sends again what was on its way, with what waited behind it,
   * and the server takes what it holds already and appends the rest without a word (J60). Wait
   * when a step needs the server to have it: another browser reads it, or a request is played.
   */
  async waitUntilSaved(): Promise<void> {
    await expect.poll(() => this.page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('drillgram.outbox.')))).toEqual([])
  }

  /** Fold the list beside a view of an interaction away, so that it leaves the canvas to the diagram (a tablet's screen). */
  async foldMessages(): Promise<void> {
    const toggle = this.page.getByRole('button', { name: 'Messages', exact: true })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  }

  /** Drag something that is no card with one finger, from its middle by so many pixels, in small steps. */
  async fingerDragBy(thing: Locator, by: Point): Promise<void> {
    const start = await centre(thing)
    const steps = 12
    const at = (step: number) => [{ x: start.x + (by.x * step) / steps, y: start.y + (by.y * step) / steps }]
    await this.touchGesture(Array.from({ length: steps + 1 }, (_, step) => at(step)), 20)
  }

  /** The messages of the open sequence diagram on the canvas, top to bottom (J107). */
  get interactionMessages(): Locator {
    return this.canvas.getByTestId('interaction-message')
  }

  /** The messages of the open sequence diagram in the list beside the canvas, in their order. */
  get messageList(): Locator {
    return this.page.getByRole('list', { name: 'Messages' }).getByRole('listitem')
  }

  /**
   * Add a message to the open sequence diagram, from lifeline to lifeline, of a kind ("Reply"); on a
   * timing diagram (J115) at a time.
   */
  async addMessage(from: string, to: string, kind: string, text: string, at?: number): Promise<void> {
    const form = this.page.getByRole('form', { name: 'Add message' })
    if (at !== undefined) await form.getByRole('spinbutton', { name: 'At' }).fill(String(at))
    await form.getByRole('combobox', { name: 'From' }).selectOption({ label: from })
    await form.getByRole('combobox', { name: 'To' }).selectOption({ label: to })
    await form.getByRole('combobox', { name: 'Kind' }).selectOption({ label: kind })
    await form.getByRole('textbox', { name: 'Message text' }).fill(text)
    await form.getByRole('button', { name: 'Add message' }).click()
    await expect(form.getByRole('textbox', { name: 'Message text' })).toHaveValue('')
  }

  /**
   * Add a combined fragment (`alt`, `loop`, …) around messages of the open sequence diagram: an
   * operand each, its guard and its messages as the list names them ("3. confirmed").
   */
  async addFragment(operator: string, operands: { guard?: string; messages: string[] }[]): Promise<void> {
    const form = this.page.getByRole('form', { name: 'Add fragment' })
    await form.getByRole('combobox', { name: 'Operator' }).selectOption(operator)
    for (const [i, operand] of operands.entries()) {
      if (i > 0) await form.getByRole('button', { name: 'Add operand' }).click()
      if (operand.guard !== undefined) await form.getByRole('textbox', { name: `Guard ${i + 1}` }).fill(operand.guard)
      const group = form.getByRole('group', { name: `Messages of operand ${i + 1}` })
      for (const message of operand.messages) await group.getByRole('checkbox', { name: message }).check()
    }
    await form.getByRole('button', { name: 'Add fragment' }).click()
  }

  /**
   * Add a `ref` fragment to the open sequence diagram that names another interaction (J116), picked
   * by the name of its sequence diagram: what it refers to is said in its name.
   */
  async addRefFragment(interaction: string): Promise<void> {
    const form = this.page.getByRole('form', { name: 'Add fragment' })
    await form.getByRole('combobox', { name: 'Operator' }).selectOption('ref')
    await form.getByRole('combobox', { name: 'Interaction' }).selectOption({ label: interaction })
    await expect(form.getByRole('textbox', { name: 'Refers to' })).toHaveValue(interaction)
    await form.getByRole('button', { name: 'Add fragment' }).click()
  }

  /** Drag a message of the open sequence diagram onto the row of another, by their texts. */
  async dragMessage(text: string, ontoText: string): Promise<void> {
    await this.takesHands()
    const from = await centre(this.messageLabelOf(this.interactionMessages.filter({ hasText: text })))
    const to = await centre(this.messageLabelOf(this.interactionMessages.filter({ hasText: ontoText })))
    await this.page.mouse.move(from.x, from.y)
    await this.page.mouse.down()
    await this.page.mouse.move(from.x, (from.y + to.y) / 2, { steps: 4 })
    await this.page.mouse.move(from.x, to.y + (to.y > from.y ? 4 : -4), { steps: 4 })
    await this.page.mouse.up()
  }

  /** Add a shape from a shape library to a free-form diagram. */
  /** In the open "Add shape", the tab of a library: from "More libraries" when it is not among the few shown. */
  async pickLibrary(library: string): Promise<void> {
    await expect(this.page.getByRole('tablist', { name: 'Shape libraries' })).toBeVisible()
    // By its exact name: "UML" is not "UML state" or "UML activity".
    const tab = this.page.getByRole('tab', { name: library, exact: true })
    if ((await tab.count()) === 0) await this.page.getByRole('button', { name: 'More libraries' }).click()
    await tab.click()
  }

  async addShape(library: string, shape: string, text: string): Promise<Locator> {
    await this.page.getByRole('button', { name: 'Add shape' }).click()
    await this.pickLibrary(library)
    await this.page.getByRole('button', { name: `Add ${shape}`, exact: true }).click()
    await this.page.getByRole('textbox', { name: 'Title' }).fill(text)
    await this.page.keyboard.press('Enter')
    return this.element(text)
  }

  async importMermaid(text: string): Promise<void> {
    await this.importDiagram('Mermaid', text)
  }

  /** Import XMI (J114), pasted into the import dialog: what was read and left out then stands in a dialog of its own, given back. */
  async importXmi(text: string): Promise<Locator> {
    await this.openImport('XMI')
    await this.page.keyboard.insertText(text)
    await this.page.getByRole('button', { name: 'Import diagram' }).click()
    const report = this.page.getByRole('dialog', { name: 'Imported from XMI' })
    await expect(report).toBeVisible()
    return report
  }

  /**
   * Import SysML v2 text (J141) as a `.sysml` file opened in the import dialog (File, Import,
   * SysML v2), and press "Import diagram". What comes of it is the caller's to expect: the boxes,
   * or an error card.
   */
  async importSysml(text: string, file = 'model.sysml'): Promise<void> {
    const field = await this.openImport('SysML v2')
    const dialog = this.page.getByRole('dialog', { name: 'Import SysML v2' })
    await dialog.getByLabel('Open files').setInputFiles({ name: file, mimeType: 'text/plain', buffer: Buffer.from(text) })
    await expect(field).not.toHaveValue('')
    await dialog.getByRole('button', { name: /^Import (diagram|model)$/ }).click()
  }

  /**
   * Choose a folder of SysML v2 files (J150) in the import dialog (File, Import, SysML v2, "Open a
   * folder"). Gives back the files the dialog says it will read, a list item each.
   */
  async chooseSysmlFolder(folder: string): Promise<Locator> {
    await this.openImport('SysML v2')
    const dialog = this.page.getByRole('dialog', { name: 'Import SysML v2' })
    await dialog.getByLabel('Open a folder').setInputFiles(folder)
    const files = dialog.getByRole('list', { name: 'SysML files' }).getByRole('listitem')
    await expect(files.first()).toBeVisible()
    return files
  }

  /** Import several SysML v2 files picked at once (J150), by their names, and press "Import diagram". */
  async importSysmlFiles(files: Record<string, string>): Promise<void> {
    await this.openImport('SysML v2')
    const dialog = this.page.getByRole('dialog', { name: 'Import SysML v2' })
    await dialog.getByLabel('Open files').setInputFiles(Object.entries(files).map(([name, text]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })))
    await expect(dialog.getByRole('list', { name: 'SysML files' }).getByRole('listitem')).toHaveCount(Object.keys(files).length)
    await this.importChosen()
  }

  /** Press "Import diagram" in the open import dialog, "Import model" where it reads a model (SysML v2, XMI). */
  async importChosen(): Promise<void> {
    await this.page.getByRole('dialog', { name: /^Import / }).getByRole('button', { name: /^Import (diagram|model)$/ }).click()
  }

  /**
   * The cursor is in this field of a dialog a menu opened, and stays there: the timers the
   * closing menu left have run (on the test's clock), and what the user types goes into it.
   */
  async expectCursorStaysIn(field: Locator): Promise<void> {
    await this.page.clock.runFor(100)
    await expect(field).toBeFocused()
  }

  /** Make a workspace in the workspace menu (J58), typing its title at once; it opens at once. */
  async newWorkspace(name: string): Promise<void> {
    await this.workspace.click()
    await this.page.getByRole('menuitem', { name: 'New workspace' }).click()
    const naming = this.page.getByRole('dialog', { name: 'New workspace' })
    await this.expectCursorStaysIn(naming.getByLabel('Name'))
    await this.page.keyboard.type(name)
    await naming.getByRole('button', { name: 'Create' }).click()
    await expect(this.workspace).toContainText(name)
  }

  /** Open another workspace from the workspace menu (J58). */
  async openWorkspace(name: string): Promise<void> {
    await this.workspace.click()
    await this.page.getByRole('menuitemradio', { name, exact: true }).click()
    await expect(this.workspace).toContainText(name)
  }

  /** The dialog that gathers a landscape from other workspaces (J99). */
  get gatherDialog(): Locator {
    return this.page.getByRole('dialog', { name: 'Import from other workspaces' })
  }

  /** Open the dialog that gathers a landscape (J99): "From other workspaces" in the Import menu, on the Overview. */
  async openGather(): Promise<void> {
    await this.fileMenu(['Import', 'From other workspaces'])
    await expect(this.gatherDialog).toBeVisible()
  }

  /** On the Overview, gather the people and software systems of other workspaces (J99). */
  async gatherFrom(names: string[]): Promise<void> {
    await this.openGather()
    for (const name of names) await this.gatherDialog.getByRole('checkbox', { name }).check()
    await this.gatherDialog.getByRole('button', { name: 'Gather', exact: true }).click()
    await expect(this.gatherDialog).toHaveCount(0)
  }

  /** The panel that says what differs between a Compose file and a box (J100). */
  drift(name: string): Locator {
    return this.page.getByRole('region', { name: `Compare with Docker Compose: ${name}`, exact: true })
  }

  /** On a box's card, compare its containers with a Compose file (J100). */
  async compareWithCompose(name: string, text: string): Promise<void> {
    await this.cardAction(name, 'Compare with Docker Compose')
    await this.drift(name).getByRole('textbox', { name: 'Docker Compose' }).fill(text)
    await this.drift(name).getByRole('button', { name: 'Compare', exact: true }).click()
  }

  /** Paste a diagram written as text into the import dialog and bring it onto the open diagram. */
  async importDiagram(format: 'Mermaid' | 'D2' | 'Docker Compose' | 'Excalidraw', text: string): Promise<void> {
    await this.openImport(format)
    await this.page.keyboard.insertText(text)
    await this.page.getByRole('button', { name: 'Import diagram' }).click()
    // A text or a drawing of another tool says what came and what was left out (J180, J185): closed
    // here, as a journey about something else reads it no further. The report opens as the import's
    // dialog closes; a Compose file, or SysML v2 pasted here (J141), says nothing in one.
    await expect(this.page.getByRole('dialog', { name: `Import ${format}` })).toHaveCount(0)
    if ((await this.page.getByRole('dialog', { name: /^Imported from / }).count()) > 0) await this.closeImportReport()
    await expect(this.page.getByRole('dialog')).toHaveCount(0)
  }

  /**
   * Close the report an import of a text or a drawing gives once it is in ("Imported from
   * Mermaid", J185), of the language it was read as when one is given. Gives back what it says.
   */
  async closeImportReport(from?: string, timeout?: number): Promise<string> {
    const report = this.page.getByRole('dialog', { name: from === undefined ? /^Imported from / : `Imported from ${from}` })
    await expect(report).toBeVisible(timeout === undefined ? {} : { timeout })
    const said = (await report.getByRole('paragraph').first().textContent()) ?? ''
    await report.getByRole('button', { name: 'Close' }).click()
    await expect(this.page.getByRole('dialog')).toHaveCount(0)
    return said
  }

  /**
   * Open the import dialog of a format from the menu "Import": the cursor is in its text area and
   * stays there, so what is pasted or typed at once goes in. Gives back the text area.
   */
  async openImport(format: 'Mermaid' | 'D2' | 'PlantUML' | 'Docker Compose' | 'XMI' | 'SysML v2' | 'Excalidraw' | 'draw.io'): Promise<Locator> {
    await this.fileMenu(['Import', format])
    const field = this.page.getByRole('dialog', { name: `Import ${format}` }).getByRole('textbox', { name: format, exact: true })
    await this.expectCursorStaysIn(field)
    return field
  }

  /**
   * Open "Miro" in the menu "Import" (J67): the cursor is in "Miro items" and stays there, so a
   * paste goes in at once. Gives back the dialog.
   */
  async openMiroImport(): Promise<Locator> {
    await this.fileMenu(['Import', 'Miro'])
    const dialog = this.page.getByRole('dialog', { name: 'Import from Miro' })
    await this.expectCursorStaysIn(dialog.getByRole('textbox', { name: 'Miro items' }))
    return dialog
  }

  /**
   * In the dialog "Import from Miro", read a whole board with an access token (J67): opened, the
   * part for it puts the cursor in "Board link"; the link and the token typed, the import is asked for.
   */
  async importMiroBoard(link: string, token: string): Promise<void> {
    const dialog = await this.openMiroImport()
    await dialog.getByText('Or read a whole board, with an access token').click()
    await this.expectCursorStaysIn(dialog.getByRole('textbox', { name: 'Board link' }))
    await this.page.keyboard.insertText(link)
    await dialog.getByLabel('Access token').fill(token)
    await dialog.getByRole('button', { name: 'Import from Miro' }).click()
  }

  async startDraft(name: string): Promise<void> {
    await this.page.getByRole('button', { name: 'New draft' }).click()
    await this.page.getByRole('textbox', { name: 'Draft name' }).fill(name)
    await this.page.keyboard.press('Enter')
  }

  async mergeDraft(name: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Drafts' }).click()
    await this.page.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: 'Merge' }).click()
  }

  async saveVersion(name: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Versions' }).click()
    await this.page.getByRole('button', { name: 'Create version' }).click()
    await this.page.getByRole('textbox', { name: 'Version name' }).fill(name)
    await this.page.keyboard.press('Enter')
  }

  async revertTo(version: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Versions' }).click()
    const item = this.page.getByRole('list', { name: 'Versions' }).getByRole('listitem')
    await item.filter({ hasText: version }).getByRole('button', { name: 'Revert' }).click()
  }

  // Comments (J17): pins on the canvas, each with its comments.

  /** "Comment" in the toolbar: pressed while a click on the canvas places a comment. */
  get commentButton(): Locator {
    return this.page.getByRole('toolbar', { name: 'Diagram tools' }).getByRole('button', { name: 'Comment', exact: true })
  }

  /** Press "Comment", then click where the comment goes: on a card (its middle) or a point of the screen. */
  async startComment(on: Locator | { x: number; y: number }): Promise<void> {
    await this.commentButton.click()
    if ('click' in on) await on.click()
    else await this.page.mouse.click(on.x, on.y)
  }

  /** Comment there; `name`: the one the app asks for the first time, without a server. */
  async comment(on: Locator | { x: number; y: number }, text: string, name?: string): Promise<void> {
    await this.startComment(on)
    if (name !== undefined) await this.commentThread.getByRole('textbox', { name: 'Your name' }).fill(name)
    await this.commentThread.getByRole('textbox', { name: 'Comment' }).fill(text)
    await this.commentThread.getByRole('button', { name: 'Post' }).click()
  }

  /** A comment that is open: a new one, or a pin that was pressed. */
  get commentThread(): Locator {
    return this.page.getByRole('dialog', { name: 'Comment' })
  }

  /** The comments of an open pin, the first one first. */
  get threadComments(): Locator {
    return this.commentThread.getByRole('article')
  }

  /** The pin of a comment on the canvas, by the text it begins with. */
  commentPin(text: string): Locator {
    return this.canvas.getByRole('button', { name: new RegExp(`^Comment by .+: ${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) })
  }

  /** Every pin of a comment on the canvas. */
  get commentPins(): Locator {
    return this.canvas.getByRole('button', { name: /^Comment by / })
  }

  /** Open a pin and reply in it. */
  async reply(to: string, text: string): Promise<void> {
    await this.commentPin(to).click()
    await this.commentThread.getByRole('textbox', { name: 'Reply' }).fill(text)
    await this.commentThread.getByRole('button', { name: 'Reply', exact: true }).click()
  }

  /** "Comments" in the top bar: the open and the resolved comments of the diagram. */
  async openComments(): Promise<void> {
    await this.page.getByRole('button', { name: 'Comments', exact: true }).click()
  }

  /** The open ("Open") or the resolved ("Resolved") comments of the diagram, in "Comments". */
  commentList(which: 'Open' | 'Resolved'): Locator {
    return this.page.getByRole('list', { name: `${which} comments` }).getByRole('listitem')
  }

  /** "Decisions" in "Model views" (J101): the architecture decisions of the workspace. */
  async openDecisions(): Promise<void> {
    await this.modelView('Decisions')
    await expect(this.decisionsPanel).toBeVisible()
  }

  /** The panel of the decisions (J101), top right. */
  get decisionsPanel(): Locator {
    return this.page.getByRole('complementary', { name: 'Decisions' })
  }

  /** The decisions the panel lists, one line each: "ADR-001 Use PostgreSQL Accepted". */
  get decisions(): Locator {
    return this.decisionsPanel.getByRole('list', { name: 'Decision records' }).getByRole('listitem')
  }

  /** The decision open in the panel, by the heading it shows: "ADR-001: Use PostgreSQL". */
  get decision(): Locator {
    return this.decisionsPanel.getByRole('article')
  }

  /** "New decision" in the panel, the form filled in and added: the new decision opens. */
  async newDecision(title: string, sections: { context?: string; decision?: string; consequences?: string } = {}): Promise<void> {
    await this.decisionsPanel.getByRole('button', { name: 'New decision' }).click()
    const form = this.decisionsPanel.getByRole('form', { name: 'Decision' })
    await form.getByRole('textbox', { name: 'Title' }).fill(title)
    if (sections.context) await form.getByRole('textbox', { name: 'Context' }).fill(sections.context)
    if (sections.decision) await form.getByRole('textbox', { name: 'Decision' }).fill(sections.decision)
    if (sections.consequences) await form.getByRole('textbox', { name: 'Consequences' }).fill(sections.consequences)
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(this.decision.getByRole('heading', { name: new RegExp(`^ADR-\\d{3}: ${title}$`) })).toBeVisible()
  }

  /** Open a decision of the panel's list by its number: "ADR-001". */
  async openDecision(number: string): Promise<void> {
    const back = this.decisionsPanel.getByRole('button', { name: 'All decisions' })
    if (await back.isVisible()) await back.click()
    await this.decisions.filter({ hasText: new RegExp(`^\s*${number}`) }).getByRole('button').first().click()
    await expect(this.decision.getByRole('heading', { name: new RegExp(`^${number}: `) })).toBeVisible()
  }

  /** The badge on a card whose box has decisions: "1 decision", "2 decisions" (J101). */
  decisionBadge(name: string): Locator {
    return this.element(name).getByRole('button', { name: /^\d+ decisions?$/ })
  }

  /** What "Share" in the top bar opens. */
  get shareDialog(): Locator {
    return this.page.getByRole('dialog', { name: 'Share' })
  }

  /** Share the open workspace under a name; gives the link that lets others in. */
  async share(name: string): Promise<string> {
    await this.fileMenu(['Share'])
    await this.shareDialog.getByRole('textbox', { name: 'Your name' }).fill(name)
    await this.shareDialog.getByRole('button', { name: 'Start sharing' }).click()
    const link = await this.shareLink()
    await this.page.keyboard.press('Escape')
    return link
  }

  /** The link that lets someone else open this workspace, from the open "Share". */
  async shareLink(): Promise<string> {
    const field = this.shareDialog.getByRole('textbox', { name: 'Share link' })
    await expect(field).toHaveValue(/\/s\//)
    return field.inputValue()
  }

  /** The toolbar at the foot of the canvas. */
  get toolbar(): Locator {
    return this.page.getByRole('toolbar', { name: 'Diagram tools' })
  }

  /**
   * With a server (J134): "Share" in the File menu is the workspace's members. Adds the user of
   * an e-mail address with a role, and leaves the dialog open.
   */
  async addMember(email: string, role: 'Owner' | 'Editor' | 'Viewer'): Promise<void> {
    if (!(await this.shareDialog.isVisible())) await this.fileMenu(['Share'])
    const form = this.shareDialog.getByRole('form', { name: 'Add a member' })
    await form.getByRole('combobox', { name: 'Name or e-mail address' }).fill(email)
    await form.getByRole('combobox', { name: 'Role' }).selectOption({ label: role })
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(this.shareDialog.getByRole('list', { name: 'Members' }).getByRole('listitem').filter({ hasText: email })).toBeVisible()
  }

  /**
   * With a server (J137): in "Share", turn the view link on or make an invite link that gives a
   * role. Gives the link, and leaves the dialog open.
   */
  async makeLink(kind: 'View' | 'Invite', role?: 'Editor' | 'Viewer'): Promise<string> {
    if (!(await this.shareDialog.isVisible())) await this.fileMenu(['Share'])
    const group = this.shareDialog.getByRole('group', { name: `${kind} link` })
    if (role) await group.getByRole('combobox', { name: 'Invite role' }).selectOption({ label: role })
    await group.getByRole('button', { name: `Create ${kind.toLowerCase()} link` }).click()
    const field = group.getByRole('textbox', { name: `${kind} link` })
    await expect(field).toHaveValue(/\/join\//)
    return field.inputValue()
  }

  /** On the page a share link leads to: say who you are and join. */
  async join(name: string): Promise<void> {
    await this.page.getByRole('form', { name: 'Join' }).getByRole('textbox', { name: 'Your name' }).fill(name)
    await this.pressJoin()
  }

  /**
   * Press "Join" and wait until the page says how it went: in the session, or why not. Two
   * browsers that find no direct way to each other take the way through the site after the
   * 3 seconds the app waits for one without a STUN server, as in the journeys (8 with one;
   * collab/peer.ts): WebKit in the check,
   * which has no network, never finds one.
   */
  async pressJoin(): Promise<void> {
    await this.page.getByRole('form', { name: 'Join' }).getByRole('button', { name: 'Join' }).click()
    // In the session, or a page that says why not.
    await expect(this.page.getByRole('heading', { name: 'Join a shared workspace' })).toHaveCount(0, { timeout: 15_000 })
  }

  /** Everybody in the shared session, as the top bar shows them: the one who shares first. */
  get people(): Locator {
    return this.page.getByRole('list', { name: 'People here' }).getByRole('listitem')
  }

  /** The mark of what somebody else in the session has selected, on the canvas (J134). */
  selectionOf(name: string): Locator {
    return this.canvas.getByRole('img', { name: new RegExp(`^Selected by ${name}:`) })
  }

  /** The pointer of somebody else in the session, on the canvas. */
  pointerOf(name: string): Locator {
    return this.canvas.getByRole('img', { name: `${name}'s pointer` })
  }

  // Touch gestures, for the tablet project.

  async tapToAdd(kind: ElementKind, name: string): Promise<Locator> {
    await this.pickShape(kind, 'tap')
    await this.page.getByRole('textbox', { name: 'Title' }).fill(name)
    await this.page.keyboard.press('Enter')
    return this.element(name)
  }

  /**
   * Two taps on a card's middle, or on some of its words, one soon after the other: a finger's
   * double-click. How soon is said here (`apart`, ms of the page's own clock, by which it counts), not
   * by how busy the machine is: the clock stands while the page answers a tap and is moved on
   * between the two. `busy`: for so long the page is busy with the first tap, as a slow tablet's is,
   * so that what it had put off for then runs that late; `apart` counts from there.
   */
  async doubleTap(name: string, { words, apart = 300, busy = 0 }: { words?: string; apart?: number; busy?: number } = {}): Promise<void> {
    const card = this.element(name)
    const at = await centre(words === undefined ? card : card.getByText(words, { exact: true }))
    const { clock, touchscreen } = this.page
    // Stopped a while from now: at a time that is still to come, however long the asking takes.
    await clock.pauseAt((await this.page.evaluate(() => Date.now())) + 5000)
    await touchscreen.tap(at.x, at.y)
    if (busy > 0) await clock.fastForward(busy)
    await clock.runFor(apart)
    await touchscreen.tap(at.x, at.y)
    await clock.resume()
  }

  async dragToConnect(from: string, to: string): Promise<void> {
    await this.takesHands()
    const handle = this.connectionHandle(from)
    const start = await centre(handle)
    const end = await centre(this.element(to))
    await touch(handle, 'touchstart', [start])
    await touch(handle, 'touchmove', [end])
    await touch(handle, 'touchend', [])
  }

  /** Pinch on the canvas; a scale above 1 zooms in, below 1 zooms out. */
  async pinch(scale: number): Promise<void> {
    // Over the empty canvas, the middle where it can: a pinch that starts on a card does not zoom.
    const box = (await this.canvas.boundingBox())!
    const spots = [0.5, 0.3, 0.7, 0.2, 0.8].map((at) => ({ x: box.x + box.width / 2, y: box.y + box.height * at }))
    const empty = await this.page.evaluate(
      ({ points, empty }) => points.findIndex((p) => [-50, 0, 50].every((dx) => document.elementFromPoint(p.x + dx, p.y)?.matches(empty) === true)),
      { points: spots, empty: this.parts.empty },
    )
    const mid = spots[Math.max(0, empty)]!
    const spread = (distance: number) => [
      { x: mid.x - distance, y: mid.y },
      { x: mid.x + distance, y: mid.y },
    ]
    await this.touchGesture([spread(50), spread(50 * ((1 + scale) / 2)), spread(50 * scale)])
  }

  /**
   * Drag a card with one finger, from its middle, in small steps. A phone sends touch events
   * only while a finger moves; the mouse events it makes of a tap never come.
   */
  async fingerDrag(name: string, by: Point): Promise<void> {
    await this.takesHands()
    const start = await centre(this.element(name))
    const steps = 12
    const at = (step: number) => [{ x: start.x + (by.x * step) / steps, y: start.y + (by.y * step) / steps }]
    // A frame between two moves, as a hand makes them: the page answers a move before the next.
    await this.touchGesture(Array.from({ length: steps + 1 }, (_, step) => at(step)), 20)
  }

  /** Drag the empty canvas with one finger, from the first place of it with no card or line on it from the top. */
  async fingerPan(by: Point): Promise<void> {
    const start = await this.canvas.evaluate((canvas, empty) => {
      const box = canvas.getBoundingClientRect()
      for (let y = box.top + 60; y < box.bottom; y += 10) {
        for (let x = box.left + 20; x < box.right; x += 20) {
          if (document.elementFromPoint(x, y)?.matches(empty)) return { x, y }
        }
      }
      throw new Error('No empty place on the canvas')
    }, this.parts.empty)
    const steps = 12
    const at = (step: number) => [{ x: start.x + (by.x * step) / steps, y: start.y + (by.y * step) / steps }]
    await this.touchGesture(Array.from({ length: steps + 1 }, (_, step) => at(step)), 20)
  }

  /** Drag something that is no card with one finger, from its middle to the middle of another, in small steps. */
  async fingerDragTo(thing: Locator, onto: Locator): Promise<void> {
    await this.takesHands()
    const start = await centre(thing)
    const end = await centre(onto)
    const steps = 12
    const at = (step: number) => [{ x: start.x + ((end.x - start.x) * step) / steps, y: start.y + ((end.y - start.y) * step) / steps + (step === steps ? 4 : 0) }]
    await this.touchGesture(Array.from({ length: steps + 1 }, (_, step) => at(step)), 20)
  }

  /** Whether all of it is on the screen. */
  async onScreen(thing: Locator): Promise<boolean> {
    const box = await thing.boundingBox()
    const screen = this.page.viewportSize()
    if (!box || !screen) return false
    return box.x >= 0 && box.y >= 0 && box.x + box.width <= screen.width && box.y + box.height <= screen.height
  }

  /**
   * The cards as the view shows them (#78): the smallest name among those on the canvas, in px of
   * the screen; the cards the canvas's edge cuts (partly on it, partly beyond); those wholly on it,
   * clear of the toolbar's band at its bottom; those on it at all.
   */
  /**
   * The cards as the canvas shows them: the smallest name in px of the screen, those the canvas's
   * edge cuts, those in view (clear of the toolbar) and those on the canvas. `strip`: the height of
   * the canvas's bottom whose cards are covered there rather than cut (a phone's toolbar and the
   * row over it, #82). `band`: from the title's bottom to the first card on the canvas; `below`:
   * the cards, across the canvas, that reach under the toolbar's top or beyond.
   */
  async cardsShown(strip = 0): Promise<{ smallestName: number; cut: string[]; inView: string[]; onCanvas: string[]; band: number; below: string[] }> {
    return this.canvas.evaluate((canvas, { strip, parts }) => {
      const surface = canvas.querySelector(parts.surface)!
      const room = surface.getBoundingClientRect()
      const zoom = new DOMMatrixReadOnly(surface.querySelector<HTMLElement>(parts.camera)!.style.transform).a
      const toolbar = canvas.ownerDocument.querySelector('[role="toolbar"][aria-label="Diagram tools"]')?.getBoundingClientRect()
      const bottom = toolbar && toolbar.height > 0 ? toolbar.top : room.bottom
      const cards = [...surface.querySelectorAll<HTMLElement>(parts.card)].map((card) => {
        const painted = parts.painting === undefined ? null : surface.querySelector<SVGGraphicsElement>(`${parts.painting} [data-piece="${CSS.escape(card.dataset.for!)}"] [data-part=title]`)
        const name = parts.painting === undefined ? card.querySelector(parts.cardName) : painted
        return { label: card.getAttribute('aria-label') ?? '', box: card.getBoundingClientRect(), font: name ? parseFloat(getComputedStyle(name).fontSize) * (painted ? painted.getScreenCTM()!.a : zoom) : Infinity }
      })
      const beyond = (box: DOMRect) => box.right <= room.left || box.left >= room.right || box.bottom <= room.top || box.top >= room.bottom
      const within = (box: DOMRect, under = room.bottom) => box.left >= room.left - 0.5 && box.right <= room.right + 0.5 && box.top >= room.top - 0.5 && box.bottom <= under + 0.5
      const shown = cards.filter((card) => !beyond(card.box))
      const title = surface.querySelector(parts.titleRow)?.getBoundingClientRect()
      return {
        // None has a name to measure: as small as can be, not "large enough".
        smallestName: shown.some((card) => card.font < Infinity) ? Math.min(...shown.map((card) => card.font)) : 0,
        cut: shown.length === 0 ? ['no card on the canvas'] : shown.filter((card) => !within(card.box) && card.box.top < room.bottom - strip).map((card) => card.label),
        inView: cards.filter((card) => within(card.box, bottom)).map((card) => card.label),
        onCanvas: shown.map((card) => card.label),
        band: Math.min(...shown.map((card) => card.box.top)) - (title ? title.bottom : room.top),
        below: cards.filter((card) => card.box.right > room.left && card.box.left < room.right && card.box.bottom > bottom).map((card) => card.label),
      }
    }, { strip, parts: this.parts })
  }

  /**
   * What is wrong with a view as a fit gives it (#78): a card on the canvas cut by the edge of the
   * screen or under one of `over`; cards beyond the canvas while nothing says the rest is a drag
   * away, or that saying while all are on it. A fit far out shows the part that reads where the
   * whole does not fit at a zoom whose names are 12 px: there no card is cut by the canvas's edge,
   * but one at the edge of the part may lie under what stands over the canvas, as in a view dragged
   * by hand. `frames` (groups): in sight too where all the cards are, else they may be cut.
   */
  async fitFaults(over: Record<string, Locator>, frames: Locator[] = [], strip = 0): Promise<string[]> {
    const canvas = (await this.canvas.boundingBox())!
    const [shown, beyond, covered]: Locator[][] = [[], [], []]
    for (const [at, box] of (await this.cardBoxes()).entries()) {
      const thing = this.cards.nth(at)
      // One that is not drawn is not beyond the canvas: `outOfSight` says that it is not there.
      const drawn = box.width > 0 && box.height > 0
      const out = drawn && (box.x + box.width <= canvas.x || box.y + box.height <= canvas.y || box.x >= canvas.x + canvas.width || box.y >= canvas.y + canvas.height)
      // On a phone a card wholly in the room of the toolbar and the row over it (`strip`) is covered there, not cut (#82).
      const under = drawn && !out && box.y >= canvas.y + canvas.height - strip
      ;(out ? beyond : under ? covered : shown).push(thing)
    }
    const faults = await this.outOfSight(beyond.length === 0 ? [...frames, ...shown, ...covered] : shown, beyond.length === 0 ? over : {})
    const says = (await this.page.getByRole('status').filter({ hasText: 'The whole diagram does not fit this screen: drag to see the rest.' }).count()) > 0
    if (beyond.length > 0 && !says) faults.push(`${beyond.length} beyond the canvas, and nothing says so`)
    if (beyond.length === 0 && says) faults.push('all on the canvas, yet it says the whole does not fit')
    return faults
  }

  /** Drags the empty canvas, with a finger on a touch screen, until the card is on it whole, as a user brings what a fit left out into sight (#78). */
  async dragIntoSight(name: string): Promise<void> {
    const touch = await this.page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    for (let drag = 0; drag < 6; drag++) {
      // The toolbar's place: on a phone the bar over a selected card takes it while the toolbar gives way (#83).
      const [canvas, card, tools] = [(await this.canvas.boundingBox())!, (await this.element(name).boundingBox())!, await this.toolbarPlace.boundingBox()]
      // Clear of the title above and the toolbar below; where a panel still lies over it, to the middle.
      const room = { left: canvas.x + 8, top: canvas.y + 64, right: canvas.x + canvas.width - 8, bottom: Math.min(canvas.y + canvas.height, tools?.y ?? Infinity) - 8 }
      const inRoom = card.x >= room.left && card.y >= room.top && card.x + card.width <= room.right && card.y + card.height <= room.bottom
      if (inRoom && (await this.reachable(this.element(name)))) return
      const into = (low: number, high: number, start: number, size: number) => (start < low ? low - start : start + size > high ? high - start - size : 0)
      const want = inRoom
        ? { x: canvas.x + canvas.width / 2 - (card.x + card.width / 2), y: canvas.y + canvas.height / 2 - (card.y + card.height / 2) }
        : { x: into(room.left, room.right, card.x, card.width), y: into(room.top, room.bottom, card.y, card.height) }
      // A drag of a few pixels is a tap to the canvas: at least 40 px, at most a third of it.
      const step = (move: number, size: number) => (move === 0 ? 0 : Math.sign(move) * Math.min(size / 3, Math.max(40, Math.abs(move))))
      const by = { x: step(want.x, canvas.width), y: step(want.y, canvas.height) }
      // From a point of the empty canvas where the whole drag stays on it.
      const points = [0.5, 0.3, 0.7, 0.15, 0.85].flatMap((v) => [0.5, 0.3, 0.7, 0.15, 0.85].map((u) => ({ x: canvas.x + canvas.width * u, y: canvas.y + canvas.height * v })))
      const fits = points.filter((p) => p.x + by.x > canvas.x + 8 && p.x + by.x < canvas.x + canvas.width - 8 && p.y + by.y > canvas.y + 8 && p.y + by.y < canvas.y + canvas.height - 8)
      const free = await this.page.evaluate(({ points, empty }) => points.findIndex((p) => document.elementFromPoint(p.x, p.y)?.matches(empty) === true), { points: fits, empty: this.parts.empty })
      if (free < 0) throw new Error(`No empty canvas to drag "${name}" into sight from`)
      const start = fits[free]!
      if (touch) {
        await this.touchGesture([0, 0.5, 1].map((part) => [{ x: start.x + by.x * part, y: start.y + by.y * part }]))
      } else {
        await this.page.mouse.move(start.x, start.y)
        await this.page.mouse.down()
        await this.page.mouse.move(start.x + by.x, start.y + by.y, { steps: 5 })
        await this.page.mouse.up()
      }
    }
    throw new Error(`"${name}" did not come into sight`)
  }

  /** A tap on the empty canvas, under the title and over the toolbar, where no card, line or panel is. */
  async tapEmptyCanvas(): Promise<void> {
    const canvas = (await this.canvas.boundingBox())!
    const points = [0.3, 0.2, 0.4, 0.5, 0.6].flatMap((v) => [0.5, 0.25, 0.75].map((u) => ({ x: canvas.x + canvas.width * u, y: canvas.y + canvas.height * v })))
    const free = await this.page.evaluate(({ points, empty }) => points.findIndex((p) => document.elementFromPoint(p.x, p.y)?.matches(empty) === true), { points, empty: this.parts.empty })
    if (free < 0) throw new Error('No empty canvas to tap')
    await this.page.touchscreen.tap(points[free]!.x, points[free]!.y)
  }

  /** Whether a press in its middle reaches it, and not something drawn over it. */
  async reachable(thing: Locator): Promise<boolean> {
    return thing.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return hit !== null && (element === hit || element.contains(hit))
    })
  }

  /** Drag the empty canvas with one finger, or several in exactly one point, starting at the middle of its right edge. */
  async touchPan(by: Point, fingers = 1): Promise<void> {
    const box = await this.canvas.boundingBox()
    if (!box) throw new Error('Canvas is not visible')
    const start = { x: box.x + box.width - 20, y: box.y + box.height / 2 }
    const at = (part: number) => Array.from({ length: fingers }, () => ({ x: start.x + by.x * part, y: start.y + by.y * part }))
    await this.touchGesture([at(0), at(0.5), at(1)])
  }

  /**
   * A touch gesture: each step holds the position of every finger. Playwright has no multi-touch
   * API, and not every engine can construct a `Touch`. The canvas reads `touches` and
   * `changedTouches` only, so plain events carry them.
   */
  private async touchGesture(steps: Point[][], pause = 0): Promise<void> {
    await this.page.evaluate(async ([steps, pause]) => {
      const first = steps[0]![0]!
      const target = document.elementFromPoint(first.x, first.y)
      if (!target) throw new Error('Nothing to touch at this point')
      const send = (type: string, points: { x: number; y: number }[], changed = points) => {
        const list = (ps: typeof points) =>
          ps.map((p, identifier) => ({
            identifier,
            target,
            clientX: p.x,
            clientY: p.y,
            pageX: p.x,
            pageY: p.y,
          }))
        const event = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperties(event, {
          touches: { value: list(points) },
          targetTouches: { value: list(points) },
          changedTouches: { value: list(changed) },
        })
        target.dispatchEvent(event)
      }
      const wait = () => (pause > 0 ? new Promise((done) => setTimeout(done, pause)) : undefined)
      send('touchstart', steps[0]!)
      for (const step of steps.slice(1)) {
        await wait()
        send('touchmove', step)
      }
      await wait()
      send('touchend', [], steps.at(-1)!)
    }, [steps, pause] as const)
  }

  /** The lesson of a tutorial (J118): a column beside the canvas, or a sheet under it on a phone. */
  get lesson(): Locator {
    return this.page.getByRole('complementary', { name: 'Lesson' })
  }

  /** On a phone, the handle that pulls the lesson's sheet up: "Show the whole step", pulled up "Show less" (J167). */
  get lessonHandle(): Locator {
    return this.lesson.getByRole('button', { name: /^(Show the whole step|Show less)$/ })
  }

  /** The title of the lesson's step that is shown. */
  get lessonStep(): Locator {
    return this.lesson.getByRole('heading', { level: 2 })
  }

  /** The button at the top of the lesson that says where it is ("Module 1 of 3 · A first box · Step 1 of 2") and opens the outline. */
  get lessonWhere(): Locator {
    return this.lesson.getByRole('button', { name: /^Module \d+ of \d+ · / })
  }

  /** The checks of the lesson's step, one line each. */
  get lessonChecks(): Locator {
    return this.lesson.getByRole('list', { name: 'Checks' }).getByRole('listitem')
  }

  /** The check of the step that asks for this, by its words. */
  lessonCheck(says: string): Locator {
    return this.lessonChecks.filter({ hasText: says })
  }

  /**
   * "Next", and on past a step not done: a quiz not answered right asks first, as a step with
   * checks open does (J166), and is answered "Continue anyway".
   */
  async lessonNext(): Promise<void> {
    const before = await this.lessonStep.textContent()
    await this.lessonPress('Next')
    const gate = this.lesson.getByRole('group', { name: 'Continue anyway?' })
    await expect(gate.or(this.lessonStep.filter({ hasNotText: before ?? '' }))).toBeVisible()
    if (await gate.isVisible()) await gate.getByRole('button', { name: 'Continue anyway' }).click()
  }

  /** Press a button of the lesson: "Next", "Back", "Do it for me", "Show me". */
  async lessonPress(name: string): Promise<void> {
    await this.lesson.getByRole('button', { name, exact: true }).click()
  }

  /** The catalogue of courses. */
  get tutorials(): Locator {
    return this.page.getByRole('dialog', { name: 'Courses' })
  }

  /** "Courses" in More, beside the tour (J168): the catalogue of courses opens. */
  async learn(): Promise<void> {
    await this.page.getByRole('button', { name: 'More', exact: true }).click()
    await this.page.getByRole('menuitem', { name: 'Courses' }).click()
    await expect(this.tutorials).toBeVisible()
  }

  /** Start a tutorial from the catalogue: it opens in a new workspace named after it. */
  async startTutorial(name: string): Promise<void> {
    await this.learn()
    await this.tutorials.getByRole('button', { name: `Start ${name}` }).click()
    await expect(this.workspace).toContainText(name)
    await expect(this.lesson).toBeVisible()
  }

  /**
   * Whether "Show me" lights what it names: a frame close around it, all of it on the screen.
   */
  async expectShownMe(target: Locator): Promise<void> {
    const light = this.page.getByTestId('lesson-spotlight')
    await expect(async () => {
      const [frame, box] = [await light.boundingBox(), await target.boundingBox()]
      if (!frame || !box) throw new Error('The light or what it should be on is not there')
      const AIR = 12
      for (const [edge, of] of [[box.x - frame.x, 'left'], [box.y - frame.y, 'top'], [frame.x + frame.width - (box.x + box.width), 'right'], [frame.y + frame.height - (box.y + box.height), 'bottom']] as const) {
        expect(edge, `the ${of} edge`).toBeGreaterThanOrEqual(0)
        expect(edge, `the ${of} edge`).toBeLessThanOrEqual(AIR)
      }
    }).toPass()
  }

  /**
   * Where the toolbar ("Diagram tools") stands, shown or not: on a phone it gives way to the bar
   * over a selected card, which takes its place (#83).
   */
  get toolbarPlace(): Locator {
    return this.page.locator('[role="toolbar"][aria-label="Diagram tools"]')
  }

  /** Whether two things stand side by side, neither over the other. */
  async apart(a: Locator, b: Locator): Promise<boolean> {
    const [one, two] = [await a.boundingBox(), await b.boundingBox()]
    if (!one || !two) throw new Error('One of the two is not there')
    return one.x + one.width <= two.x || two.x + two.width <= one.x || one.y + one.height <= two.y || two.y + two.height <= one.y
  }

  /**
   * Where the line labels on the screen lie wrong, in words; empty when all is well (#69), those
   * of the lines to the opened box's frame too (#72). A label shown lies on no other label shown and on no letter of a card's name (its text, a
   * Range over each name, line by line), by more than 4 px², and is not cut by the canvas's edge.
   */
  async lineLabelClashes(): Promise<string[]> {
    return this.canvas.evaluate((canvas, parts) => {
      type Rect = { left: number; top: number; right: number; bottom: number }
      const area = (a: Rect, b: Rect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
      // Those of the lines to the opened box's frame too (#72).
      const all = [...canvas.querySelectorAll<Element>(`${parts.drawnLine} ${parts.drawnLabel}, ${parts.drawnFrameLabel}`)]
      const labels = all
        .map((text) => ({ text: text.textContent?.trim() ?? '', box: text.getBoundingClientRect() }))
        .filter((label) => label.box.width > 0 && label.box.height > 0)
      const names = [...canvas.querySelectorAll(parts.drawnName)].flatMap((name) => {
        const range = document.createRange()
        range.selectNodeContents(name)
        return [...range.getClientRects()].filter((rect) => rect.width > 0).map((box) => ({ text: name.textContent?.trim() ?? '', box }))
      })
      if (all.length === 0 || names.length === 0) return [`nothing to look at: ${all.length} labels, ${names.length} lines of names`]
      const edge = canvas.querySelector(parts.surface)!.getBoundingClientRect()
      const found: string[] = []
      for (const [i, label] of labels.entries()) {
        for (const other of labels.slice(i + 1)) if (area(label.box, other.box) > 4) found.push(`"${label.text}" lies on the label "${other.text}"`)
        for (const name of names) if (area(label.box, name.box) > 4) found.push(`"${label.text}" lies on the name "${name.text}"`)
        const inside = area(label.box, edge)
        if (inside > 0 && inside < label.box.width * label.box.height - 4) found.push(`"${label.text}" runs off the canvas`)
      }
      return [...new Set(found)]
    }, this.parts)
  }

  /**
   * The labels of a card's lines that are neither on the screen (whole, or their words without
   * the technology) nor said in the bar over the selected card, its folded line labels opened (#69).
   */
  async linesUnsaid(card: string): Promise<string[]> {
    const toolbar = this.page.getByRole('toolbar', { name: 'Selected card' })
    const folded = toolbar.getByRole('button', { name: /line labels?$/, expanded: false })
    if (await folded.isVisible()) await folded.click()
    const bar = await toolbar.innerText()
    return this.canvas.evaluate((canvas, { card, bar, parts }) => {
      const lines = [...canvas.querySelectorAll<SVGElement>('[data-testid="relationship"]')].flatMap((line) => {
        const name = line.getAttribute('aria-label') ?? ''
        const said = /^([^:]*?) to ([^:]*): (.*)$/.exec(name)
        return said && (said[1] === card || said[2] === card) ? [{ line, label: said[3]! }] : []
      })
      if (lines.length === 0) return [`no line of "${card}" to look at`]
      return lines
        .filter(({ line, label }) => {
          const text = parts.painting === undefined ? line.querySelector(parts.label) : canvas.querySelector(`${parts.painting} [data-piece="${CSS.escape(line.dataset.for!)}"] ${parts.drawnLabel}`)
          const box = text?.getBoundingClientRect()
          const shown = box && box.width > 0 && box.height > 0 ? (text!.textContent ?? '').trim() : undefined
          const short = label.replace(/\s*\[[^\]]*\]$/, '').trim()
          return !(shown === label || shown === short || bar.includes(label))
        })
        .map(({ label }) => label)
    }, { card, bar, parts: this.parts })
  }

  /**
   * The labels shown on the lines between cards (#77, #79): the line's whole label, what the label
   * says on the screen, its size there in px, and how far its box (its ground) lies from its line,
   * in px of the screen. A label that waits is not shown and not listed.
   */
  async shownLineLabels(): Promise<{ line: string; says: string; px: number; off: number }[]> {
    return this.canvas.evaluate((canvas, parts) => {
      return [...canvas.querySelectorAll<SVGGraphicsElement>(parts.drawnLine)].flatMap((line) => {
        const text = line.querySelector<SVGGraphicsElement>(parts.drawnLabel)
        const ground = line.querySelector(parts.drawnGround)?.getBoundingClientRect()
        const path = line.querySelector<SVGPathElement>(parts.drawnPath)
        if (!text || !ground || !path || ground.width === 0 || ground.height === 0) return []
        const toScreen = path.getScreenCTM()!
        let off = Infinity
        for (let at = 0; at <= path.getTotalLength(); at += 1) {
          const p = path.getPointAtLength(at).matrixTransform(toScreen)
          off = Math.min(off, Math.hypot(Math.max(0, ground.left - p.x, p.x - ground.right), Math.max(0, ground.top - p.y, p.y - ground.bottom)))
        }
        const scale = text.getScreenCTM()!
        const px = parseFloat(getComputedStyle(text).fontSize) * Math.hypot(scale.a, scale.b)
        const said = line.getAttribute('aria-label') ?? canvas.querySelector(`${parts.line}[data-id="${CSS.escape(line.getAttribute('data-piece')!.slice('line:'.length))}"]`)?.getAttribute('aria-label')
        const whole = /^.*? to .*?: (.*)$/.exec(said ?? '')?.[1] ?? ''
        return [{ line: whole, says: text.textContent?.trim() ?? '', px: Math.round(px * 10) / 10, off: Math.round(off * 10) / 10 }]
      })
    }, this.parts)
  }

  /**
   * The line labels shown on the canvas, with their size on the screen in px (their font's size
   * times the zoom and any growing): those of the lines between cards and those of the lines to
   * the opened box's frame (#72). A label that waits is not shown and not listed.
   */
  async lineLabelSizes(): Promise<{ text: string; px: number }[]> {
    return this.canvas.evaluate((canvas, parts) => {
      const shown = (el: Element) => {
        const box = el.getBoundingClientRect()
        return box.width > 0 && box.height > 0
      }
      // Painted, those to the frame are texts as the others are.
      const painted = parts.painting === undefined ? '' : `, ${parts.drawnFrameLabel}`
      const lines = [...canvas.querySelectorAll<SVGGraphicsElement>(`${parts.drawnLine} ${parts.drawnLabel}${painted}`)].filter(shown).map((text) => {
        const scale = text.getScreenCTM()!
        return { text: text.textContent?.trim() ?? '', px: parseFloat(getComputedStyle(text).fontSize) * Math.hypot(scale.a, scale.b) }
      })
      // An element of the page: its height on the screen over its own, the scale it is drawn at.
      const frame = (painted ? [] : [...canvas.querySelectorAll<HTMLElement>('[data-testid="boundary-relationship"]')]).filter(shown).map((label) => ({
        text: label.textContent?.trim() ?? '',
        px: (label.getBoundingClientRect().height / label.offsetHeight) * parseFloat(getComputedStyle(label).fontSize),
      }))
      return [...lines, ...frame].map((label) => ({ ...label, px: Math.round(label.px * 10) / 10 }))
    }, this.parts)
  }

  /** The labels of the lines between cards and how large their letters are on the screen, px: 0 of one that waits. */
  async labelsAndTheirSizes(): Promise<{ text: string; size: number }[]> {
    const labels = this.labelOf(this.relationships)
    if (this.paints) {
      const [all, shown] = [await labels.allTextContents(), await this.lineLabelSizes()]
      return [...shown.map(({ text, px }) => ({ text, size: px })), ...all.slice(shown.length).map(() => ({ text: 'one that waits', size: 0 }))]
    }
    return labels.evaluateAll((all) =>
      all.map((text) => {
        const box = text.getBoundingClientRect()
        const size = parseFloat(getComputedStyle(text).fontSize) * ((text as SVGGraphicsElement).getScreenCTM()?.a ?? 0)
        return { text: text.textContent, size: box.width > 0 ? Math.round(size * 10) / 10 : 0 }
      }),
    )
  }

  /**
   * The cards on the screen whose "Has parts" badge lies on letters of their name, in words
   * ("Order Management": 3 of 15 letters), and far out those whose badge is smaller than 24 px of
   * the screen (80 px of the diagram below zoom 0.3); empty when all is well (#74). A letter is a
   * Range over it, its rects as the browser draws it.
   */
  async badgesOnNames(): Promise<string[]> {
    return this.canvas.evaluate((canvas, parts) => {
      type Rect = { left: number; top: number; right: number; bottom: number }
      const meet = (a: Rect, b: Rect) => Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)
      const found: string[] = []
      let looked = 0
      const surface = canvas.querySelector<HTMLElement>(parts.surface)
      const far = surface?.matches(parts.far) ?? false
      const least = Math.min(24, 80 * (surface ? new DOMMatrixReadOnly(surface.querySelector<HTMLElement>(parts.camera)!.style.transform).a : 1))
      for (const button of canvas.querySelectorAll(parts.badge)) {
        const badge = button.getBoundingClientRect()
        const card = button.closest<HTMLElement>(parts.card)!
        const name = card.querySelector(parts.cardName)
        if (!name || badge.width === 0) continue
        // Its letters: of its element, or of what is painted for it.
        const drawn = parts.painting === undefined ? [name] : [...canvas.querySelectorAll(`${parts.painting} [data-piece="${CSS.escape(card.dataset.for!)}"] [data-part=title]`)]
        if (drawn.length === 0) continue
        looked++
        const said = name.textContent?.trim() ?? ''
        // A hair less for rounding at a fractional zoom.
        if (far && Math.min(badge.width, badge.height) < least - 0.1) found.push(`"${said}": its badge is ${Math.round(Math.min(badge.width, badge.height))} px`)
        let letters = 0
        let covered = 0
        const walks = drawn.map((one) => document.createTreeWalker(one, NodeFilter.SHOW_TEXT))
        for (const walk of walks) for (let text = walk.nextNode(); text; text = walk.nextNode()) {
          for (let at = 0; at < (text.textContent ?? '').length; at++) {
            if (/\s/.test(text.textContent![at]!)) continue
            const range = document.createRange()
            range.setStart(text, at)
            range.setEnd(text, at + 1)
            const rects = [...range.getClientRects()].filter((rect) => rect.width > 0)
            if (rects.length === 0) continue
            letters++
            if (rects.some((rect) => meet(rect, badge))) covered++
          }
        }
        if (covered > 0) found.push(`"${said}": ${covered} of ${letters} letters`)
      }
      return looked === 0 ? ['no badge beside a name to look at'] : found
    }, this.parts)
  }

  /**
   * How the bar over the selected card stands to it (#73): the gap between the two in px of the
   * screen, the bar's first line, and the names of other cards it lies on (each letter of a name,
   * line by line, by more than 4 px²). Undefined while the bar is not placed.
   */
  async selectedCardBar(card: string): Promise<{ gap: number; first: string; onNames: string[] } | undefined> {
    const toolbar = this.page.getByRole('toolbar', { name: 'Selected card' })
    if (!(await toolbar.isVisible())) return undefined
    const first = (await toolbar.innerText()).split('\n')[0]!.trim()
    const own = await this.element(card).elementHandle()
    return toolbar.evaluate((bar, { own, first, parts }) => {
      if (getComputedStyle(bar).visibility !== 'visible' || !own) return undefined
      const [a, b] = [bar.getBoundingClientRect(), own.getBoundingClientRect()]
      const dx = Math.max(0, a.left - b.right, b.left - a.right)
      const dy = Math.max(0, a.top - b.bottom, b.top - a.bottom)
      const area = (r: DOMRect) => Math.max(0, Math.min(a.right, r.right) - Math.max(a.left, r.left)) * Math.max(0, Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top))
      const others = [...document.querySelectorAll(parts.drawnName)].filter((name) => !own.contains(name) && (own.getAttribute('data-for') === null || name.closest('[data-piece]')?.getAttribute('data-piece') !== own.getAttribute('data-for')))
      const onNames = others
        .filter((name) => {
          const range = document.createRange()
          range.selectNodeContents(name)
          return [...range.getClientRects()].some((rect) => area(rect) > 4)
        })
        .map((name) => name.textContent?.trim() ?? '')
      return { gap: Math.round(Math.hypot(dx, dy)), first, onNames: others.length === 0 ? ['no other name to look at'] : onNames }
    }, { own, first, parts: this.parts })
  }

  /**
   * Where the bar over a selected card lies wrong on a phone, where it takes the toolbar's row
   * (#83), in words; empty when all is well. `row`: the box of the toolbar ("Diagram tools") as it
   * stood before the card was selected. The bar lies in the bottom `height` px of the canvas, on no
   * control outside the diagram that shows (the key, the zoom, the status, the views), and on no
   * card's name but where the toolbar covered it.
   */
  async selectedCardBarInRow(row: { x: number; y: number; width: number; height: number }, height: number): Promise<string[]> {
    const toolbar = this.page.getByRole('toolbar', { name: 'Selected card' })
    if (!(await toolbar.isVisible())) return ['no bar']
    return toolbar.evaluate((bar, { row, height, parts }) => {
      if (getComputedStyle(bar).visibility !== 'visible') return ['not placed']
      const canvas = document.querySelector(parts.surface)!.getBoundingClientRect()
      const at = bar.getBoundingClientRect()
      const faults: string[] = []
      const off = 0.5
      if (at.top < canvas.bottom - height - off || at.bottom > canvas.bottom + off || at.left < canvas.left - off || at.right > canvas.right + off) {
        faults.push(`out of the row: ${Math.round(at.left)},${Math.round(at.top)} to ${Math.round(at.right)},${Math.round(at.bottom)}`)
      }
      const area = (a: { left: number; top: number; right: number; bottom: number }, b: { left: number; top: number; right: number; bottom: number }) =>
        Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
      const under = { left: row.x, top: row.y, right: row.x + row.width, bottom: row.y + row.height }
      const controls = [...document.querySelectorAll('button, a[href], [role="status"], [role="switch"], input, select')]
        .filter((control) => !bar.contains(control) && !control.closest(parts.camera) && control.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
        .filter((control) => area(at, control.getBoundingClientRect()) > 1)
      faults.push(...controls.map((control) => `on "${control.getAttribute('aria-label') ?? control.textContent?.trim()}"`))
      const all = [...document.querySelectorAll(parts.drawnName)]
      if (all.length === 0) faults.push('no name to look at')
      const names = all.filter((name) => {
        const range = document.createRange()
        range.selectNodeContents(name)
        // What of a line of its words the bar covers and the toolbar did not.
        return [...range.getClientRects()].some((line) => {
          const both = { left: Math.max(line.left, at.left), top: Math.max(line.top, at.top), right: Math.min(line.right, at.right), bottom: Math.min(line.bottom, at.bottom) }
          return area(line, at) - area(both, under) > 4
        })
      })
      faults.push(...names.map((name) => `on the name "${name.textContent?.trim()}"`))
      return faults
    }, { row, height, parts: this.parts })
  }
}

type Point = { x: number; y: number }

async function centre(locator: Locator): Promise<Point> {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Element is not visible')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function touch(target: Locator, type: string, points: Point[]): Promise<void> {
  const touches = points.map((point, id) => ({ identifier: id, clientX: point.x, clientY: point.y }))
  await target.dispatchEvent(type, { touches, changedTouches: touches, targetTouches: touches })
}
