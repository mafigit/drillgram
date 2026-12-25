<script setup lang="ts">
import { onMounted } from 'vue'
import DiagramEditor from '../components/DiagramEditor.vue'
import { provideWorkspaceStore } from '../composables/useWorkspaceStore'
import type { WorkspaceStore } from '../composables/useWorkspaceStore'
import { afterFirstLoad } from '../lib/afterFirstLoad'
import { otherFormats } from '../lib/formatsArriving'

// The editor on a workspace that is open: everything below changes it through this store.
const props = defineProps<{ store: WorkspaceStore; viewId?: string }>()
provideWorkspaceStore(props.store)

// What a canvas needs of the core in Rust comes once the diagram is drawn (lib/coreCanvas.ts).
// Behind it, in a quiet moment, what reads and writes other formats: the page has it then whatever
// becomes of the line. Whoever needs it says if it did not come.
onMounted(() => import('@/lib/coreCanvas').then(({ startCanvas }) => startCanvas(props.store.canvas)).then(() => afterFirstLoad()).then(() => otherFormats().catch(() => {})))
</script>

<template>
  <DiagramEditor :view-id="viewId" />
</template>
