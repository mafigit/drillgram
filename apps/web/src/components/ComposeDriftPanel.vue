<script setup lang="ts">
import { ref } from 'vue'
import { FileUpIcon, LoaderCircleIcon, PlusIcon, RefreshCwIcon, XIcon } from '@lucide/vue'
import type { WorkspaceEvent } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { ComposeCompared } from '../session/composeCompared'

// "Compare with Docker Compose" on a box (J100): what differs between a Compose file and the
// containers of the box, in lists, as session/composeCompared.ts says it. A press on an entry selects its
// container; "Add" and "Update" fix one entry each, as one change. The lists follow the model: an undo
// brings an entry back.
defineProps<{
  shown: ComposeCompared
  /** What compares them is on its way: the button spins. */
  working?: boolean
}>()
const emit = defineEmits<{ compare: [text: string]; select: [view: string, card: string]; fix: [event: WorkspaceEvent]; close: [] }>()

const text = ref('')

async function openFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) text.value = await file.text()
}

</script>

<template>
  <section
    :aria-label="shown.title"
    class="bg-popover/90 flex w-80 flex-col gap-3 rounded-2xl border p-3 text-sm shadow-lg backdrop-blur"
  >
    <div class="flex items-center gap-2">
      <h3 class="min-w-0 flex-1 truncate font-semibold">{{ shown.title }}</h3>
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Close" title="Close" @click="emit('close')">
        <XIcon aria-hidden="true" />
      </Button>
    </div>
    <form class="grid gap-2" @submit.prevent="emit('compare', text)">
      <Textarea
        v-model="text"
        aria-label="Docker Compose"
        placeholder="services:&#10;  api:&#10;    image: acme/api:1.4"
        rows="5"
        class="max-h-40 overflow-y-auto font-mono text-xs"
        :aria-invalid="shown.problem !== undefined"
      />
      <p v-if="shown.problem" role="alert" class="text-destructive text-xs">{{ shown.problem }}</p>
      <div class="flex items-center justify-between gap-2">
        <label class="text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-1.5 text-xs">
          <FileUpIcon class="size-3.5" aria-hidden="true" />
          Open a file
          <input type="file" class="sr-only" accept=".yaml,.yml,.txt" @change="openFile" />
        </label>
        <Button type="submit" size="sm" :disabled="text.trim() === '' || working" :class="{ 'disabled:opacity-100': working }" :aria-busy="working">
          <LoaderCircleIcon v-if="working" class="animate-spin" aria-hidden="true" />
          Compare
        </Button>
      </div>
    </form>

    <p v-if="shown.none" class="text-muted-foreground px-1.5">{{ shown.none }}</p>
    <section v-for="list in shown.lists" :key="list.title" class="flex flex-col gap-1">
      <h4 class="text-muted-foreground text-xs font-medium">{{ list.title }}</h4>
      <ul :aria-label="list.title" class="flex flex-col gap-0.5">
        <li v-for="{ key, says, technology, about, shows, fix } in list.entries" :key="key" class="flex items-center gap-1">
          <component
            :is="shows ? 'button' : 'span'"
            :type="shows && 'button'"
            class="flex min-w-0 flex-1 flex-col px-1.5 py-1"
            :class="{ 'hover:bg-accent items-start rounded-lg text-left': shows }"
            @click="shows && emit('select', shows.view, shows.card)"
          >
            <span class="break-words">{{ says }}</span>
            <span v-if="technology" class="text-muted-foreground font-mono text-xs">{{ technology }}</span>
            <span v-if="about" class="text-muted-foreground text-xs">{{ about }}</span>
          </component>
          <Button v-if="fix" variant="ghost" size="xs" :aria-label="fix.about" @click="emit('fix', fix.event)">
            <component :is="fix.key === 'add' ? PlusIcon : RefreshCwIcon" aria-hidden="true" />
            {{ fix.says }}
          </Button>
        </li>
      </ul>
    </section>
  </section>
</template>
