<script setup lang="ts">
import { ref } from 'vue'
import { FileUpIcon, LoaderCircleIcon, PlusIcon, RefreshCwIcon, XIcon } from '@lucide/vue'
import type { DriftEntry } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

// "Compare with Docker Compose" on a box (J100): what differs between a Compose file and the
// containers of the box, in three lists. A press on an entry selects its container; "Add" and
// "Update" fix one entry each, as one change. The lists follow the model: an undo brings an entry back.
const props = defineProps<{
  name: string
  /** What differs, once a file was compared; none before. */
  entries?: DriftEntry[]
  /** What is wrong with the file, at its line. */
  problem?: string
  locked?: boolean
  /** What compares them is on its way: the button spins. */
  working?: boolean
}>()
const emit = defineEmits<{ compare: [text: string]; select: [box: string]; add: [entry: DriftEntry & { kind: 'missing' }]; update: [entry: DriftEntry & { kind: 'differing' }]; close: [] }>()

const text = ref('')

async function openFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) text.value = await file.text()
}

const missing = () => (props.entries ?? []).filter((entry): entry is DriftEntry & { kind: 'missing' } => entry.kind === 'missing')
const differing = () => (props.entries ?? []).filter((entry): entry is DriftEntry & { kind: 'differing' } => entry.kind === 'differing')
const extra = () => (props.entries ?? []).filter((entry): entry is DriftEntry & { kind: 'extra' } => entry.kind === 'extra')
const entry = 'hover:bg-accent flex min-w-0 flex-1 flex-col items-start rounded-lg px-1.5 py-1 text-left'
</script>

<template>
  <section
    :aria-label="`Compare with Docker Compose: ${name}`"
    class="bg-popover/90 flex w-80 flex-col gap-3 rounded-2xl border p-3 text-sm shadow-lg backdrop-blur"
  >
    <div class="flex items-center gap-2">
      <h3 class="min-w-0 flex-1 truncate font-semibold">Compare with Docker Compose: {{ name }}</h3>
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
        :aria-invalid="problem !== undefined"
      />
      <p v-if="problem" role="alert" class="text-destructive text-xs">{{ problem }}</p>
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

    <template v-if="entries">
      <p v-if="entries.length === 0" class="text-muted-foreground px-1.5">The file and the model agree.</p>
      <section v-if="missing().length > 0" class="flex flex-col gap-1">
        <h4 class="text-muted-foreground text-xs font-medium">Not in the model</h4>
        <ul aria-label="Not in the model" class="flex flex-col gap-0.5">
          <li v-for="item in missing()" :key="item.service" class="flex items-center gap-1">
            <span class="flex min-w-0 flex-1 flex-col px-1.5 py-1">
              <span class="break-words">{{ item.service }}</span>
              <span v-if="item.technology" class="text-muted-foreground font-mono text-xs">{{ item.technology }}</span>
            </span>
            <Button v-if="!locked" variant="ghost" size="xs" :aria-label="`Add ${item.service}`" @click="emit('add', item)">
              <PlusIcon aria-hidden="true" />
              Add
            </Button>
          </li>
        </ul>
      </section>
      <section v-if="differing().length > 0" class="flex flex-col gap-1">
        <h4 class="text-muted-foreground text-xs font-medium">Different</h4>
        <ul aria-label="Different" class="flex flex-col gap-0.5">
          <li v-for="item in differing()" :key="item.box" class="flex items-center gap-1">
            <button type="button" :class="entry" @click="emit('select', item.box)">
              <span class="break-words">{{ item.name }}</span>
              <span class="text-muted-foreground text-xs">{{ item.model ?? 'nothing' }} in the model, {{ item.file ?? 'nothing' }} in the file</span>
            </button>
            <Button v-if="!locked" variant="ghost" size="xs" :aria-label="`Update ${item.name}`" @click="emit('update', item)">
              <RefreshCwIcon aria-hidden="true" />
              Update
            </Button>
          </li>
        </ul>
      </section>
      <section v-if="extra().length > 0" class="flex flex-col gap-1">
        <h4 class="text-muted-foreground text-xs font-medium">Not in the file</h4>
        <ul aria-label="Not in the file" class="flex flex-col gap-0.5">
          <li v-for="item in extra()" :key="item.box" class="flex">
            <button type="button" :class="entry" @click="emit('select', item.box)">
              <span class="break-words">{{ item.name }}</span>
              <span class="text-muted-foreground font-mono text-xs">{{ item.technology }}</span>
            </button>
          </li>
        </ul>
      </section>
    </template>
  </section>
</template>
