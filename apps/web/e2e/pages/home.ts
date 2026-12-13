import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// Page object for Home (J132): the app's own address, with a sidebar of its sections and the
// workspaces one may open. Selectors by role and name, as in editor.ts.

export type Section = 'Home' | 'Favourites' | 'Browse' | 'Search'

/** A role in a workspace or a space, as its menu says it. */
export type Role = 'Owner' | 'Editor' | 'Viewer'

export class Home {
  /** The heading of the section that is open: "Home", "Favourites", "Browse", "Search". */
  readonly heading: Locator
  /** The sections, "New workspace" and the account: beside the page, or behind "Menu" on a phone. */
  readonly sidebar: Locator
  /** The button that unfolds the sidebar on a phone. */
  readonly menu: Locator
  /** "Recent" on Home: one row a workspace, the one opened last first. */
  readonly recent: Locator
  /** "Start something new" on Home: a blank workspace, the examples, the courses. */
  readonly start: Locator
  /** The field that finds workspaces by their name, on Home and on Search. */
  readonly search: Locator
  /** What a search found. */
  readonly results: Locator
  /** "Your spaces" in the sidebar, with a server (J133): a link each. */
  readonly spaces: Locator
  /** The members of the space whose page is open (J133). */
  readonly members: Locator
  /** Browse's filter by space (J133): its name is its label and the space chosen. */
  readonly spaceFilter: Locator

  constructor(readonly page: Page) {
    this.heading = page.getByRole('heading', { level: 2 }).first()
    this.sidebar = page.getByRole('navigation', { name: 'Sections' })
    this.menu = page.getByRole('button', { name: 'Menu', exact: true })
    this.recent = page.getByRole('list', { name: 'Recent', exact: true })
    this.start = page.getByRole('region', { name: 'Start something new' })
    this.search = page.getByRole('searchbox', { name: 'Search workspaces' })
    this.results = page.getByRole('list', { name: 'Results' })
    this.spaces = page.getByRole('list', { name: 'Your spaces' })
    this.members = page.getByRole('list', { name: 'Members' })
    this.spaceFilter = page.getByRole('combobox', { name: /^Space\b/ })
  }

  async open(): Promise<void> {
    await this.page.goto('/')
    await expect(this.heading).toHaveText('Home')
  }

  /** A list of workspaces by its name: "Recent", "Favourites", "All workspaces", "Results". */
  list(name: string): Locator {
    return this.page.getByRole('list', { name, exact: true })
  }

  /** The names of the workspaces of a list, in its order. */
  async names(list: Locator): Promise<string[]> {
    return list.getByRole('listitem').getByRole('link').allInnerTexts()
  }

  /** The row of a workspace in a list. */
  row(list: Locator, name: string): Locator {
    return list.getByRole('listitem').filter({ has: this.page.getByRole('link', { name, exact: true }) })
  }

  /** The star of a workspace in a list: pressed while it is a favourite. */
  star(list: Locator, name: string): Locator {
    return this.row(list, name).getByRole('button', { name: `Star ${name}`, exact: true })
  }

  /** "Courses" on Home (J159): a card each, with how long it takes and how far the learner is. */
  get courses(): Locator {
    return this.page.getByRole('region', { name: 'Courses', exact: true })
  }

  /** The card of a course on Home, by its name. */
  course(name: string): Locator {
    return this.courses.getByRole('article', { name, exact: true })
  }

  /** The menu of a workspace's row (J161): Rename, Duplicate, Delete. */
  async rowMenu(list: Locator, name: string): Promise<Locator> {
    await this.row(list, name).getByRole('button', { name: `More for ${name}`, exact: true }).click()
    const menu = this.page.getByRole('menu')
    await expect(menu).toBeVisible()
    return menu
  }

  /** The sidebar, unfolded on a phone, where it is behind "Menu". */
  async sidebarShown(): Promise<Locator> {
    if (!(await this.sidebar.isVisible()) && (await this.menu.isVisible())) await this.menu.click()
    await expect(this.sidebar).toBeVisible()
    return this.sidebar
  }

  /** Opens a section from the sidebar. */
  async go(section: Section): Promise<void> {
    await (await this.sidebarShown()).getByRole('link', { name: section, exact: true }).click()
    await expect(this.heading).toHaveText(section)
  }

  /**
   * "New workspace" in the sidebar: an "Untitled" workspace is made and open in the editor at once
   * (J165), then named in the workspace menu.
   */
  async newWorkspace(name: string): Promise<void> {
    await this.sidebarShown()
    await this.page.getByRole('button', { name: 'New workspace', exact: true }).click()
    const workspace = this.page.getByRole('button', { name: /^Workspace: / })
    await expect(workspace).toContainText('Untitled')
    await workspace.click()
    await this.page.getByRole('menuitem', { name: 'Rename' }).click()
    const naming = this.page.getByRole('dialog', { name: 'Rename the workspace' })
    await naming.getByLabel('Name').fill(name)
    await naming.getByRole('button', { name: 'Rename' }).click()
    await expect(naming).toHaveCount(0)
    await expect(workspace).toContainText(name)
  }

  /** "New space" in the sidebar (J133): the space is made and its page open. */
  async newSpace(name: string): Promise<void> {
    await this.sidebarShown()
    await this.page.getByRole('button', { name: 'New space', exact: true }).click()
    const naming = this.page.getByRole('dialog', { name: 'New space' })
    await naming.getByLabel('Name').fill(name)
    await naming.getByRole('button', { name: 'Create' }).click()
    await expect(naming).toHaveCount(0)
    await expect(this.heading).toHaveText(name)
  }

  /** Opens a space's page from "Your spaces" in the sidebar. */
  async openSpace(name: string): Promise<void> {
    await this.sidebarShown()
    await this.spaces.getByRole('link', { name, exact: true }).click()
    await expect(this.heading).toHaveText(name)
  }

  /** On a space's page, its owner adds the user of an e-mail address with a role. */
  async addMember(email: string, role: Role): Promise<void> {
    const form = this.page.getByRole('form', { name: 'Add a member' })
    await form.getByRole('combobox', { name: 'Name or e-mail address' }).fill(email)
    await form.getByRole('combobox', { name: 'Role' }).selectOption({ label: role })
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(this.members.getByRole('listitem').filter({ hasText: email })).toBeVisible()
  }

  /** "Move to space…" on a row of Browse: into the space of that name, or "No space". */
  async moveToSpace(list: Locator, workspace: string, space: string): Promise<void> {
    await this.row(list, workspace).getByRole('button', { name: `Move ${workspace} to a space`, exact: true }).click()
    const moving = this.page.getByRole('dialog', { name: 'Move to space' })
    await moving.getByLabel('Space').selectOption({ label: space })
    await moving.getByRole('button', { name: 'Move' }).click()
    await expect(moving).toHaveCount(0)
  }
}
