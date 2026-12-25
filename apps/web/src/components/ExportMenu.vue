<script setup lang="ts">
import { computed, ref } from 'vue'
import { BotIcon, FileCodeIcon, FileTextIcon, ImageIcon, PanelsTopLeftIcon } from '@lucide/vue'
import type { MenuEntry } from '../lib/menuEntry'
import { showError } from '../composables/useErrors'
import { exportDiagram } from '../export/download'
import type { ExportFormat } from '../export/download'
import { PartNotLoaded, tryAgain } from '../lib/partArriving'
import type { Diagram, DiagramFile, FlowSequence } from '@drillgram/model'
import type { Scene } from '../export/svg'

// Export: the open diagram as a picture (PNG, SVG) or as text (Mermaid, D2, PlantUML for a
// view in a UML notation, XMI for any but a flow, SysML v2 where the workspace uses SysML, J142), the diagrams for the viewer (J80), or all of them
// as Markdown for an LLM (J135), in the viewer too. Its entries
// stand in the File menu (FileMenu.vue, `entries`). The press shows at once (docs/agents/design.md):
// the File button spins (`working`) and takes no second export until the file is saved.
const props = defineProps<{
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
  /** The open diagram is a flow: the menu says that its text is a sequence diagram. */
  flow?: boolean
  /** The open view is drawn in a UML notation PlantUML is written for (issue #41): the menu offers it. */
  plantuml?: boolean
  /** The workspace uses UML (J117): the menu offers XMI. */
  xmi?: boolean
  /** The view as SysML v2 writes it (SysML 3/10): the menu offers it where the workspace uses SysML (J117, J142). */
  sysml?: () => Diagram
  /** The workspace uses SysML. */
  sysmlUsed?: boolean
}>()

/** The formats that write how the lines run: the others say only what they join. */
const DRAWN: ReadonlySet<ExportFormat> = new Set<ExportFormat>(['png', 'svg', 'xmi'])

const working = ref(false)

async function run(format: ExportFormat) {
  if (working.value) return
  working.value = true
  try {
    if (DRAWN.has(format) && props.laid && !(await props.laid())) {
      showError(`The ${LABEL[format]} file was not made: another diagram was opened while the lines of this one were being laid. Export it again.`)
      return
    }
    await exportDiagram({ scene: props.scene(), diagram: props.diagram(), sequence: props.sequence?.(), deployment: props.deployment?.(), states: props.states?.(), ...(format === 'sysml' && { sysml: props.sysml?.() }), viewer: props.viewer() }, format)
  } catch (error) {
    // What writes the formats comes when it is needed (lib/otherFormats.ts), and did not.
    if (error instanceof PartNotLoaded) {
      const close = showError(error.message, { label: 'Try again', press: () => (close(), tryAgain(error, () => void run(format))) })
      return
    }
    console.warn('The diagram could not be exported:', error)
    const reason = error instanceof Error && error.name === 'DiagramFormatError' ? ` ${error.message}.` : ' Try again.'
    showError(`The ${LABEL[format]} file could not be made.${reason}`)
  } finally {
    working.value = false
  }
}

const FORMATS: { format: ExportFormat; label: string; hint: string; flowHint?: string; icon: typeof ImageIcon }[] = [
  { format: 'png', label: 'PNG', hint: 'Picture, twice the size', icon: ImageIcon },
  { format: 'svg', label: 'SVG', hint: 'Drawing, sharp at any size', icon: ImageIcon },
  { format: 'mermaid', label: 'Mermaid', hint: 'C4 as text, for Markdown', flowHint: 'Sequence, for Markdown', icon: FileCodeIcon },
  { format: 'd2', label: 'D2', hint: 'Diagram as code', flowHint: 'Sequence as code', icon: FileTextIcon },
  { format: 'plantuml', label: 'PlantUML', hint: 'UML as text', icon: FileCodeIcon },
  { format: 'viewer', label: 'Viewer', hint: 'Read-only, in a page of your own', icon: PanelsTopLeftIcon },
  { format: 'xmi', label: 'XMI', hint: 'UML model, for UML tools', icon: FileCodeIcon },
  { format: 'sysml', label: 'SysML v2', hint: 'SysML model as text', icon: FileCodeIcon },
  { format: 'llm', label: 'LLM', hint: 'All of it as Markdown, for AI', icon: BotIcon },
]
const LABEL = Object.fromEntries(FORMATS.map((item) => [item.format, item.label])) as Record<ExportFormat, string>
/**
 * What the menu offers: PlantUML only for a view in a UML notation it is written for; XMI for any
 * view but a flow (issue #36), where the workspace uses UML (J117); SysML v2 for any view but a
 * flow where the workspace uses SysML (J142). Never by the functions it is given: the editor gives
 * new ones each time it draws, and the menu's entries are part of what it draws.
 */
const offered = computed(() =>
  FORMATS.filter(
    (item) =>
      (item.format !== 'plantuml' || props.plantuml) &&
      (item.format !== 'xmi' || (props.xmi && !props.flow)) &&
      (item.format !== 'sysml' || (props.sysmlUsed && !props.flow)),
  ),
)
/** "Export" in the File menu. The whole workspace as a file (J64) is saved in the workspace menu alone (J178). */
const entries = computed<MenuEntry[]>(() => [
  ...offered.value.map((item) => ({ key: item.format, icon: item.icon, label: item.label, hint: (props.flow && item.flowHint) || item.hint, select: () => void run(item.format) })),
])
defineExpose({ entries, working })
</script>

<template>
  <!-- Nothing of its own on the page: its entries are in the File menu (FileMenu.vue). -->
</template>
