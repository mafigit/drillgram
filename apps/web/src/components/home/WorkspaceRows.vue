<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { StarIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { showError } from '../../composables/useErrors'
import { useWorkspaces } from '../../composables/useWorkspaces'
import { failureText } from '../../lib/api'
import type { WorkspaceInfo } from '../../lib/api'
import { isYours, openedSaid } from '../../lib/homeLists'

// A list of workspaces on Home (J131): a row each, or a card in a grid. The name opens the
// workspace; the row says when it was opened last and, with a server, whose it is; the star makes
// it a favourite, at the press.
const props = defineProps<{
  /** What the list is called: "Recently opened", "Favourites", "All workspaces", "Results". */
  label: string
  workspaces: readonly WorkspaceInfo[]
  layout?: 'list' | 'grid'
  /** The time the dates are said from. */
  now: number
}>()

const { starring, star } = useWorkspaces()

async function toggle(workspace: WorkspaceInfo) {
  try {
    await star(workspace.id, !workspace.starred)
  } catch (failure) {
    showError(`"${workspace.name}" could not be ${workspace.starred ? 'unstarred' : 'starred'}. ${failureText(failure)}`)
  }
}

const said = (workspace: WorkspaceInfo) => openedSaid(workspace.openedAt, props.now)
const fullDate = (at: string | null) => (at === null ? undefined : new Date(at).toLocaleString())
const ownerOf = (workspace: WorkspaceInfo) => (isYours(workspace) ? 'You' : workspace.owner)
/** The canvas's dotted ground, on the card of a grid: a workspace is a canvas. */
const ground = { backgroundColor: 'var(--canvas)', backgroundImage: 'radial-gradient(var(--canvas-dot) 1px, transparent 1px)', backgroundSize: '12px 12px' }
</script>

<template>
  <ul
    :aria-label="label"
    :class="
      layout === 'grid'
        ? 'grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3'
        : 'bg-card divide-border divide-y overflow-hidden rounded-xl border'
    "
  >
    <li
      v-for="workspace in workspaces"
      :key="workspace.id"
      class="group/row relative flex min-w-0"
      :class="
        layout === 'grid'
          ? 'bg-card hover:border-foreground/25 flex-col overflow-hidden rounded-xl border transition-colors'
          : 'hover:bg-muted/60 items-center gap-3 px-3 py-2.5 transition-colors'
      "
    >
      <div v-if="layout === 'grid'" class="border-b h-20" :style="ground" aria-hidden="true" />
      <div class="flex min-w-0 flex-1 items-center gap-3" :class="layout === 'grid' ? 'p-3' : ''">
        <div class="min-w-0 flex-1">
          <!-- The whole row opens it: the link reaches over it, under the star. -->
          <RouterLink
            :to="`/w/${workspace.id}`"
            class="focus-visible:ring-ring/50 block truncate rounded-sm text-sm font-medium outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-3"
          >{{ workspace.name }}</RouterLink>
          <p class="text-muted-foreground truncate text-xs">
            <span :title="fullDate(workspace.openedAt)">{{ said(workspace) }}</span>
            <template v-if="workspace.owner !== undefined">
              <span aria-hidden="true"> · </span>
              <span class="sr-only">Owner: </span>{{ ownerOf(workspace) }}
            </template>
          </p>
        </div>
        <!-- Pressed at once; busy while the server takes it, and a second press waits for that. -->
        <Button
          variant="ghost"
          size="icon-sm"
          class="relative z-10"
          :class="workspace.starred ? 'text-foreground' : 'text-muted-foreground'"
          :aria-label="`Star ${workspace.name}`"
          :title="workspace.starred ? 'A favourite: press to take it out of Favourites' : 'Star it: it is then in Favourites'"
          :aria-pressed="workspace.starred"
          :aria-busy="starring.has(workspace.id)"
          :disabled="starring.has(workspace.id)"
          @click="toggle(workspace)"
        >
          <StarIcon :class="workspace.starred ? 'fill-current' : ''" aria-hidden="true" />
        </Button>
      </div>
    </li>
  </ul>
</template>
