import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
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
