<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import { LoaderCircleIcon } from '@lucide/vue'
import { ROOT_VIEW_ID } from '@drillgram/model'
import AppHeader from '../components/AppHeader.vue'
import ErrorCards from '../components/ErrorCards.vue'
import type { WorkspaceStore } from '../composables/useWorkspaceStore'
import { viewPathOf } from '../lib/viewPath'
import { loadDiagram, ViewerLoadError } from './load'
import { readOnlyStore } from './readOnlyStore'

// The viewer (J80): reads the file, then shows it in the editor, which is locked for good.
const router = useRouter()
const store = shallowRef<WorkspaceStore>()
const failed = ref<string>()

/** The one workspace of the viewer, as the editor's addresses name it. */
const WORKSPACE = 'diagrams'

onMounted(async () => {
  try {
    const file = await loadDiagram(window.location.href)
    document.title = file.name
    // In somebody's page (embed.js): the frame is named after the diagrams.
    if (window.parent !== window) window.parent.postMessage({ type: 'drillgram:title', title: file.name }, '*')
    await router.isReady()
    // Opened anew: on the diagram that was open when it was exported. A reload stays where it is.
    if (router.currentRoute.value.params.workspace === undefined) {
      await router.replace(viewPathOf({ params: { workspace: WORKSPACE }, hash: '' }, file.view, ROOT_VIEW_ID))
    }
    store.value = readOnlyStore(file)
  } catch (failure) {
    failed.value = failure instanceof ViewerLoadError ? failure.message : 'The diagram could not be shown.'
    if (!(failure instanceof ViewerLoadError)) console.error(failure)
  }
})
</script>

<template>
  <div v-if="store" class="bg-background h-dvh">
    <!-- Each view is a page of the router (OpenWorkspace), on the one store of the file. -->
    <RouterView v-slot="{ Component }">
      <component :is="Component" :store="store" />
    </RouterView>
  </div>
  <div v-else class="bg-background flex h-dvh flex-col">
    <AppHeader plain />
    <main class="flex flex-1 items-start justify-center p-6 pt-[12vh]" :aria-busy="!failed">
      <p v-if="failed" role="alert" class="max-w-md text-sm leading-snug">{{ failed }}</p>
      <p v-else role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
        <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
        Opening the diagram
      </p>
    </main>
  </div>
  <div class="pointer-events-none fixed top-14 right-4 z-50 flex flex-col items-end gap-2 *:pointer-events-auto">
    <ErrorCards />
  </div>
</template>
