<script setup lang="ts">
import type { DialogRootEmits, DialogRootProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import { computed } from 'vue'
import { cn } from 'cn'
import { useForwardPropsEmits } from 'reka-ui'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import Command from './Command.vue'

const props = withDefaults(defineProps<DialogRootProps & {
  title?: string
  description?: string
  class?: HTMLAttributes['class']
  showCloseButton?: boolean
}>(), {
  title: 'Command Palette',
  description: 'Search for a command to run...',
  showCloseButton: false,
})
// `closeAutoFocus`: the content's, where the focus goes once it is closed; `preventDefault()`
// keeps it where a pick put it. The root does not take it.
const emits = defineEmits<DialogRootEmits & { closeAutoFocus: [event: Event] }>()

const all = useForwardPropsEmits(props, emits)
const forwarded = computed(() => {
  const { onCloseAutoFocus: _, ...root } = all.value as typeof all.value & { onCloseAutoFocus?: unknown }
  return root
})
</script>

<template>
  <Dialog v-slot="slotProps" v-bind="forwarded">
    <DialogContent
      :class="cn('rounded-xl! top-1/3 translate-y-0 overflow-hidden p-0', props.class)"
      :show-close-button="showCloseButton"
      @close-auto-focus="emits('closeAutoFocus', $event)"
    >
      <DialogHeader class="sr-only">
        <DialogTitle>{{ title }}</DialogTitle>
        <DialogDescription>{{ description }}</DialogDescription>
      </DialogHeader>
      <Command>
        <slot v-bind="slotProps" />
      </Command>
    </DialogContent>
  </Dialog>
</template>
