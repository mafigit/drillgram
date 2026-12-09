<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { useBusy } from '../../composables/useBusy'
import { showError } from '../../composables/useErrors'
import { useWorkspaces } from '../../composables/useWorkspaces'
import { failureText } from '../../lib/api'
import type { SpaceRef } from '../../lib/api'

// "New workspace" on Home (J131): a name, then the workspace is made and open in the editor. The
// editor's workspace menu asks the same (WorkspaceMenu.vue). On a space's page it is made in
// that space (J132).
const props = defineProps<{ space?: SpaceRef }>()
const shown = defineModel<boolean>('open', { default: false })
const router = useRouter()
const { create } = useWorkspaces()
const { busy, run } = useBusy()
const name = ref('')
watch(shown, (now) => now && (name.value = ''))

const make = () =>
  run(async () => {
    try {
      const made = await create(name.value, props.space?.id)
      shown.value = false
      await router.push(`/w/${made.id}`)
    } catch (failure) {
      showError(failureText(failure))
    }
  })
</script>

<template>
  <Dialog :open="shown" @update:open="(now) => busy || (shown = now)">
    <DialogContent class="sm:max-w-md">
      <form class="contents" :aria-busy="busy" @submit.prevent="make">
        <DialogHeader>
          <DialogTitle>New workspace</DialogTitle>
          <DialogDescription>
            It starts empty, with diagrams of its own<template v-if="space">, in the space "{{ space.name }}": its members may open it</template>.
          </DialogDescription>
        </DialogHeader>
        <Input v-model="name" v-focus aria-label="Title" placeholder="Title" autocomplete="off" required maxlength="200" class="h-9" />
        <DialogFooter>
          <Button type="button" variant="ghost" @click="shown = false">Cancel</Button>
          <Button type="submit" :disabled="busy || name.trim() === ''" :aria-busy="busy">
            <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
            Create
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
