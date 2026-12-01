<script setup lang="ts">
import { computed, ref } from 'vue'
import { XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'

// The tags of one box (J12), from "Tags" on its card: those it has, each to take off, and a tag
// to give it by the names of its group and itself, offered from those there are and made when
// they are new. A box has one tag of a group: another one of the same group takes its place.
const props = defineProps<{
  name: string
  /** Its tags, each with its group. */
  tags: readonly { id: string; name: string; group: string }[]
  /** Every group of the workspace with the names of its tags, to offer. */
  groups: readonly { name: string; tags: readonly string[] }[]
}>()
const emit = defineEmits<{ add: [group: string, tag: string]; remove: [tag: string]; close: [] }>()

const group = ref('')
const tag = ref('')
const offeredTags = computed(() => props.groups.find((g) => g.name.toLowerCase() === group.value.trim().toLowerCase())?.tags ?? [])
const ready = computed(() => group.value.trim() !== '' && tag.value.trim() !== '')

// Enter adds at once: WebKit takes it for picking a suggestion of the list otherwise, and does not submit.
function add() {
  if (ready.value) emit('add', group.value, tag.value)
}

const vFocus = { mounted: (el: HTMLElement) => el.focus() }
</script>

<template>
  <form :aria-label="`Tags of ${name}`" class="flex w-72 flex-col gap-2 p-3 text-sm" @submit.prevent="add" @keydown.escape.stop.prevent="emit('close')">
    <div class="flex items-center gap-2">
      <h3 class="min-w-0 flex-1 truncate font-semibold">Tags of {{ name }}</h3>
      <Button type="button" variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Close" title="Close" @click="emit('close')">
        <XIcon aria-hidden="true" />
      </Button>
    </div>
    <ul v-if="tags.length > 0" aria-label="Its tags" class="flex flex-wrap gap-1">
      <li v-for="one in tags" :key="one.id" class="bg-muted flex items-center gap-1 rounded-full py-0.5 pr-0.5 pl-2 text-xs">
        <span class="text-muted-foreground">{{ one.group }}:</span> {{ one.name }}
        <button
          type="button"
          class="text-muted-foreground hover:text-foreground grid size-4 place-items-center rounded-full"
          :aria-label="`Remove tag ${one.name}`"
          :title="`Take ${one.name} off ${name}`"
          @click="emit('remove', one.id)"
        >
          <XIcon class="size-3" aria-hidden="true" />
        </button>
      </li>
    </ul>
    <p v-else class="text-muted-foreground text-xs">No tags yet.</p>
    <div class="flex gap-2">
      <input v-model="group" v-focus list="tag-groups" @keydown.enter.prevent="add" aria-label="Tag group" placeholder="Group, e.g. Ownership" autocomplete="off" class="form-select min-w-0 flex-1" />
      <input v-model="tag" list="tag-names" @keydown.enter.prevent="add" aria-label="Tag name" placeholder="Tag, e.g. Team A" autocomplete="off" class="form-select min-w-0 flex-1" />
    </div>
    <datalist id="tag-groups">
      <option v-for="one in groups" :key="one.name" :value="one.name" />
    </datalist>
    <datalist id="tag-names">
      <option v-for="one in offeredTags" :key="one" :value="one" />
    </datalist>
    <p class="text-muted-foreground text-xs">One tag of each group: another one of the same group takes its place.</p>
    <Button type="submit" size="sm" :disabled="!ready">Add tag</Button>
  </form>
</template>
