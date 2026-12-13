<script setup lang="ts">
import { computed } from 'vue'
import { LoaderCircleIcon, PlusIcon } from '@lucide/vue'
import { EXAMPLES, EXAMPLE_GROUPS } from '@drillgram/model'
import type { Example, ExampleGroup } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { iconUrl } from '../composables/useTechIcons'
import { previewOfWorkspace } from '../lib/previews'
import type { Preview } from '../lib/previews'
import DiagramPreview from './home/DiagramPreview.vue'

// The catalogue of examples (J90): whole sets of diagrams to build on, for each kind of drawing
// the app knows. Which workspace an example goes into is the editor's to say (`add`).
const props = defineProps<{
  open: boolean
  /** Into the open workspace, which it fills (it is empty), or onto the open diagram, beside what is there. */
  here: boolean
  /** The example being added, while it is. */
  adding?: string
}>()
const emit = defineEmits<{ 'update:open': [open: boolean]; add: [id: string] }>()

interface Entry {
  example: Example
  views: string
  /** Some icons of its services, each once: what it is drawn with. */
  icons: string[]
  /** Its Overview, small (J162): what the diagram looks like before it is added. */
  preview?: Preview
}

/** An id for the heading of a group: "Google Cloud" has a space, which an id may not have. */
const headingId = (group: ExampleGroup) => `examples-${group.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

/** Built when the catalogue first opens: a few small workspaces, some milliseconds. */
let built: { group: ExampleGroup; entries: Entry[] }[] | undefined
/** The canvas's dotted ground, under an example's picture. */
const ground = { backgroundColor: 'var(--canvas)', backgroundImage: 'radial-gradient(var(--canvas-dot) 1px, transparent 1px)', backgroundSize: '12px 12px' }
const groups = computed(() => {
  if (!props.open && !built) return []
  built ??= EXAMPLE_GROUPS.map((group) => ({
    group,
    entries: EXAMPLES.filter((example) => example.group === group).map((example) => {
      const ws = example.build(example.edition)
      const icons = [...new Set(ws.model.objects.flatMap((object) => (object.shape === 'icon' ? (object.icons ?? []) : [])))]
      return { example, views: example.views(ws).join(', '), icons: icons.slice(0, 6), preview: previewOfWorkspace(ws) }
    }),
  }))
  return built
})
</script>

<template>
  <Dialog :open="open" @update:open="(shown: boolean) => !adding && emit('update:open', shown)">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-3xl" :aria-busy="adding !== undefined">
      <DialogHeader>
        <DialogTitle>Examples</DialogTitle>
        <DialogDescription>
          Whole sets of diagrams to build on.
          {{ here ? 'The one you add fills this workspace; Undo takes it back.' : 'The one you add comes onto this diagram, beside what is there; Undo takes it back.' }}
        </DialogDescription>
      </DialogHeader>
      <section v-for="{ group, entries } in groups" :key="group" :aria-labelledby="headingId(group)" class="grid gap-2">
        <h3 :id="headingId(group)" class="text-sm font-semibold">{{ group }}</h3>
        <div class="grid gap-2 sm:grid-cols-3">
          <article
            v-for="{ example, views, icons, preview } in entries"
            :key="example.id"
            :aria-labelledby="`example-${example.id}`"
            class="ring-foreground/10 flex flex-col gap-2 rounded-lg p-3 ring-1"
          >
            <div v-if="preview" class="-mx-3 -mt-3 mb-1 h-24 rounded-t-lg border-b px-3 py-2" :style="ground">
              <DiagramPreview :preview="preview" :label="`${example.name}: its Overview`" />
            </div>
            <h4 :id="`example-${example.id}`" class="font-medium">{{ example.name }}</h4>
            <div v-if="icons.length" class="flex flex-wrap gap-1" aria-hidden="true">
              <img v-for="icon in icons" :key="icon" :src="iconUrl(icon)" alt="" loading="lazy" class="size-6 rounded-sm bg-white object-contain p-px" />
            </div>
            <p class="text-muted-foreground text-xs">{{ example.about }}</p>
            <p class="text-muted-foreground text-xs">Views: {{ views }}</p>
            <Button
              variant="outline"
              size="sm"
              class="mt-auto self-start"
              :aria-label="`Add ${example.name}`"
              :aria-busy="adding === example.id"
              :disabled="adding !== undefined"
              @click="emit('add', example.id)"
            >
              <LoaderCircleIcon v-if="adding === example.id" class="animate-spin" aria-hidden="true" />
              <PlusIcon v-else aria-hidden="true" />
              Add
            </Button>
          </article>
        </div>
      </section>
    </DialogContent>
  </Dialog>
</template>
