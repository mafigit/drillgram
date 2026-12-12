<script setup lang="ts">
import { ref } from 'vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { Popover, PopoverContent } from '@/components/ui/popover'

// "New sequence diagram" (J107): a name; its lifelines come as boxes are added to it. An entry of
// "Model views" (ModelViewsMenu.vue), bottom right: beside the views' tabs it made their row cover
// the labels of connectors near the top of the canvas (J37, J85). The form stands over `anchor`,
// the menu's button: the entry is gone once the menu closes. "New sequence diagram…" in "Notation"
// opens it too, over that button: there it is in any workspace, the menu's entry only where UML is
// in use (J117).
// SysML's sequence view (SysML 7/10) is added with the same form, named so (`sysml`).
const props = defineProps<{ anchor?: HTMLElement; sysml?: boolean }>()
const emit = defineEmits<{ add: [name: string] }>()
const open = defineModel<boolean>('open', { default: false })

const name = ref('')

function add() {
  if (name.value.trim() === '') return
  emit('add', name.value)
  open.value = false
  name.value = ''
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverContent side="top" align="end" :reference="anchor" class="w-64">
      <form :aria-label="props.sysml ? 'New SysML sequence view' : 'New sequence diagram'" class="flex flex-col gap-2.5" @submit.prevent="add">
        <Input v-model="name" v-focus aria-label="Title" placeholder="Checkout, Sign in, …" autocomplete="off" class="h-9" />
        <p class="text-muted-foreground text-xs">A view of its own: each box added to it is a lifeline, the messages go between them.</p>
        <Button type="submit" size="sm" :disabled="name.trim() === ''">{{ props.sysml ? 'Add sequence view' : 'Add sequence diagram' }}</Button>
      </form>
    </PopoverContent>
  </Popover>
</template>
