<script setup lang="ts">
import { onMounted } from 'vue'
import DiagramEditor from '../components/DiagramEditor.vue'
import { provideWorkspaceStore } from '../composables/useWorkspaceStore'
import type { WorkspaceStore } from '../composables/useWorkspaceStore'

// The editor on a workspace that is open: everything below changes it through this store.
const props = defineProps<{ store: WorkspaceStore; viewId?: string }>()
provideWorkspaceStore(props.store)

// What a canvas needs of the core in Rust comes once the diagram is drawn (lib/coreCanvas.ts), in a
// build that holds it. The flag is asked right here, so that any other leaves the import out.
if (import.meta.env.VITE_CORE_CANVAS === '1') onMounted(() => import('@/lib/coreCanvas').then(({ startCanvas }) => startCanvas(props.store.canvas)))
</script>

<template>
  <DiagramEditor :view-id="viewId" />
</template>
