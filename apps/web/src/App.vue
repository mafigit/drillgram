<script setup lang="ts">
import { ref } from 'vue'
import { RouterView } from 'vue-router'
import AgentPresence from './components/AgentPresence.vue'
import BroughtNotices from './components/BroughtNotices.vue'
import ErrorCards from './components/ErrorCards.vue'
import FolderGate from './components/FolderGate.vue'
import OpeningWorkspace from './components/OpeningWorkspace.vue'
import ReloadPrompt from './components/ReloadPrompt.vue'
import { afterFirstLoad } from './lib/afterFirstLoad'
import { browserOnly } from './lib/api'
import { goingToWorkspace } from './router'

// The service worker (registered by the prompt for its updates) starts once the page is there.
const loaded = ref(false)
void afterFirstLoad().then(() => (loaded.value = true))
</script>

<template>
  <!-- Another workspace is another page: nothing of the one before stays. A view of the same
       workspace is the same page. -->
  <RouterView v-slot="{ Component, route }">
    <!-- The sections of Home (J132) are one page: its list stays as one goes between them. -->
    <component :is="Component" :key="String(route.params.workspace ?? route.params.room ?? (route.meta.home ? 'home' : route.name))" />
  </RouterView>
  <!-- The core and the editor's page load side by side (lib/core.ts), and on a slow line the page
       takes seconds to come: until then this stands where it will say the same. -->
  <div v-if="goingToWorkspace" aria-busy="true" class="bg-background fixed inset-0 z-40 flex items-start justify-center p-6 pt-[calc(12vh+3rem)]">
    <OpeningWorkspace />
  </div>
  <!-- An agent is connected to the open workspace: a chip under the top bar says so, and leaving asks first. -->
  <AgentPresence />
  <!-- Without a server, kept in a folder the browser asks about again (J71). -->
  <FolderGate v-if="browserOnly" />
  <!-- The top right corner, under the bar: what the app has to say by itself, over the page. -->
  <div class="pointer-events-none fixed top-14 right-4 z-50 flex flex-col items-end gap-2 *:pointer-events-auto">
    <ReloadPrompt v-if="loaded" />
    <ErrorCards />
    <BroughtNotices />
  </div>
</template>
