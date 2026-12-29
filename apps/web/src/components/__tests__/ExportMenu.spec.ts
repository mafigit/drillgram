import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { showError } from '../../composables/useErrors'
import { exportDiagram } from '../../export/download'
import ExportMenu from '../ExportMenu.vue'
import { applyEvent, emptyWorkspace } from '@drillgram/model'
import type { Diagram, DiagramFile } from '@drillgram/model'
import { exportMenu } from '../../session/exportMenu'
import type { Scene } from '../../export/svg'

vi.mock('../../export/download', () => ({ exportDiagram: vi.fn(async () => {}) }))
vi.mock('../../composables/useErrors', () => ({ showError: vi.fn() }))

// How "Export" makes what `exportMenu` offers (session/__tests__/exportMenu.spec.ts).

const diagram = (): Diagram => ({ level: 'context', elements: [], relationships: [] })
/** Of a workspace with UML: a picture, a text and XMI. */
const { formats, again } = exportMenu(applyEvent(emptyWorkspace(), { type: 'viewNotationSet', view: 'landscape', notation: 'umlClass' }), 'landscape')
const props = (more: Record<string, unknown> = {}) => ({ offered: formats, again, scene: () => ({}) as Scene, diagram, viewer: () => ({}) as DiagramFile, sysml: diagram, ...more })
describe('the export menu', () => {
  afterEach(() => void vi.clearAllMocks())

  it('has an entry for each format offered', () => {
    const { entries } = mount(ExportMenu, { props: props() }).vm as unknown as { entries: { key: string; label: string; hint: string }[] }
    expect(entries.map(({ key, label, hint }) => [key, label, hint])).toEqual(formats.map(({ format, label, hint }) => [format, label, hint]))
  })

  it.each([
    ['why, where the writer says it', Object.assign(new Error('XMI is not written for this'), { name: 'DiagramFormatError' }), 'The XMI file could not be made. XMI is not written for this.'],
    ['to try again, where nobody knows why', new Error('at line 3'), 'The XMI file could not be made. Try again.'],
  ])('says that a file was not made, and %s', async (_, error, words) => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(exportDiagram).mockRejectedValueOnce(error)
    const { entries } = mount(ExportMenu, { props: props() }).vm as unknown as { entries: { key: string; select: () => void }[] }
    entries.find((entry) => entry.key === 'xmi')!.select()
    await vi.waitFor(() => expect(vi.mocked(showError)).toHaveBeenCalledExactlyOnceWith(words))
    warned.mockRestore()
  })

  it('offers the same entries when it is given new functions: the editor gives new ones each time it draws', async () => {
    const wrapper = mount(ExportMenu, { props: props() })
    const before = (wrapper.vm as unknown as { entries: unknown }).entries
    await wrapper.setProps({ sysml: () => diagram(), diagram: () => diagram() })
    expect((wrapper.vm as unknown as { entries: unknown }).entries).toBe(before)
  })

  // On a large diagram the lines are laid for seconds, and run straight through cards until then.
  describe('while the lines are being laid', () => {
    function exporting(more: Record<string, unknown> = {}) {
      let come!: (here: boolean) => void
      const laid = new Promise<boolean>((resolve) => (come = resolve))
      let title = 'half laid'
      const wrapper = mount(ExportMenu, { props: props({ scene: () => ({ title }), laid: () => laid, ...more }) })
      const menu = wrapper.vm as unknown as { entries: { key: string; select: () => void }[]; working: boolean }
      const files = () => vi.mocked(exportDiagram).mock.calls.map(([open, format]) => [format, open.scene.title])
      return {
        menu,
        files,
        press: async (format: string) => (menu.entries.find((entry) => entry.key === format)!.select(), await nextTick()),
        come: async (here: boolean) => ((title = 'laid'), come(here), await laid, await nextTick(), await nextTick()),
      }
    }

    it.each(['png', 'svg', 'xmi'])('waits for them with %s, and says that it works on it', async (format) => {
      const { menu, files, press, come } = exporting()
      await press(format)
      expect(menu.working).toBe(true)
      expect(files()).toEqual([])
      await come(true)
      expect(files()).toEqual([[format, 'laid']])
      expect(menu.working).toBe(false)
    })

    it('writes at once what says nothing of how they run', async () => {
      const { files, press } = exporting()
      await press('mermaid')
      expect(files()).toEqual([['mermaid', 'half laid']])
    })

    it('makes no file of another diagram that was opened meanwhile, and says so', async () => {
      const { menu, files, press, come } = exporting()
      await press('png')
      await come(false)
      expect(files()).toEqual([])
      expect(menu.working).toBe(false)
      expect(vi.mocked(showError)).toHaveBeenCalledExactlyOnceWith('The PNG file was not made: another diagram was opened while the lines of this one were being laid. Export it again.')
    })
  })
})
