<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { LoaderCircleIcon } from '@lucide/vue'
import AppHeader from '../components/AppHeader.vue'
import { showError } from '../composables/useErrors'
import { useWorkspaces } from '../composables/useWorkspaces'
import { api, failureText } from '../lib/api'
import type { WorkspaceInfo } from '../lib/api'

// A link to a workspace (J137), opened by somebody signed in (the router signs them in first):
// the server gives what the link gives, a look or a membership, and the workspace opens. A link
// that was turned off or made anew leads Home, with a card that says so.
const props = defineProps<{ token: string }>()
const router = useRouter()
const { load } = useWorkspaces()

onMounted(async () => {
  try {
    const { workspace } = await api.post<{ workspace: WorkspaceInfo }>(`/links/${encodeURIComponent(props.token)}`)
    // Home and the menus know it from now on.
    await load().catch(() => undefined)
    await router.replace({ name: 'workspace', params: { workspace: workspace.id } })
  } catch (failure) {
    showError(failureText(failure))
    await router.replace('/')
  }
})
</script>

<template>
  <div class="bg-background flex h-dvh flex-col">
    <AppHeader plain />
    <main class="flex flex-1 items-start justify-center p-6 pt-[12vh]" aria-busy="true">
      <p role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
        <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
        Opening the shared workspace
      </p>
    </main>
  </div>
</template>
