<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { EyeOffIcon, FocusIcon, LayersIcon, PencilIcon, Trash2Icon, XIcon } from '@lucide/vue'
import type { LineColour } from '@drillgram/model'
import { Button } from '@/components/ui/button'

// Tags and perspectives (J12): the groups of tags of the workspace, each tag with how many boxes
// carry it. "Focus" shows only the boxes with a tag, "Hide" hides them, "Perspective" puts each
// card's tag of a group on it as a badge: the reader's settings of this browser (useTagLens), no
// change of the workspace. Renaming and deleting tags and groups are changes of the workspace.

export interface ShownTagGroup {
  id: string
  name: string
  tags: { id: string; name: string; boxes: number; colour: LineColour }[]
}

const props = defineProps<{
  groups: readonly ShownTagGroup[]
  focus: readonly string[]
  hidden: readonly string[]
  perspective?: string
  /** Looked at, not changed (J66): the reader's settings stay, nothing is renamed or deleted. */
  locked: boolean
}>()
const emit = defineEmits<{
  focus: [tag: string]
  hide: [tag: string]
  perspective: [group: string]
  clear: []
  renameTag: [tag: string, name: string]
  removeTag: [tag: string]
  renameGroup: [group: string, name: string]
  removeGroup: [group: string]
  close: []
}>()

/** The name being typed for a tag or a group. */
const renaming = ref<{ kind: 'tag' | 'group'; id: string; name: string }>()
const field = ref<HTMLInputElement[]>()

async function startRenaming(kind: 'tag' | 'group', id: string, name: string) {
  renaming.value = { kind, id, name }
  await nextTick()
  field.value?.[0]?.select()
}

function commit() {
  const done = renaming.value
  renaming.value = undefined
  if (!done || done.name.trim() === '') return
  if (done.kind === 'tag') emit('renameTag', done.id, done.name)
  else emit('renameGroup', done.id, done.name)
}

const counted = (boxes: number) => (boxes === 1 ? '1 box' : `${boxes} boxes`)
const active = () => props.focus.length > 0 || props.hidden.length > 0 || props.perspective !== undefined
</script>

<template>
  <aside aria-label="Tags and perspectives" class="bg-popover/90 flex w-80 flex-col gap-3 rounded-2xl border p-3 text-sm shadow-lg backdrop-blur">
    <div class="flex items-center gap-2">
      <h3 class="min-w-0 flex-1 font-semibold">Tags and perspectives</h3>
      <Button v-if="active()" variant="ghost" size="sm" class="h-6 px-2 text-xs" title="Leave every focus, hidden tag and perspective" @click="emit('clear')">
        Show all
      </Button>
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Close" title="Close" @click="emit('close')">
        <XIcon aria-hidden="true" />
      </Button>
    </div>
    <p v-if="groups.length === 0" class="text-muted-foreground">No tags yet. Give a box one with "Tags" on its card.</p>
    <section v-for="group in groups" :key="group.id" :aria-label="group.name" class="flex flex-col gap-1">
      <div class="flex items-center gap-1">
        <input
          v-if="renaming?.kind === 'group' && renaming.id === group.id"
          ref="field"
          v-model="renaming.name"
          aria-label="Tag group name"
          class="form-select h-7! min-w-0 flex-1"
          @keydown.enter.prevent="commit"
          @keydown.escape.stop.prevent="renaming = undefined"
          @blur="commit"
        />
        <h4 v-else class="min-w-0 flex-1 truncate font-medium">{{ group.name }}</h4>
        <Button
          variant="ghost"
          size="sm"
          class="h-6 gap-1 px-1.5 text-xs"
          :class="{ 'bg-accent': perspective === group.id }"
          :aria-label="`Perspective ${group.name}`"
          :aria-pressed="perspective === group.id"
          :title="`Perspective: show every card's tag of ${group.name}, fade the cards without one`"
          @click="emit('perspective', group.id)"
        >
          <LayersIcon aria-hidden="true" />
          Perspective
        </Button>
        <template v-if="!locked">
          <Button variant="ghost" size="icon-xs" class="text-muted-foreground" :aria-label="`Rename the tag group ${group.name}`" title="Rename" @click="startRenaming('group', group.id, group.name)">
            <PencilIcon aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon-xs" class="text-muted-foreground" :aria-label="`Delete the tag group ${group.name}`" title="Delete the group and its tags" @click="emit('removeGroup', group.id)">
            <Trash2Icon aria-hidden="true" />
          </Button>
        </template>
      </div>
      <ul v-if="group.tags.length > 0" :aria-label="`Tags of ${group.name}`" class="flex flex-col gap-0.5">
        <li v-for="tag in group.tags" :key="tag.id" :aria-label="tag.name" class="flex items-center gap-1.5 pl-1">
          <span
            class="size-2.5 shrink-0 rounded-full"
            :class="{ 'opacity-30': perspective !== group.id }"
            :style="{ background: `var(--line-${tag.colour})` }"
            aria-hidden="true"
          />
          <input
            v-if="renaming?.kind === 'tag' && renaming.id === tag.id"
            ref="field"
            v-model="renaming.name"
            aria-label="Tag name"
            class="form-select h-7! min-w-0 flex-1"
            @keydown.enter.prevent="commit"
            @keydown.escape.stop.prevent="renaming = undefined"
            @blur="commit"
          />
          <span v-else class="min-w-0 flex-1 truncate">{{ tag.name }}</span>
          <span class="text-muted-foreground shrink-0 text-xs">{{ counted(tag.boxes) }}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            :class="focus.includes(tag.id) ? 'bg-accent' : 'text-muted-foreground'"
            :aria-label="`Focus ${tag.name}`"
            :aria-pressed="focus.includes(tag.id)"
            :title="`Focus: show only the boxes tagged ${tag.name}`"
            @click="emit('focus', tag.id)"
          >
            <FocusIcon aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            :class="hidden.includes(tag.id) ? 'bg-accent' : 'text-muted-foreground'"
            :aria-label="`Hide ${tag.name}`"
            :aria-pressed="hidden.includes(tag.id)"
            :title="`Hide the boxes tagged ${tag.name}`"
            @click="emit('hide', tag.id)"
          >
            <EyeOffIcon aria-hidden="true" />
          </Button>
          <template v-if="!locked">
            <Button variant="ghost" size="icon-xs" class="text-muted-foreground" :aria-label="`Rename the tag ${tag.name}`" title="Rename" @click="startRenaming('tag', tag.id, tag.name)">
              <PencilIcon aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon-xs" class="text-muted-foreground" :aria-label="`Delete the tag ${tag.name}`" title="Delete the tag, from every box" @click="emit('removeTag', tag.id)">
              <Trash2Icon aria-hidden="true" />
            </Button>
          </template>
        </li>
      </ul>
      <p v-else class="text-muted-foreground pl-1 text-xs">No tags left in this group.</p>
    </section>
  </aside>
</template>
