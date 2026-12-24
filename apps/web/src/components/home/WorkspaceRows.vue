<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { CopyIcon, EllipsisIcon, FolderInputIcon, GraduationCapIcon, LoaderCircleIcon, PencilIcon, StarIcon, Trash2Icon } from '@lucide/vue'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { showError } from '../../composables/useErrors'
import { showNotice } from '../../composables/useNotice'
import { useWorkspaces } from '../../composables/useWorkspaces'
import { failureText } from '../../lib/api'
import type { WorkspaceInfo } from '../../lib/api'
import { isYours, openedSaid } from '../../lib/homeLists'
import { keepPreview, previewOf } from '../../lib/previews'
import { bookmarkOfWorkspace, courseGoesWith, placeSaid } from '../../tutorials/bookmark'
import { courseNamed } from '../../tutorials/catalogue'
import DiagramPreview from './DiagramPreview.vue'

// A list of workspaces on Home (J132): a row each, or a card in a grid. The name opens the
// workspace; the row says when it was opened last and, with a server, whose it is; the star makes
// it a favourite, at the press. With a server, Browse shows the space of each (J133) and lets the
// owner of one move it into a space.
const props = defineProps<{
  /** What the list is called: "Recent", "Favourites", "All workspaces", "Results". */
  label: string
  workspaces: readonly WorkspaceInfo[]
  layout?: 'list' | 'grid'
  /** The time the dates are said from. */
  now: number
  /** Show the space each workspace is in (J133): a column of the list, a line of the grid. */
  spaces?: boolean
  /** Offer "Move to space…" on the rows of workspaces the user owns (J133). */
  movable?: boolean
}>()
const emit = defineEmits<{ move: [workspace: WorkspaceInfo] }>()

const { starring, star, rename, removeSoon, duplicate } = useWorkspaces()
const router = useRouter()

async function toggle(workspace: WorkspaceInfo) {
  try {
    await star(workspace.id, !workspace.starred)
  } catch (failure) {
    showError(`"${workspace.name}" could not be ${workspace.starred ? 'unstarred' : 'starred'}. ${failureText(failure)}`)
  }
}

/**
 * When it was opened last. One never opened with nothing in it, as the app makes a new user's
 * first, says what it is for, not that it waits (J164): the user never made it.
 */
const said = (workspace: WorkspaceInfo) => (workspace.openedAt === null && workspace.head === 0 ? 'Ready for your first diagram' : openedSaid(workspace.openedAt, props.now))
const fullDate = (at: string | null) => (at === null ? undefined : new Date(at).toLocaleString())
const ownerOf = (workspace: WorkspaceInfo) => (isYours(workspace) ? 'You' : workspace.owner)
/** A workspace a course made: the row says so, and where the learner is when the lesson is in it (J159). */
function courseOf(workspace: WorkspaceInfo): string | undefined {
  const kept = bookmarkOfWorkspace(workspace.id)
  const course = kept && courseNamed(kept.course)
  if (!kept || !course) return undefined
  const place = kept.workspace === workspace.id ? placeSaid(kept) : undefined
  return place ? `Course · ${place}` : 'Course'
}

// A row's menu (J161): rename, duplicate and delete it without opening it. Its owner renames and
// deletes it; a copy is anybody's who may read it.
const owner = (workspace: WorkspaceInfo) => workspace.role === 'owner'
/** The workspace a dialog asks about, and which. */
const asked = ref<{ what: 'rename' | 'delete'; workspace: WorkspaceInfo }>()
const name = ref('')
const working = ref(false)
/** The workspace being copied: its menu's button spins. */
const copying = ref<string>()
function ask(what: 'rename' | 'delete', workspace: WorkspaceInfo) {
  name.value = workspace.name
  asked.value = { what, workspace }
}
const shown = computed({ get: () => asked.value !== undefined, set: (now) => now || working.value || (asked.value = undefined) })
async function act(work: () => Promise<unknown>) {
  if (working.value) return
  working.value = true
  try {
    await work()
    asked.value = undefined
  } catch (failure) {
    showError(failureText(failure))
  } finally {
    working.value = false
  }
}
const giveName = () => act(() => rename(asked.value!.workspace.id, name.value.trim()))
/**
 * Delete: gone from the list at once, with Undo on a note while it stands; deleted for good when
 * the note goes (J165). A delete that failed then is said, and the workspace is back.
 */
const takeAway = () =>
  act(async () => {
    const { name: was, id } = asked.value!.workspace
    const { undo, gone } = removeSoon(id)
    showNotice(`Deleted "${was}".`, { label: 'Undo', run: undo }, gone)
    gone.catch((failure: unknown) => showError(`"${was}" could not be deleted. ${failureText(failure)}`))
  })
/** A copy says it was made, and shows the diagram it has, as the one it copies does (J165). */
async function copy(workspace: WorkspaceInfo) {
  if (copying.value) return
  copying.value = workspace.id
  try {
    const made = await duplicate(workspace.id)
    keepPreview(made.id, previewOf(workspace.id))
    showNotice(`Copied as "${made.name}".`, { label: 'Open', run: () => router.push(`/w/${made.id}`) })
  } catch (failure) {
    showError(`"${workspace.name}" could not be copied. ${failureText(failure)}`)
  } finally {
    copying.value = undefined
  }
}
const ITEM = 'data-highlighted:bg-accent flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none'

/** The canvas's dotted ground, on the card of a grid: a workspace is a canvas. */
const ground = { backgroundColor: 'var(--canvas)', backgroundImage: 'radial-gradient(var(--canvas-dot) 1px, transparent 1px)', backgroundSize: '12px 12px' }
</script>

<template>
  <ul
    :aria-label="label"
    :class="
      layout === 'grid'
        ? 'grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3'
        : 'bg-card overflow-hidden rounded-xl border'
    "
  >
    <li
      v-for="workspace in workspaces"
      :key="workspace.id"
      class="group/row relative flex min-w-0"
      :class="
        layout === 'grid'
          ? 'bg-card hover:border-foreground/25 flex-col overflow-hidden rounded-xl border transition-colors'
          : 'hover:bg-muted/60 items-center gap-3 border-b px-3 py-2.5 transition-colors last:border-b-0'
      "
    >
      <!-- Its Overview as this browser last saw it (J160); a workspace never opened here, the canvas alone. -->
      <div v-if="layout === 'grid'" class="h-20 border-b px-3 py-2" :style="ground">
        <DiagramPreview v-if="previewOf(workspace.id)" :preview="previewOf(workspace.id)!" :label="`${workspace.name}: its Overview`" />
      </div>
      <div class="flex min-w-0 flex-1 items-center gap-3" :class="layout === 'grid' ? 'p-3' : ''">
        <div class="min-w-0 flex-1">
          <!-- The whole row opens it: the link reaches over it, under the star. -->
          <RouterLink
            :to="`/w/${workspace.id}`"
            class="focus-visible:ring-ring/50 block truncate rounded-sm text-sm font-medium outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-3"
          >{{ workspace.name }}</RouterLink>
          <p class="text-muted-foreground truncate text-xs">
            <template v-if="courseOf(workspace)">
              <GraduationCapIcon class="mb-px inline size-3" aria-hidden="true" />
              {{ courseOf(workspace) }}<span aria-hidden="true"> · </span>
            </template>
            <span :title="fullDate(workspace.openedAt)">{{ said(workspace) }}</span>
            <template v-if="workspace.owner !== undefined">
              <span aria-hidden="true"> · </span>
              <span class="sr-only">Owner: </span>{{ ownerOf(workspace) }}
            </template>
            <template v-if="spaces && layout === 'grid' && workspace.space">
              <span aria-hidden="true"> · </span>
              <span class="sr-only">Space: </span>{{ workspace.space.name }}
            </template>
          </p>
        </div>
        <!-- The space's column: the same width in every row, empty for a workspace in none. -->
        <p v-if="spaces && layout !== 'grid'" class="text-muted-foreground w-36 shrink-0 truncate text-xs max-sm:w-20" :title="workspace.space?.name">
          <template v-if="workspace.space"><span class="sr-only">Space: </span>{{ workspace.space.name }}</template>
        </p>
        <Button
          v-if="movable && isYours(workspace)"
          variant="ghost"
          size="icon-sm"
          class="text-muted-foreground relative z-10"
          :aria-label="`Move ${workspace.name} to a space`"
          title="Move to space…"
          @click="emit('move', workspace)"
        >
          <FolderInputIcon aria-hidden="true" />
        </Button>
        <!-- Not one's own: the room of the button, so that the column of the space stays in line. -->
        <span v-else-if="movable" class="size-7 shrink-0" aria-hidden="true" />
        <!-- Pressed at once; busy while the server takes it, and a second press waits for that. -->
        <!-- A finger's size on a touch screen (J167). -->
        <Button
          variant="ghost"
          size="icon-sm"
          class="relative z-10 pointer-coarse:size-11"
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
        <DropdownMenuRoot :modal="false">
          <DropdownMenuTrigger as-child>
            <Button
              variant="ghost"
              size="icon-sm"
              class="text-muted-foreground relative z-10 pointer-coarse:size-11"
              :aria-label="`More for ${workspace.name}`"
              title="Rename, duplicate or delete it"
              :aria-busy="copying === workspace.id"
            >
              <LoaderCircleIcon v-if="copying === workspace.id" class="animate-spin" aria-hidden="true" />
              <EllipsisIcon v-else aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="4" class="bg-popover text-popover-foreground ring-foreground/10 z-50 min-w-44 rounded-lg p-1 text-sm shadow-md ring-1">
              <DropdownMenuItem v-if="owner(workspace)" :class="ITEM" @select="ask('rename', workspace)">
                <PencilIcon class="size-4" aria-hidden="true" />
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem :class="ITEM" :disabled="copying !== undefined" @select="copy(workspace)">
                <CopyIcon class="size-4" aria-hidden="true" />
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuItem v-if="owner(workspace)" :class="[ITEM, 'text-destructive']" @select="ask('delete', workspace)">
                <Trash2Icon class="size-4" aria-hidden="true" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </div>
    </li>
  </ul>

  <Dialog v-model:open="shown">
    <DialogContent v-if="asked?.what === 'rename'" class="sm:max-w-md">
      <form class="contents" :aria-busy="working" @submit.prevent="giveName">
        <DialogHeader>
          <DialogTitle>Rename the workspace</DialogTitle>
          <DialogDescription>Its diagrams stay as they are.</DialogDescription>
        </DialogHeader>
        <label class="flex flex-col gap-1.5 text-sm font-medium">
          Name
          <Input v-model="name" v-focus autocomplete="off" required maxlength="200" class="h-9 font-normal" />
        </label>
        <DialogFooter>
          <Button type="button" variant="ghost" @click="shown = false">Cancel</Button>
          <Button type="submit" :disabled="working || name.trim() === ''" :aria-busy="working">
            <LoaderCircleIcon v-if="working" class="animate-spin" aria-hidden="true" />
            Rename
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
    <DialogContent v-else-if="asked?.what === 'delete'" class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Delete the workspace?</DialogTitle>
        <DialogDescription>
          "{{ asked.workspace.name }}" goes with every diagram, object and connection in it, and its change log, for everybody it is
          shared with. Undo, on the note that says it went, brings it back for a few seconds.
          <template v-if="courseGoesWith(asked.workspace.id)">{{ courseGoesWith(asked.workspace.id) }}</template>
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" @click="shown = false">Cancel</Button>
        <Button variant="destructive" :disabled="working" :aria-busy="working" @click="takeAway">
          <LoaderCircleIcon v-if="working" class="animate-spin" aria-hidden="true" />
          Delete workspace
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
