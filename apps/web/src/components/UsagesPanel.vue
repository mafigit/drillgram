<script setup lang="ts">
import { ArrowLeftIcon, ArrowRightIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'

// "Where used" on a card (J88): where its box stands, what it is connected to (its parts too),
// the flows through it and where it is deployed. A press on an entry opens that view with the
// box (or the card that holds it) selected. Read-only, also in a locked workspace.

export interface ShownUsages {
  name: string
  views: { view: string; title: string; how?: string; card: string }[]
  connections: {
    id: string
    outgoing: boolean
    /** "Database: Reads from [SQL]" */
    text: string
    /** The part it is made at, when not the box itself. */
    part?: string
    view?: string
    card?: string
  }[]
  flows: { view: string; title: string; steps: number[]; card?: string }[]
  deployment: { node: string; name: string; view?: string; card: string }[]
}

defineProps<{ usages: ShownUsages }>()
const emit = defineEmits<{ go: [view: string, card: string | undefined]; close: [] }>()

const stepsText = (steps: number[]) => `${steps.length === 1 ? 'step' : 'steps'} ${steps.join(', ')}`
const entry = 'hover:bg-accent flex w-full flex-col items-start rounded-lg px-1.5 py-1 text-left'
</script>

<template>
  <section
    :aria-label="`Where used: ${usages.name}`"
    class="bg-popover/90 flex w-72 flex-col gap-3 rounded-2xl border p-3 text-sm shadow-lg backdrop-blur"
  >
    <div class="flex items-center gap-2">
      <!-- Not a second h2: the title of the diagram is the canvas's one. -->
      <h3 class="min-w-0 flex-1 truncate font-semibold">Where used: {{ usages.name }}</h3>
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Close" title="Close" @click="emit('close')">
        <XIcon aria-hidden="true" />
      </Button>
    </div>

    <section class="flex flex-col gap-1">
      <h4 class="text-muted-foreground text-xs font-medium">Views</h4>
      <ul v-if="usages.views.length > 0" aria-label="Views" class="flex flex-col gap-0.5">
        <li v-for="item in usages.views" :key="item.view">
          <button type="button" :class="entry" @click="emit('go', item.view, item.card)">
            <span class="break-words">{{ item.title }}</span>
            <span v-if="item.how" class="text-muted-foreground text-xs">{{ item.how }}</span>
          </button>
        </li>
      </ul>
      <p v-else class="text-muted-foreground px-1.5">On no view</p>
    </section>

    <section class="flex flex-col gap-1">
      <h4 class="text-muted-foreground text-xs font-medium">Connections</h4>
      <ul v-if="usages.connections.length > 0" aria-label="Connections" class="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
        <li v-for="item in usages.connections" :key="item.id">
          <component
            :is="item.view ? 'button' : 'div'"
            :type="item.view ? 'button' : undefined"
            :class="item.view ? entry : 'flex flex-col items-start px-1.5 py-1'"
            @click="item.view && emit('go', item.view, item.card)"
          >
            <span class="flex items-start gap-1.5 break-words">
              <ArrowRightIcon v-if="item.outgoing" class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <ArrowLeftIcon v-else class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span class="sr-only">{{ item.outgoing ? 'To' : 'From' }}</span>
              <span>{{ item.text }}</span>
            </span>
            <span v-if="item.part" class="text-muted-foreground pl-5 text-xs">at {{ item.part }}</span>
          </component>
        </li>
      </ul>
      <p v-else class="text-muted-foreground px-1.5">No connections</p>
    </section>

    <section class="flex flex-col gap-1">
      <h4 class="text-muted-foreground text-xs font-medium">Flows</h4>
      <ul v-if="usages.flows.length > 0" aria-label="Flows" class="flex flex-col gap-0.5">
        <li v-for="item in usages.flows" :key="item.view">
          <button type="button" :class="entry" @click="emit('go', item.view, item.card)">
            <span class="break-words">{{ item.title }}</span>
            <span class="text-muted-foreground text-xs">{{ stepsText(item.steps) }}</span>
          </button>
        </li>
      </ul>
      <p v-else class="text-muted-foreground px-1.5">In no flow</p>
    </section>

    <section class="flex flex-col gap-1">
      <h4 class="text-muted-foreground text-xs font-medium">Deployment</h4>
      <ul v-if="usages.deployment.length > 0" aria-label="Deployment" class="flex flex-col gap-0.5">
        <li v-for="item in usages.deployment" :key="item.node">
          <button v-if="item.view" type="button" :class="entry" @click="emit('go', item.view, item.card)">
            <span class="break-words">{{ item.name }}</span>
          </button>
          <span v-else class="px-1.5">{{ item.name }}</span>
        </li>
      </ul>
      <p v-else class="text-muted-foreground px-1.5">Deployed nowhere</p>
    </section>
  </section>
</template>
