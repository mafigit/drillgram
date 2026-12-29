<script setup lang="ts">
import { computed, ref } from 'vue'
import { BotIcon, FileCodeIcon, FileTextIcon, ImageIcon, PanelsTopLeftIcon } from '@lucide/vue'
import type { MenuEntry } from '../lib/menuEntry'
import { showError } from '../composables/useErrors'
import { exportDiagram } from '../export/download'
import type { ExportFormat } from '../export/download'
import type { ExportOffered } from '../session/exportMenu'
import { PartNotLoaded, tryAgain } from '../lib/partArriving'
import type { Diagram, DiagramFile, FlowSequence } from '@drillgram/model'
import type { Scene } from '../export/svg'

// Export: the open diagram as a picture or as text, the diagrams for the viewer (J80), or all of them
// as Markdown for an LLM (J135), in the viewer too. What is offered, and in which words, is
// `exportMenu`'s (session/exportMenu.ts); here each file is made. Its entries stand in the File menu
// (FileMenu.vue, `entries`). The press shows at once (docs/agents/design.md): the File button spins
// (`working`) and takes no second export until the file is saved.
const props = defineProps<{
  /** The formats offered on the open view. */
  offered: readonly ExportOffered[]
  /** What is said behind a failure nobody has a reason for. */
  again: string
  /** The diagram as it is drawn now; asked for when a format is picked. */
  scene: () => Scene
  /** The diagram as a text format writes it. */
  diagram: () => Diagram
  /**
   * Once the lines of the diagram are where they stay: on a large one they are laid for seconds, and
   * a picture is not made of half of them. False where another diagram was opened meanwhile. None:
   * they are laid already.
   */
  laid?: () => Promise<boolean>
  /** The diagrams as they are now, for the viewer. */
  viewer: () => DiagramFile
  /** The open flow (J13) as a sequence diagram, which the text formats write instead. */
  sequence?: () => FlowSequence | undefined
  /** The open diagram as C4's deployment diagram (J91), when it is one: Mermaid writes that. */
  deployment?: () => Diagram | undefined
  /** The open diagram as a UML state machine (J105), its composite states with their states: Mermaid and PlantUML write that. */
  states?: () => Diagram | undefined
  /** The view as SysML v2 writes it (SysML 3/10). */
  sysml?: () => Diagram
}>()

const working = ref(false)

async function run(offered: ExportOffered) {
  const { format, failed, lost } = offered
  if (working.value) return
  working.value = true
  try {
    if (lost !== undefined && props.laid && !(await props.laid())) {
      showError(lost)
      return
    }
    await exportDiagram({ scene: props.scene(), diagram: props.diagram(), sequence: props.sequence?.(), deployment: props.deployment?.(), states: props.states?.(), ...(format === 'sysml' && { sysml: props.sysml?.() }), viewer: props.viewer() }, format)
  } catch (error) {
    // What writes the formats comes when it is needed (lib/otherFormats.ts), and did not.
    if (error instanceof PartNotLoaded) {
      const close = showError(error.message, { label: 'Try again', press: () => (close(), tryAgain(error, () => void run(offered))) })
      return
    }
    console.warn('The diagram could not be exported:', error)
    const reason = error instanceof Error && error.name === 'DiagramFormatError' ? `${error.message}.` : props.again
    showError(`${failed} ${reason}`)
  } finally {
    working.value = false
  }
}

const ICON: Record<ExportFormat, typeof ImageIcon> = { png: ImageIcon, svg: ImageIcon, mermaid: FileCodeIcon, d2: FileTextIcon, plantuml: FileCodeIcon, viewer: PanelsTopLeftIcon, xmi: FileCodeIcon, sysml: FileCodeIcon, llm: BotIcon }
/**
 * "Export" in the File menu. The whole workspace as a file (J64) is saved in the workspace menu alone (J178). Never
 * by the functions it is given: the editor gives new ones each time it draws, and the menu's entries are part of
 * what it draws.
 */
const entries = computed<MenuEntry[]>(() => props.offered.map((offered) => ({ key: offered.format, icon: ICON[offered.format], label: offered.label, hint: offered.hint, select: () => void run(offered) })))
defineExpose({ entries, working })
</script>

<template>
  <!-- Nothing of its own on the page: its entries are in the File menu (FileMenu.vue). -->
</template>
