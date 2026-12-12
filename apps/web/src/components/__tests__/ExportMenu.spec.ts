import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ExportMenu from '../ExportMenu.vue'
import type { Diagram, DiagramFile } from '@drillgram/model'
import type { Scene } from '../../export/svg'

// What "Export" offers (J117, J142): SysML v2 only where the workspace uses SysML, and never on a flow.

const diagram = (): Diagram => ({ level: 'context', elements: [], relationships: [] })
const props = (more: Record<string, unknown>) => ({ scene: () => ({}) as Scene, diagram, viewer: () => ({}) as DiagramFile, sysml: diagram, ...more })
const offered = (wrapper: ReturnType<typeof mount>) => ((wrapper.vm as unknown as { entries: { key: string }[] }).entries).map((entry) => entry.key)

describe('the export menu', () => {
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
})
