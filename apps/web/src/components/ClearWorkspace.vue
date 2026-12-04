<script setup lang="ts">
import { ref } from 'vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useWorkspaceMenu } from '../composables/useWorkspaceMenu'

// Start over: everything in the workspace goes, the change log too, on the server and so for
// everybody it is shared with. It cannot be taken back, so it asks first and says what goes. Asked
// for from the File menu (FileMenu.vue, `ask`).
const emit = defineEmits<{ clear: [] }>()

const asking = ref(false)
/** "Export first what you want to keep": the workspace as a file, as the workspace menu saves it. */
const { askExport } = useWorkspaceMenu()

defineExpose({ ask: () => (asking.value = true) })

function clear() {
  asking.value = false
  emit('clear')
}
</script>

<template>
  <Dialog v-model:open="asking">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Clear the workspace?</DialogTitle>
        <DialogDescription>
          Every diagram, object and connection of this workspace is deleted, and the change log with
          them. This cannot be undone. Export first what you want to keep.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" class="sm:mr-auto" @click="askExport">Export workspace</Button>
        <Button variant="ghost" @click="asking = false">Cancel</Button>
        <Button variant="destructive" @click="clear">Clear everything</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
