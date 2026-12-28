<script setup lang="ts">
import { computed, getCurrentScope, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { followNotices, loadNotices } from '../composables/useBroughtNotices'
import { showError } from '../composables/useErrors'
import type { GitDialog, GitWork } from '../composables/useGitDialog'
import { useGitSync } from '../composables/useGitSync'
import { gitDialog } from '../lib/gitDialogArriving'
import { PartNotLoaded, tryAgain } from '../lib/partArriving'

// "Sync with git…" of the File menu (J199): the workspace is kept in a git repository as well. An owner says where,
// lets Drillgram in and connects; every member sees how it stands. This is its frame, which is there with the page:
// the menu's entry, how it stands, and the dialog, open at the press. What is in it comes later (lib/gitDialog.ts).
const props = defineProps<{
  workspace: string
  /** The user owns the workspace: the others look. */
  owner: boolean
  /** Takes what came into the log. */
  pull: () => void
}>()

const router = useRouter()
const scope = getCurrentScope()!
const sync = useGitSync(props.workspace, () => props.pull())
const { answer, git, look } = sync

const opened = ref(false)
const working = ref<GitWork>()
const unsaid = ref(false)

/** What is in the dialog, once it came. */
const inside = shallowRef<{ forms: Awaited<ReturnType<typeof gitDialog>>['SyncGitForms']; state: GitDialog }>()
const notCome = shallowRef<PartNotLoaded>()
async function fill() {
  notCome.value = undefined
  try {
    const { useGitDialog, SyncGitForms } = await gitDialog()
    if (!scope.active) return
    inside.value ??= {
      forms: SyncGitForms,
      state: scope.run(() => useGitDialog({ workspace: props.workspace, owner: () => props.owner, router, sync, opened, working, unsaid }))!,
    }
    if (opened.value) inside.value.state.begin()
  } catch (failure) {
    if (!(failure instanceof PartNotLoaded)) throw failure
    notCome.value = failure
  }
}
function open() {
  if (opened.value) return
  opened.value = true
  void fill()
}

// While it is open the dialog says how it stands now: a sync that takes long, or one nobody pressed.
const SOON = 2000
const NOW_AND_THEN = 15_000
let timer: ReturnType<typeof setTimeout> | undefined
function follow() {
  clearTimeout(timer)
  if (!opened.value && !git.value?.syncing) return
  timer = setTimeout(
    async () => {
      if (!working.value) await look().catch(() => {})
      const now = git.value
      if (unsaid.value && now && !now.syncing) {
        unsaid.value = false
        if (!opened.value && now.error) showError(now.error.message)
      }
      follow()
    },
    git.value?.syncing ? SOON : NOW_AND_THEN,
  )
}
watch([opened, () => git.value?.syncing === true], follow)

let leaveNotices = () => {}
onMounted(async () => {
  leaveNotices = followNotices(props.workspace)
  // Nobody asked: the dialog says it when it is opened.
  await look().catch(() => {})
  if (git.value?.connected) void loadNotices(props.workspace)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  opened.value = false
  leaveNotices()
})

/** Its entry in the File menu; none where there is nothing to connect with. */
const entry = computed(() => {
  if (!answer.value?.available) return undefined
  const { connected, error } = git.value ?? {}
  const newToken = answer.value.with === 'token' && /^(notLetIn|mayNot)/.test(error?.code ?? '')
  return { open, ahead: () => void gitDialog().catch(() => {}), hint: !connected ? undefined : error?.code === 'hostKey' ? 'Needs an owner' : newToken ? 'Needs a new token' : error ? 'Not synced' : 'On' }
})
defineExpose({ entry })
</script>

<template>
  <Dialog v-model:open="opened">
    <DialogContent class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg" :aria-busy="inside ? inside.state.busy.value : !notCome">
      <DialogHeader>
        <DialogTitle>Sync with git</DialogTitle>
        <DialogDescription>The workspace is kept as a file in a git repository as well: what changes here goes there, and what changes there comes here.</DialogDescription>
      </DialogHeader>

      <component :is="inside.forms" v-if="inside" :workspace="workspace" :owner="owner" :state="inside.state" />
      <div v-else-if="notCome" class="grid justify-items-start gap-2">
        <p role="alert" class="text-destructive leading-snug">{{ notCome.message }}</p>
        <Button variant="outline" size="sm" @click="tryAgain(notCome, fill)">Try again</Button>
      </div>
      <p v-else role="status" class="text-muted-foreground flex items-center gap-2">
        <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
        Looking how it stands
      </p>
    </DialogContent>
  </Dialog>
</template>
