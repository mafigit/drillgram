import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { showError } from '../../composables/useErrors'
import { exportDiagram } from '../../export/download'
import ExportMenu from '../ExportMenu.vue'
import type { Diagram, DiagramFile } from '@drillgram/model'
import type { Scene } from '../../export/svg'

vi.mock('../../export/download', () => ({ exportDiagram: vi.fn(async () => {}) }))
vi.mock('../../composables/useErrors', () => ({ showError: vi.fn() }))

// What "Export" offers (J117, J142): SysML v2 only where the workspace uses SysML, and never on a flow.

const diagram = (): Diagram => ({ level: 'context', elements: [], relationships: [] })
const props = (more: Record<string, unknown>) => ({ scene: () => ({}) as Scene, diagram, viewer: () => ({}) as DiagramFile, sysml: diagram, ...more })
const offered = (wrapper: ReturnType<typeof mount>) => ((wrapper.vm as unknown as { entries: { key: string }[] }).entries).map((entry) => entry.key)

describe('the export menu', () => {
  afterEach(() => void vi.clearAllMocks())

  it('offers SysML v2 where the workspace uses SysML, but on a flow', async () => {
    const wrapper = mount(ExportMenu, { props: props({}) })
    expect(offered(wrapper)).not.toContain('sysml')
    await wrapper.setProps({ sysmlUsed: true })
    await nextTick()
    expect(offered(wrapper)).toContain('sysml')
    await wrapper.setProps({ flow: true })
    expect(offered(wrapper)).not.toContain('sysml')
  })

  it('offers the same entries when it is given new functions: the editor gives new ones each time it draws', async () => {
    const wrapper = mount(ExportMenu, { props: props({ sysmlUsed: true }) })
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
      const wrapper = mount(ExportMenu, { props: props({ scene: () => ({ title }), laid: () => laid, xmi: true, ...more }) })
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
