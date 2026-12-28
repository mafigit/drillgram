<script setup lang="ts">
import { computed } from 'vue'
import { GitMergeIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { closeNotice, useBroughtNotices } from '../composables/useBroughtNotices'
import { showError } from '../composables/useErrors'
import BroughtNotice from './BroughtNotice.vue'

// What did not fit as the open workspace and its git file were brought together (J199), on cards in the top right
// corner (App.vue places them). No error, and nothing that goes by itself: it waits for its reader.
const { shown, workspace } = useBroughtNotices()
/** No more at once: the next comes as one is closed. */
const AT_ONCE = 3
const cards = computed(() => shown.value.slice(0, AT_ONCE))
</script>

<template>
  <ul v-if="cards.length > 0" aria-label="From git" class="flex flex-col items-end gap-2">
    <li
      v-for="one in cards"
      :key="one.id"
      role="status"
      class="bg-popover text-popover-foreground flex w-80 max-w-[calc(100vw-2rem)] items-start gap-2.5 rounded-xl border py-2.5 pr-1.5 pl-3 text-sm shadow-lg"
    >
      <GitMergeIcon class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <BroughtNotice :workspace="workspace()!" :one="one" class="max-h-72 flex-1 overflow-y-auto" @failed="(text) => showError(text)" />
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground -mt-0.5 shrink-0" aria-label="Close" title="Close" @click="closeNotice(one.id)">
        <XIcon aria-hidden="true" />
      </Button>
    </li>
  </ul>
</template>
