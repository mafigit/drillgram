<script setup lang="ts">
import { ref } from 'vue'
import { ChartNoAxesGanttIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

// "New sequence diagram" (J107): a name; its lifelines come as boxes are added to it. With the
// controls of the view, bottom right, as the dependency matrix: beside the views' tabs it made
// their row cover the labels of connectors near the top of the canvas (J37, J85).
const emit = defineEmits<{ add: [name: string] }>()

const open = ref(false)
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
    <PopoverTrigger as-child>
      <Button variant="ghost" size="icon" aria-label="New sequence diagram" title="New sequence diagram: lifelines and the messages between them, top to bottom (UML)">
        <ChartNoAxesGanttIcon aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    <PopoverContent side="top" align="end" class="w-64">
      <form aria-label="New sequence diagram" class="flex flex-col gap-2.5" @submit.prevent="add">
        <Input v-model="name" v-focus aria-label="Title" placeholder="Checkout, Sign in, …" autocomplete="off" class="h-9" />
        <p class="text-muted-foreground text-xs">A view of its own: each box added to it is a lifeline, the messages go between them.</p>
        <Button type="submit" size="sm" :disabled="name.trim() === ''">Add sequence diagram</Button>
      </form>
    </PopoverContent>
  </Popover>
</template>
