<script setup lang="ts">
import { EyeOffIcon, LightbulbIcon, PencilIcon, TriangleAlertIcon, XIcon } from '@lucide/vue'
import type { Hint, WorkspaceEvent } from '@drillgram/model'
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { hintsMenu } from '../session/hintMenu'

// The hints of the workspace (J87): what breaks a rule of the notation its shapes come from, one
// line each, with the reason. Soft: a hint refuses nothing. A press on one opens its view with its
// card or line; its pencil opens the card's form or the line's too, to put it right; "Ignore here" takes it away for that element, and each rule set the workspace
// uses can be switched off and on. Both are changes of the workspace.
const props = defineProps<{
  hints: readonly Hint[]
  /** The rule sets the workspace uses, and whether each is on. */
  ruleSets: readonly { id: string; name: string; on: boolean }[]
  /** Looked at, not changed (J66): nothing to ignore or switch. */
  locked: boolean
}>()
const emit = defineEmits<{ go: [hint: Hint]; edit: [hint: Hint]; change: [event: WorkspaceEvent]; close: [] }>()
const menu = computed(() => hintsMenu(props.hints, props.ruleSets, props.locked))
</script>

<template>
  <aside aria-label="Hints" class="bg-popover/90 flex w-80 flex-col gap-2 rounded-2xl border p-3 text-sm shadow-lg backdrop-blur">
    <h3 class="flex items-baseline justify-between font-semibold">
      {{ menu.title }}
      <span class="text-muted-foreground ml-auto text-xs font-normal">{{ menu.count }}</span>
      <!-- Its own way out: on a phone the panel lies over the count that opened it, and a finger has no Escape (#57). -->
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground ml-2 self-center" aria-label="Close" title="Close" @click="emit('close')">
        <XIcon aria-hidden="true" />
      </Button>
    </h3>
    <!-- The workspace's settings: each rule set it uses, on or off. -->
    <div class="flex flex-wrap gap-x-4 gap-y-1">
      <button
        v-for="set in menu.ruleSets"
        :key="set.id"
        type="button"
        role="switch"
        :aria-checked="set.on"
        :disabled="!set.event"
        class="text-muted-foreground hover:text-foreground flex items-center gap-2 text-xs disabled:opacity-60"
        :title="set.about"
        @click="set.event && emit('change', set.event)"
      >
        <span class="hint-switch" :class="{ 'is-on': set.on }" aria-hidden="true"><span /></span>
        {{ set.says }}
      </button>
    </div>
    <ul v-if="menu.hints.length > 0" aria-label="Hints found" class="-mx-1 flex flex-col gap-0.5">
      <!-- One rule can say two things of one element (UML: two multiplicities of a class): the message too. -->
      <li v-for="hint in menu.hints" :key="`${hint.rule} ${hint.element.kind} ${hint.element.id} ${hint.view ?? ''} ${hint.message}`" class="flex items-start gap-1">
        <button
          type="button"
          class="hover:bg-accent flex min-w-0 flex-1 items-start gap-2 rounded-md px-1 py-1 text-left leading-snug"
          :title="hint.go"
          @click="emit('go', hint)"
        >
          <TriangleAlertIcon v-if="hint.severity === 'warning'" class="hint-icon mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <LightbulbIcon v-else class="hint-icon mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{{ hint.message }}</span>
        </button>
        <Button
          v-if="hint.edit"
          variant="ghost"
          size="icon-xs"
          class="text-muted-foreground mt-0.5 shrink-0"
          :aria-label="hint.edit.says"
          :title="hint.edit.about"
          @click="emit('edit', hint)"
        >
          <PencilIcon aria-hidden="true" />
        </Button>
        <Button
          v-if="hint.ignore"
          variant="ghost"
          size="icon-xs"
          class="text-muted-foreground mt-0.5 shrink-0"
          :aria-label="hint.ignore.says"
          :title="hint.ignore.about"
          @click="emit('change', hint.ignore.event)"
        >
          <EyeOffIcon aria-hidden="true" />
        </Button>
      </li>
    </ul>
    <p v-else class="text-muted-foreground text-xs">{{ menu.none }}</p>
  </aside>
</template>
