<script setup lang="ts">
import { ref, watch } from 'vue'
import { LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { useBusy } from '../../composables/useBusy'
import { showError } from '../../composables/useErrors'
import { failureText } from '../../lib/api'

// The name of a space (J132): "New space" in the sidebar, "Rename space" on its page. The dialog
// stays until `save` is done, and with the reason when it failed.
const props = defineProps<{
  /** The name it has: renaming. None: a new space. */
  current?: string
  save: (name: string) => Promise<void>
}>()
const shown = defineModel<boolean>('open', { default: false })
const { busy, run } = useBusy()
const name = ref('')
watch(shown, (now) => now && (name.value = props.current ?? ''))

const done = () =>
  run(async () => {
    try {
      await props.save(name.value)
      shown.value = false
    } catch (failure) {
      showError(failureText(failure))
    }
  })
</script>

<template>
  <Dialog :open="shown" @update:open="(now) => busy || (shown = now)">
    <DialogContent class="sm:max-w-md">
      <form class="contents" :aria-busy="busy" @submit.prevent="done">
        <DialogHeader>
          <DialogTitle>{{ current === undefined ? 'New space' : 'Rename the space' }}</DialogTitle>
          <DialogDescription>
            {{
              current === undefined
                ? 'A team’s workspaces under one name. Its members may open each workspace in it, with their role in the space.'
                : 'Its workspaces and members stay as they are.'
            }}
          </DialogDescription>
        </DialogHeader>
        <Input v-model="name" v-focus aria-label="Name" placeholder="Name" autocomplete="off" required maxlength="200" class="h-9" />
        <DialogFooter>
          <Button type="button" variant="ghost" @click="shown = false">Cancel</Button>
          <Button type="submit" :disabled="busy || name.trim() === ''" :aria-busy="busy">
            <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
            {{ current === undefined ? 'Create' : 'Rename' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
