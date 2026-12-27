import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import type { Mock } from 'vitest'
import { nextTick } from 'vue'
import ImportMenu from '../ImportMenu.vue'
import type { MenuEntry } from '../../lib/menuEntry'
import { madeUpDrawioPng, madeUpPng } from '../../../e2e/support/madeUpDrawioPng'

// The draw.io import (J182) takes a .drawio.png: its file is read as bytes, the diagram it carries
// goes into the field and to the draw.io import, off the main thread as a .drawio file's.

const XML = '<mxfile host="app.diagrams.net"><diagram id="p" name="Page-1"><mxGraphModel><root><mxCell id="0"/></root></mxGraphModel></diagram></mxfile>'

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

async function openDrawio(bringDrawio = vi.fn(async () => 'Came in.')) {
  wrapper = mount(ImportMenu, { props: { bring: async () => {}, bringDrawio }, attachTo: document.body })
  const entries = (wrapper.vm as unknown as { entries: MenuEntry[] }).entries
  entries.find((entry) => entry.key === 'drawio')!.select!()
  await nextTick()
  await flushPromises()
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
  return { input, bringDrawio }
}

async function choose(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change'))
  // What reads the formats comes first (J195): the field to open a file waits for it.
  await flushPromises()
  await vi.waitFor(() => expect(input.disabled).toBe(false), 20_000)
}

describe('the import of draw.io', () => {
  it('offers a .png to open', async () => {
    const { input } = await openDrawio()
    expect(input.accept.split(',')).toContain('.png')
  })

  it('reads a .drawio.png as bytes and imports the diagram it carries', async () => {
    const { input, bringDrawio } = await openDrawio()
    await choose(input, new File([madeUpDrawioPng(XML)], 'shop.drawio.png', { type: 'image/png' }))
    const field = document.querySelector<HTMLTextAreaElement>('textarea')!
    expect(field.value).toBe(XML)
    document.querySelector<HTMLFormElement>('form')!.requestSubmit()
    await vi.waitFor(() => expect(bringDrawio).toHaveBeenCalled())
    expect(bringDrawio).toHaveBeenCalledWith(XML)
  })

  it('refuses a PNG without a diagram in plain words, at the field', async () => {
    const { input } = await openDrawio()
    await choose(input, new File([madeUpPng()], 'photo.png', { type: 'image/png' }))
    expect(document.querySelector('[role="alert"]')?.textContent).toMatch(/This PNG holds no draw\.io diagram/)
    expect(document.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('')
  })
})

// A field lays its whole text out on the page's thread: 18 MB took WebKit 25 s, in which nothing answered
// (J197, lib/openedFile.ts). A file with a long text is named in place of the field.
describe('a file opened in the import dialog (J197)', () => {
  /** The longest text of a file that goes into the field, in characters. */
  const LONGEST_SHOWN = 50_000
  type Bring = Mock<(text: string) => Promise<string>>
  /** The dialog of a format open, with what its text goes to: `props` as the editor gives them. */
  async function dialogOf(key: string, props: Record<string, unknown> = {}) {
    wrapper = mount(ImportMenu, { props: { bring: vi.fn(async () => {}), ...props }, attachTo: document.body })
    ;(wrapper.vm as unknown as { entries: MenuEntry[] }).entries.find((entry) => entry.key === key)!.select!()
    await nextTick()
    await flushPromises()
    return document.querySelector<HTMLInputElement>('input[type="file"]')!
  }
  const field = () => document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')
  const named = () => document.querySelector('[role="dialog"] ul[aria-label="File"]')?.textContent?.replace(/\s+/g, ' ').trim()
  const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((one) => one.textContent?.trim() === name)
  const submit = () => document.querySelector<HTMLFormElement>('[role="dialog"] form')!.requestSubmit()
  /** A text of so many characters that begins so. */
  const long = (begins: string, characters = LONGEST_SHOWN + 1) => begins.padEnd(characters, 'x')

  it('is in the field up to the longest text that is shown there, as before', async () => {
    const text = long('{"type":"excalidraw"', LONGEST_SHOWN)
    await choose(await dialogOf('excalidraw'), new File([text], 'plan.excalidraw'))
    expect(field()!.value).toBe(text)
    expect(named()).toBeUndefined()
  })

  it.each([
    ['mermaid', 'shop.mmd'],
    ['d2', 'shop.d2'],
    ['plantuml', 'shop.puml'],
    ['compose', 'compose.yaml'],
    ['excalidraw', 'plan.excalidraw'],
    ['drawio', 'plan.drawio'],
    ['xmi', 'shop.xmi'],
    ['sysml', 'robots.sysml'],
  ])('is named with its size in place of the field where its text is longer: %s', async (key, name) => {
    await choose(await dialogOf(key, { bringSysml: async () => [] }), new File([long('x', 1_234_567)], name))
    expect(named()).toBe(`${name} 1.2 MB`)
    expect(field()).toBeNull()
  })

  it.each([
    ['excalidraw', 'bringExcalidraw', '{"type":"excalidraw"'],
    ['plantuml', 'bringPlantUml', '@startuml\n'],
    ['xmi', 'bringXmi', '<xmi:XMI>'],
    ['sysml', 'bringSysml', 'package Robots {\n'],
  ])('is imported whole from there: %s', async (key, prop, begins) => {
    const bring: Bring = vi.fn(async () => 'Came in.')
    const text = long(begins)
    await choose(await dialogOf(key, { bringSysml: async () => [], [prop]: prop === 'bringSysml' ? async (given: string) => (await bring(given), []) : bring }), new File([text], 'file'))
    submit()
    await vi.waitFor(() => expect(bring).toHaveBeenCalledWith(text), 20_000)
  })

  it('is told by the text a .drawio.png carries, not by the picture', async () => {
    const xml = XML.replace('name="Page-1"', `name="${'x'.repeat(LONGEST_SHOWN)}"`)
    const bringDrawio: Bring = vi.fn(async () => 'Came in.')
    await choose(await dialogOf('drawio', { bringDrawio }), new File([madeUpDrawioPng(xml)], 'shop.drawio.png', { type: 'image/png' }))
    expect(named()).toMatch(/^shop\.drawio\.png \d/)
    submit()
    await vi.waitFor(() => expect(bringDrawio).toHaveBeenCalledWith(xml), 20_000)
  })

  it('is taken out again, and what was typed before is back in the field', async () => {
    const input = await dialogOf('excalidraw')
    field()!.value = 'typed before'
    field()!.dispatchEvent(new Event('input'))
    await choose(input, new File([long('{"type":"excalidraw"')], 'plan.excalidraw'))
    button('Paste text instead')!.click()
    await nextTick()
    expect(named()).toBeUndefined()
    expect(field()!.value).toBe('typed before')
  })

  it('gives way to the next one, long or short', async () => {
    const input = await dialogOf('excalidraw')
    await choose(input, new File([long('{', 400_000)], 'plan.excalidraw'))
    expect(named()).toBe('plan.excalidraw 400 KB')
    await choose(input, new File([long('{', 60_000)], 'other.excalidraw'))
    expect(named()).toBe('other.excalidraw 60 KB')
    await choose(input, new File(['{}'], 'small.excalidraw'))
    expect(named()).toBeUndefined()
    expect(field()!.value).toBe('{}')
  })

  it('that did not come in stays named, with the reason under it', async () => {
    const bringExcalidraw = async () => Promise.reject(new Error('This is too large for one change.'))
    const input = await dialogOf('excalidraw', { bringExcalidraw })
    await choose(input, new File([long('{"type":"excalidraw"')], 'plan.excalidraw'))
    submit()
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toBe('This is too large for one change.'), 20_000)
    expect(named()).toBe('plan.excalidraw 50 KB')
    button('Paste text instead')!.click()
    await nextTick()
    expect(document.querySelector('[role="alert"]')).toBeNull()
  })

  // The cursor goes to the place in the field; where there is no field, the words alone say it: file and line.
  it.each([
    ['sysml', 'robots.sysml', 'package Robots {\n', 'Line 3, column 19: a name is expected here.', 'robots.sysml, line 3, column 19: a name is expected here. Nothing was imported: mend the file and import it again.'],
    ['plantuml', 'shop.puml', '@startuml\n', 'Line 3: this is no class.', 'shop.puml, line 3: this is no class.'],
    ['xmi', 'shop.xmi', '<xmi:XMI>\n', 'Line 3: this is no XML.', 'shop.xmi, line 3: this is no XML.'],
  ])('that does not read says in words which file and which line: %s', async (key, name, begins, said, expected) => {
    const refuse = async () => Promise.reject(new Error(said))
    await choose(await dialogOf(key, { bringSysml: refuse, bringPlantUml: refuse, bringXmi: refuse }), new File([long(begins)], name))
    submit()
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toBe(expected), 4_000)
    expect(named()).toContain(name)
  })

  it('that does not read says so of a text read here too, as Mermaid is', async () => {
    const text = `C4Context\n  Person(customer, "Customer")\n  Nonsense(${'x'.repeat(LONGEST_SHOWN)}\n`
    await choose(await dialogOf('mermaid'), new File([text], 'shop.mmd'))
    submit()
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toMatch(/^shop\.mmd, line 3: /), 4_000)
  })

  it('whose text is in the field says the line alone, and the cursor goes there', async () => {
    const bringSysml = async () => Promise.reject(new Error('Line 2, column 3: a name is expected here.'))
    await choose(await dialogOf('sysml', { bringSysml }), new File(['package Robots {\n  part ;\n}'], 'robots.sysml'))
    submit()
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toMatch(/^Line 2, column 3: .* mend the text and import it again\.$/), 4_000)
    await vi.waitFor(() => expect(field()!.selectionStart).toBe(19))
  })
})

// A long text pasted is laid out by the field as a file's is: it is named too, where it is all the field would hold.
describe('a long text pasted into the import dialog (J197)', () => {
  const LONGEST_SHOWN = 50_000
  const field = () => document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')
  const named = () => document.querySelector('[role="dialog"] ul[aria-label="Text"]')?.textContent?.replace(/\s+/g, ' ').trim()
  const alert = () => document.querySelector('[role="alert"]')?.textContent
  /** The dialog of a format open, with this typed into its field. */
  async function dialogOf(key: string, typed = '', props: Record<string, unknown> = {}) {
    wrapper = mount(ImportMenu, { props: { bring: vi.fn(async () => {}), bringSysml: async () => [], ...props }, attachTo: document.body })
    ;(wrapper.vm as unknown as { entries: MenuEntry[] }).entries.find((entry) => entry.key === key)!.select!()
    await nextTick()
    await flushPromises()
    field()!.value = typed
    field()!.dispatchEvent(new Event('input'))
    await nextTick()
  }
  /** Pastes over what is selected; answers whether the field takes the text itself. */
  async function paste(text: string, from: number, to: number): Promise<boolean> {
    field()!.setSelectionRange(from, to)
    const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: (type: string) => (type === 'text/plain' ? text : '') } })
    const taken = field()!.dispatchEvent(event)
    await nextTick()
    return taken
  }
  const long = '{"type":"excalidraw"'.padEnd(1_234_567, 'x')

  it('is named with its size in place of an empty field, and imported whole', async () => {
    const bringExcalidraw = vi.fn(async () => 'Came in.')
    await dialogOf('excalidraw', '', { bringExcalidraw })
    expect(await paste(long, 0, 0)).toBe(false)
    expect(named()).toBe('Pasted text 1.2 MB')
    expect(field()).toBeNull()
    document.querySelector<HTMLFormElement>('[role="dialog"] form')!.requestSubmit()
    await vi.waitFor(() => expect(bringExcalidraw).toHaveBeenCalledWith(long), 4_000)
  })

  it('is named where it goes over all of the text, which is back when it is taken out', async () => {
    await dialogOf('mermaid', 'typed before')
    expect(await paste(long, 0, 'typed before'.length)).toBe(false)
    expect(named()).toBe('Pasted text 1.2 MB')
    ;[...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((one) => one.textContent?.trim() === 'Paste text instead')!.click()
    await nextTick()
    expect(field()!.value).toBe('typed before')
  })

  it('goes into the field where it is put into other text, or is no longer than the field shows', async () => {
    await dialogOf('mermaid', 'typed before')
    expect(await paste(long, 5, 5)).toBe(true)
    expect(await paste(long, 0, 5)).toBe(true)
    expect(await paste('x'.repeat(LONGEST_SHOWN), 0, 'typed before'.length)).toBe(true)
    expect(named()).toBeUndefined()
  })

  it('that does not read says the line, and that the text is to be mended', async () => {
    await dialogOf('sysml', '', { bringSysml: async () => Promise.reject(new Error('Line 3, column 19: a name is expected here.')) })
    await paste('package Robots {\n'.padEnd(LONGEST_SHOWN + 1, 'x'), 0, 0)
    document.querySelector<HTMLFormElement>('[role="dialog"] form')!.requestSubmit()
    await vi.waitFor(() => expect(alert()).toBe('Pasted text, line 3, column 19: a name is expected here. Nothing was imported: mend the text and import it again.'), 4_000)
  })
})

// What the menu and its dialog say of the formats is a list of its own (lib/importFormats.ts), which the
// native apps have from the core: here, that the menu shows it as it is.
describe('the menu of "Import" (J162)', () => {
  const menu = (props: Record<string, unknown> = {}) => {
    wrapper = mount(ImportMenu, { props: { bring: async () => {}, ...props }, attachTo: document.body })
    return (wrapper.vm as unknown as { entries: MenuEntry[] }).entries
  }

  it('offers the formats in their groups, the examples, other workspaces and Miro between them', () => {
    const shown = menu({ bringSysml: async () => [], gather: true }).map(({ key, group, label, hint }) => [key, group, label, hint])
    expect(shown).toEqual([
      ['mermaid', 'Text', 'Mermaid', 'C4, flowchart, class, state, sequence'],
      ['d2', 'Text', 'D2', 'Written by any tool'],
      ['plantuml', 'Text', 'PlantUML', 'UML: class, sequence, state, activity'],
      ['compose', 'Text', 'Docker Compose', 'Services become containers'],
      ['examples', 'Examples and workspaces', 'Examples', 'C4, AWS, Google Cloud'],
      ['gather', 'Examples and workspaces', 'From other workspaces', 'Their people and systems, here'],
      ['miro', 'From other tools', 'Miro', 'Copied items, or a board'],
      ['excalidraw', 'From other tools', 'Excalidraw', 'A drawing, or copied elements'],
      ['drawio', 'From other tools', 'draw.io', 'A diagram, or copied shapes'],
      ['xmi', 'From other tools', 'XMI', 'UML from Cameo, Papyrus or EA'],
      ['sysml', 'From other tools', 'SysML v2', 'Packages, parts, ports and attributes'],
    ])
  })

  it('shows an example in the empty field and takes the format’s files', async () => {
    menu().find((entry) => entry.key === 'compose')!.select!()
    await nextTick()
    await flushPromises()
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Import Docker Compose')
    expect(document.querySelector<HTMLInputElement>('input[type="file"]')!.accept).toBe('.yaml,.yml,.txt')
    expect(document.querySelector<HTMLTextAreaElement>('textarea')!.placeholder).toBe('name: shop\nservices:\n  api:\n    image: acme/api:1.4\n    depends_on: [db]\n  db:\n    image: postgres:16')
  })
})
