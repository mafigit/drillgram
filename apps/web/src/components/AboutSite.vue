<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { FolderOpenIcon, LoaderCircleIcon, MonitorIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle } from '@/components/ui/popover'
import { useBusy } from '../composables/useBusy'
import { showError } from '../composables/useErrors'
import { useWorkspaces } from '../composables/useWorkspaces'
import { canKeepInFolder, chooseFolder, keepInBrowser, keptIn } from '../lib/folder'

// Where the account is when the app has a server. Without one nobody signs in: this says where
// the diagrams are (the browser, or a folder: J71), and leads to who runs the site and what
// happens to data (imprint.html, privacy.html beside index.html). Opened from "More" in the top
// bar (AppHeader.vue), it stands where it is put there.
const shown = defineModel<boolean>('open', { default: false })
const route = useRoute()
const router = useRouter()
const { load, first } = useWorkspaces()
const { busy, run } = useBusy()
/** Not asked of canvas/whichCanvas.ts, which has the canvas with it: this is on the first screen. */
const onVueFlow = import.meta.env.VITE_DISPLAY_CANVAS === '0'
const offerFolder = canKeepInFolder()
const open = computed(() => (route.params.workspace === undefined ? undefined : String(route.params.workspace)))

const keepInFolder = () =>
  run(async () => {
    try {
      const there = await chooseFolder(open.value)
      // Another place, other workspaces: the app opens them anew, the open one where it is now.
      await router.replace(there ? `/w/${there}` : '/')
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') return
      showError('Drillgram could not keep your diagrams in that folder. Choose another one, or try again.')
    }
  })

const backToBrowser = () =>
  run(async () => {
    try {
      await keepInBrowser()
      // The browser's own workspaces, as they were: the one opened there last is open again.
      await load()
      const last = first()
      await router.replace(last ? `/w/${last.id}` : '/')
    } catch {
      showError('This browser could not open its own storage. Reload the app and try again.')
    }
  })
</script>

<template>
  <Popover v-model:open="shown">
    <PopoverAnchor as-child>
      <span class="self-stretch" aria-hidden="true" />
    </PopoverAnchor>
    <PopoverContent align="end" aria-label="About this site" :aria-busy="busy">
      <PopoverHeader v-if="keptIn">
        <PopoverTitle>Kept in the folder {{ keptIn.name }}</PopoverTitle>
        <PopoverDescription class="leading-snug">
          Each workspace is a file in this folder on your device. Changes made to the files elsewhere, by git or a sync tool, show here within seconds.
        </PopoverDescription>
      </PopoverHeader>
      <PopoverHeader v-else>
        <PopoverTitle>Kept in this browser</PopoverTitle>
        <PopoverDescription class="leading-snug">
          This browser stores your diagrams on this device. Clearing the browser's data for this site deletes them. Export what you want to keep: the workspace menu saves a workspace as a file, which another browser opens.
        </PopoverDescription>
      </PopoverHeader>
      <Button v-if="keptIn" variant="outline" size="sm" class="self-start" :disabled="busy" :aria-busy="busy" @click="backToBrowser">
        <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
        <MonitorIcon v-else aria-hidden="true" />
        Keep in this browser instead
      </Button>
      <Button
        v-else-if="offerFolder"
        variant="outline"
        size="sm"
        class="self-start"
        title="Keep every workspace as a file in a folder you choose, also for git or a sync tool"
        :disabled="busy"
        :aria-busy="busy"
        @click="keepInFolder"
      >
        <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
        <FolderOpenIcon v-else aria-hidden="true" />
        Keep in a folder
      </Button>
      <!-- The canvas library by name, in a build that has it (its own link is off the canvas,
           DiagramEditor.vue); every package of the build in the notices licences.vite.ts writes. -->
      <p v-if="onVueFlow" class="text-muted-foreground border-t pt-2.5 text-xs leading-snug">The canvas is drawn with Vue Flow (MIT).</p>
      <!-- Pages of their own, not the app's: plain links. -->
      <nav aria-label="About this site" class="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <a href="/imprint.html" class="hover:text-foreground underline underline-offset-2">Imprint</a>
        <a href="/privacy.html" class="hover:text-foreground underline underline-offset-2">Privacy</a>
        <a href="/THIRD-PARTY-NOTICES.txt" class="hover:text-foreground underline underline-offset-2">Third-party notices</a>
      </nav>
    </PopoverContent>
  </Popover>
</template>
