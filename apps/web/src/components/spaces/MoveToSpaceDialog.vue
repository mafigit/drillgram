<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useBusy } from '../../composables/useBusy'
import { showError } from '../../composables/useErrors'
import { useSpaces } from '../../composables/useSpaces'
import { useWorkspaces } from '../../composables/useWorkspaces'
import { failureText } from '../../lib/api'
import type { WorkspaceInfo } from '../../lib/api'

// "Move to space…" (J132): the owner of a workspace puts it into a space they may add to (an
// editor or owner of it), or into none. In the editor's workspace menu and on a row of Browse.
const props = defineProps<{ workspace?: WorkspaceInfo }>()
const shown = defineModel<boolean>('open', { default: false })
const { spaces, load, addable } = useSpaces()
const { move } = useWorkspaces()
const { busy, run } = useBusy()

const NONE = ''
const chosen = ref(NONE)
/** The spaces offered: those one may add to, and the one it is in, whatever one's role there. */
const offered = computed(() => {
  const here = props.workspace?.space
  const mine = addable()
  return here && !mine.some((space) => space.id === here.id) ? [...mine, here] : mine
})
watch(shown, (now) => {
  if (!now) return
  chosen.value = props.workspace?.space?.id ?? NONE
  // What another device did since: a space made or left.
  load().catch(() => {})
})

const moving = () =>
  run(async () => {
    const workspace = props.workspace
    if (!workspace) return
    try {
      if (chosen.value !== (workspace.space?.id ?? NONE)) await move(workspace.id, chosen.value === NONE ? null : chosen.value)
      shown.value = false
    } catch (failure) {
      showError(`"${workspace.name}" could not be moved. ${failureText(failure)}`)
    }
  })
</script>

<template>
  <Dialog :open="shown" @update:open="(now) => busy || (shown = now)">
    <DialogContent class="sm:max-w-md">
      <form class="contents" :aria-busy="busy" @submit.prevent="moving">
        <DialogHeader>
          <DialogTitle>Move to space</DialogTitle>
          <DialogDescription>
            The members of a space may open "{{ workspace?.name }}" with their role there. Its own members keep theirs.
          </DialogDescription>
        </DialogHeader>
        <label class="text-muted-foreground flex flex-col gap-1.5 text-sm">
          Space
          <select v-model="chosen" class="border-input bg-background text-foreground h-9 rounded-lg border px-2 text-sm outline-none">
            <option :value="NONE">No space</option>
            <option v-for="space in offered" :key="space.id" :value="space.id">{{ space.name }}</option>
          </select>
        </label>
        <p v-if="spaces.length === 0" class="text-muted-foreground text-xs">You are in no space yet: make one with "New space" on Home.</p>
        <DialogFooter>
          <Button type="button" variant="ghost" @click="shown = false">Cancel</Button>
          <Button type="submit" :disabled="busy" :aria-busy="busy">
            <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
            Move
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
