<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { CheckIcon, CopyIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { showError } from '@/composables/useErrors'

// The button on a block of code in a text (lib/copyCode.ts) and on what the agent's sharing
// dialog gives to paste: a press puts the code on the clipboard and the button says "Copied" for
// a moment; refused, a card says what to do instead. `label` names what it copies, where more
// than one thing stands near ("URL": "Copy URL").
const props = defineProps<{ code: () => string; label?: string }>()

const copied = ref(false)
let resets: ReturnType<typeof setTimeout> | undefined
async function copy() {
  try {
    await navigator.clipboard.writeText(props.code())
    copied.value = true
    clearTimeout(resets)
    resets = setTimeout(() => (copied.value = false), 2000)
  } catch {
    showError('The browser did not let the code be copied. Select it in the text and copy it by hand.')
  }
}
onBeforeUnmount(() => clearTimeout(resets))
</script>

<template>
  <Button
    type="button"
    variant="outline"
    size="xs"
    class="pointer-coarse:h-8 pointer-coarse:px-2.5"
    :aria-label="label && !copied ? `Copy ${label}` : undefined"
    :title="copied ? 'Copied to the clipboard' : 'Copy it to the clipboard'"
    @click="copy"
  >
    <CheckIcon v-if="copied" aria-hidden="true" />
    <CopyIcon v-else aria-hidden="true" />
    {{ copied ? 'Copied' : 'Copy' }}
  </Button>
</template>
