<script setup lang="ts">
import { computed, ref } from 'vue'
import { LoaderCircleIcon, RefreshCwIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useWorkspaces } from '../composables/useWorkspaces'
import { useWorkspaceMenu } from '../composables/useWorkspaceMenu'

// Gather a landscape from the workspaces of the teams (J99), on the Overview: the people and
// software systems on their Overviews come in as linked boxes. The sources gathered before can be
// read again ("Update from sources"). Reading the workspaces takes a moment: the button spins.
// "From other workspaces" in File, Import opens it (`start`). With no other workspace it says what
// a landscape needs and offers to make one.
const props = defineProps<{
  /** The open workspace: it is no source of its own. */
  current: string
  /** The sources gathered before, with their names then. */
  sources: { workspace: string; name: string }[]
  /** Reads the workspaces and brings what they say in, as one change; throws with a reason in words. */
  gather: (chosen: { workspace: string; name: string }[], update: boolean) => Promise<void>
}>()

const { workspaces, load } = useWorkspaces()
const open = ref(false)
const chosen = ref<string[]>([])
const working = ref<'gather' | 'update'>()
const problem = ref<string>()

const others = computed(() => workspaces.value.filter((known) => known.id !== props.current))
const { askNew } = useWorkspaceMenu()
function makeOne() {
  open.value = false
  askNew()
}

async function start() {
  open.value = true
  problem.value = undefined
  chosen.value = []
  try {
    await load()
  } catch {
    problem.value = 'The list of workspaces could not be read. Try again in a moment.'
  }
}

async function run(update: boolean) {
  if (working.value) return
  const picked = update
    ? props.sources.map((source) => ({ workspace: source.workspace, name: others.value.find((known) => known.id === source.workspace)?.name ?? source.name }))
    : others.value.filter((known) => chosen.value.includes(known.id)).map((known) => ({ workspace: known.id, name: known.name }))
  if (picked.length === 0) return
  problem.value = undefined
  working.value = update ? 'update' : 'gather'
  try {
    await props.gather(picked, update)
    open.value = false
  } catch (error) {
    problem.value = error instanceof Error ? error.message : String(error)
  } finally {
    working.value = undefined
  }
}

defineExpose({ start })
</script>

<template>
  <Dialog :open="open" @update:open="(now: boolean) => !now && !working && (open = false)">
    <DialogContent class="sm:max-w-md" :aria-busy="working !== undefined">
      <DialogHeader>
        <DialogTitle>Import from other workspaces</DialogTitle>
        <DialogDescription>
          The people and software systems on the Overview of each workspace come here as linked boxes, with what connects them.
          Their names and descriptions stay theirs; Undo takes it back.
        </DialogDescription>
      </DialogHeader>
      <form class="grid gap-3" @submit.prevent="run(false)">
        <fieldset class="grid gap-1.5">
          <legend class="text-muted-foreground mb-1 text-xs font-medium">Workspaces</legend>
          <div v-if="others.length === 0" class="grid justify-items-start gap-2 text-sm">
            <p class="text-muted-foreground">
              There is no other workspace to gather from yet. Give each team a workspace of its own, its people and systems on its
              Overview; then gather them here.
            </p>
            <Button type="button" variant="outline" size="sm" @click="makeOne">New workspace</Button>
          </div>
          <label v-for="known in others" :key="known.id" class="flex items-center gap-2 text-sm">
            <input v-model="chosen" type="checkbox" :value="known.id" class="accent-primary size-4" />
            {{ known.name }}
            <span v-if="sources.some((source) => source.workspace === known.id)" class="text-muted-foreground text-xs">gathered</span>
          </label>
        </fieldset>
        <section v-if="sources.length > 0" class="grid gap-1.5">
          <h3 class="text-muted-foreground text-xs font-medium">Sources</h3>
          <ul aria-label="Sources" class="flex flex-wrap gap-1.5 text-sm">
            <li v-for="source in sources" :key="source.workspace" class="bg-muted rounded-md px-2 py-0.5">{{ source.name }}</li>
          </ul>
        </section>
        <p v-if="problem" role="alert" class="text-destructive text-sm">{{ problem }}</p>
        <DialogFooter class="gap-2">
          <Button
            v-if="sources.length > 0"
            type="button"
            variant="outline"
            :disabled="working !== undefined"
            :class="{ 'disabled:opacity-100': working === 'update' }"
            :aria-busy="working === 'update'"
            @click="run(true)"
          >
            <LoaderCircleIcon v-if="working === 'update'" class="animate-spin" aria-hidden="true" />
            <RefreshCwIcon v-else aria-hidden="true" />
            Update from sources
          </Button>
          <Button
            type="submit"
            :disabled="chosen.length === 0 || working !== undefined"
            :class="{ 'disabled:opacity-100': working === 'gather' }"
            :aria-busy="working === 'gather'"
          >
            <LoaderCircleIcon v-if="working === 'gather'" class="animate-spin" aria-hidden="true" />
            Gather
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
