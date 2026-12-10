<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { LoaderCircleIcon, PencilIcon, PlusIcon, Trash2Icon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import MemberList from '../MemberList.vue'
import NewWorkspaceDialog from '../home/NewWorkspaceDialog.vue'
import WorkspaceRows from '../home/WorkspaceRows.vue'
import SpaceNameDialog from './SpaceNameDialog.vue'
import { useBusy } from '../../composables/useBusy'
import { showError } from '../../composables/useErrors'
import { useSpaces } from '../../composables/useSpaces'
import { useWorkspaces } from '../../composables/useWorkspaces'
import { api, ApiError, failureText } from '../../lib/api'
import type { SpaceInfo, WorkspaceInfo } from '../../lib/api'
import { inSpace, SORTS, sorted } from '../../lib/homeLists'
import type { Sort } from '../../lib/homeLists'

// A space's page (J133): its workspaces, as Browse lists them, and its members. An editor or
// owner of it makes a workspace there; its owner adds and takes out members, gives them another
// role, renames the space and deletes it, which leaves its workspaces in no space.
const props = defineProps<{ id: string; workspaces: readonly WorkspaceInfo[]; now: number }>()
const emit = defineEmits<{ move: [workspace: WorkspaceInfo] }>()
const router = useRouter()
const { rename, remove } = useSpaces()
const { load: loadWorkspaces } = useWorkspaces()

const space = ref<SpaceInfo>()
/** The space is asked for: its page says so until it answers. */
const loading = ref(false)
async function read() {
  loading.value = true
  try {
    space.value = await api.get<SpaceInfo>(`/spaces/${props.id}`)
  } catch (failure) {
    if (failure instanceof ApiError && failure.status === 404) {
      showError('There is no such space, or you are no member of it.')
      await router.replace('/')
    } else showError(failureText(failure))
  } finally {
    loading.value = false
  }
}
watch(
  () => props.id,
  () => {
    space.value = undefined
    void read()
  },
  { immediate: true },
)

const owner = computed(() => space.value?.role === 'owner')
const adds = computed(() => space.value !== undefined && space.value.role !== 'viewer')
const sort = ref<Sort>('opened')
const listed = computed(() => sorted(inSpace(props.workspaces, { space: props.id }), sort.value))

/** A member changed: one's own role may be another one now, and the workspaces one may open. */
async function membersChanged() {
  await read()
  await loadWorkspaces().catch(() => {})
}

const naming = ref(false)
const renaming = ref(false)
async function giveName(name: string) {
  space.value = await rename(props.id, name)
  // The rows name the space too.
  await loadWorkspaces().catch(() => {})
}

const deleting = ref(false)
const { busy, run } = useBusy()
const staying = computed(() => {
  const count = listed.value.length
  if (count === 0) return 'It has no workspaces.'
  return `Its ${count} ${count === 1 ? 'workspace stays' : 'workspaces stay'}, with everything in them and their own members, in no space.`
})
const takeAway = () =>
  run(async () => {
    try {
      await remove(props.id)
      deleting.value = false
      await loadWorkspaces().catch(() => {})
      await router.replace('/')
    } catch (failure) {
      showError(failureText(failure))
    }
  })

const ROLE_SAID = { owner: 'You own this space.', editor: 'You are an editor of this space.', viewer: 'You are a viewer of this space.' } as const
const selectClass =
  'border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 h-8 rounded-lg border bg-transparent px-2 text-sm outline-none focus-visible:ring-3'
</script>

<template>
  <div class="flex flex-col gap-6" :aria-busy="loading">
    <p v-if="!space" role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
      <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
      Loading the space
    </p>
    <template v-else>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 class="truncate text-xl font-semibold tracking-tight">{{ space.name }}</h2>
          <p class="text-muted-foreground text-sm">{{ ROLE_SAID[space.role] }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <Button v-if="adds" :aria-label="`New workspace in ${space.name}`" @click="naming = true">
            <PlusIcon aria-hidden="true" />
            New workspace
          </Button>
          <template v-if="owner">
            <Button variant="outline" aria-label="Rename space" title="Rename the space" @click="renaming = true">
              <PencilIcon aria-hidden="true" />
              Rename
            </Button>
            <Button variant="outline" class="text-destructive" aria-label="Delete space" title="Delete the space; its workspaces stay" @click="deleting = true">
              <Trash2Icon aria-hidden="true" />
              Delete
            </Button>
          </template>
        </div>
      </div>

      <section aria-labelledby="space-workspaces" class="flex flex-col gap-2.5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h3 id="space-workspaces" class="text-sm font-semibold">Workspaces</h3>
          <label class="text-muted-foreground flex items-center gap-2 text-sm">
            Sort by
            <select v-model="sort" :class="selectClass" class="text-foreground">
              <option v-for="known in SORTS" :key="known.id" :value="known.id">{{ known.name }}</option>
            </select>
          </label>
        </div>
        <WorkspaceRows v-if="listed.length" :label="`Workspaces in ${space.name}`" :workspaces="listed" :now="now" movable @move="(workspace) => emit('move', workspace)" />
        <p v-else class="text-muted-foreground text-sm">
          No workspaces in this space yet.
          {{ adds ? 'Make one here, or move one in with "Move to space…" on a row of Browse.' : 'Its editors and owners add them.' }}
        </p>
      </section>

      <section aria-labelledby="space-members" class="flex max-w-xl flex-col gap-2.5">
        <h3 id="space-members" class="text-sm font-semibold">Members</h3>
        <p class="text-muted-foreground text-sm leading-snug">
          Each may open every workspace in this space with their role here: an owner manages it, an editor changes it, a viewer looks. A
          workspace's own members keep their role there when it is more.
        </p>
        <MemberList :key="id" :path="`/spaces/${id}`" noun="space" :owner="owner" @changed="membersChanged" />
      </section>
    </template>

    <NewWorkspaceDialog v-if="space" v-model:open="naming" :space="space" />
    <SpaceNameDialog v-if="space" v-model:open="renaming" :current="space.name" :save="giveName" />
    <Dialog :open="deleting" @update:open="(shown) => busy || (deleting = shown)">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete the space?</DialogTitle>
          <DialogDescription>
            "{{ space?.name }}" goes, with its list of members. {{ staying }} Its members keep only what a workspace gives them as a member of
            its own.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" @click="deleting = false">Cancel</Button>
          <Button variant="destructive" :disabled="busy" :aria-busy="busy" @click="takeAway">
            <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
            Delete space
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
