<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useEventListener } from '@vueuse/core'
import { useRoute, useRouter } from 'vue-router'
import { LoaderCircleIcon } from '@lucide/vue'
import AppHeader from '../components/AppHeader.vue'
import OpeningWorkspace from '../components/OpeningWorkspace.vue'
import OpenWorkspace from './OpenWorkspace.vue'
import { Button } from '@/components/ui/button'
import { useCoreCard } from '../composables/useCoreCard'
import { showError } from '../composables/useErrors'
import { useSession } from '../composables/useSession'
import { openWorkspaceStore } from '../composables/useWorkspaceStore'
import type { WorkspaceStore } from '../composables/useWorkspaceStore'
import { useWorkspaces } from '../composables/useWorkspaces'
import { ApiError, NO_ANSWER, SIGN_IN_ENDED, SignInEnded } from '../lib/api'
import { keptIn } from '../lib/folder'
import { saidOfWeight } from '../lib/largeChange'
import { listed, notKept } from '../lib/unsent'
import type { Problem } from '../lib/workspaceLog'
import type { MemberRole } from '../collab/mesh'

// A workspace of the server, opened: its change log is read, then the editor works on it.
const props = defineProps<{ workspace: string; viewId?: string }>()
const route = useRoute()
const router = useRouter()
const session = useSession()
const { opened } = useWorkspaces()

const store = shallowRef<WorkspaceStore>()
const unreachable = ref(false)
/** The core every workspace opens on did not load, cannot read this one or broke (lib/core.ts, lib/coreLog.ts). */
const { missing: coreMissing, isMissing: isCoreMissing, isOfCore, anew: forgetCard, tryAgain: tryCoreAgain } = useCoreCard(() => void open(), closeEditor)
const stopped = computed(() => unreachable.value || coreMissing.value !== undefined)
/** The sign-in of a proxy in front ran out (J138): a page load signs in again. */
const signInEnded = ref(false)
const signingIn = ref(false)
function signInAgainAtTheDoor() {
  signingIn.value = true
  location.reload()
}

function signInAgain() {
  session.ended()
  void router.replace({ name: 'login', query: { next: route.fullPath } })
}

// What the change log has to say while the editor is open (lib/workspaceLog.ts).
/** Closes the card that says that changes wait to be written: nothing else on the page says it, so it stays while it is so. */
let written = () => {}
/** Read where the card is drawn, so that its words follow the changes made since. */
const several = () => store.value?.history.value !== undefined && (store.value.unwritten?.().length ?? 0) > 1
function said(problem: Problem, lost: string[]) {
  // Answered again, kept from it by something else now, or nothing is tried any more. A change that was not made says nothing of those that wait.
  if (problem !== 'refused' && problem !== 'tooLarge') written()
  if (isOfCore(problem)) return
  const ofWeight = saidOfWeight(problem)
  // One that says that work went names it, and stays until it was read. Of a change that was not made nothing went.
  if (ofWeight !== undefined) showError(problem === 'tooLarge' ? ofWeight : listed(ofWeight, lost), undefined, problem !== 'tooLarge')
  else if (problem === 'offline') written = showError(() => NO_ANSWER.waiting(several()), undefined, true)
  else if (problem === 'signInEnded') written = showError(() => SIGN_IN_ENDED.waiting(several()), { label: 'Sign in again', press: signInAgainAtTheDoor, busy: () => signingIn.value }, true)
  // What was lost is named until it was read. None: the log has all, only an answer was lost.
  else if (problem === 'conflict') lost.length > 0 && showError(notKept('This workspace was changed somewhere else. It is shown as it is now.', lost, 'not kept'), undefined, true)
  else if (problem === 'readOnly') lost.length > 0 && showError(notKept('You can look at this workspace, not change it.', lost, 'taken back'), undefined, true)
  else if (problem === 'signedOut') signInAgain()
  else if (problem === 'gone') {
    showError('This workspace is not there any more.')
    void router.replace('/')
  }
}

function closeEditor() {
  store.value?.sharing?.stop()
  store.value = undefined
}

// With a server (J134): the owner changed what this user may do while the workspace is open.
// The editor opens it again as fits the new role; taken out, the user is shown out.
function roleChanged(role: MemberRole | undefined) {
  closeEditor()
  if (role) return void open()
  showError('You are no member of this workspace any more.')
  void router.replace('/')
}

async function open() {
  forgetCard()
  unreachable.value = false
  signInEnded.value = false
  try {
    const ready = await openWorkspaceStore(props.workspace, said, roleChanged)
    // Or its log is over already, before the editor was here to show it.
    if (left || coreMissing.value) return ready.sharing?.stop()
    store.value = ready
    opened(props.workspace)
  } catch (failure) {
    if (left) return
    if (isCoreMissing(failure)) return
    if (failure instanceof ApiError && failure.status === 401) signInAgain()
    else if (failure instanceof ApiError && failure.status === 404) {
      showError('There is no such workspace, or it is not shared with you.')
      // Home: the user's own workspaces (J132).
      await router.replace('/')
    } else {
      unreachable.value = true
      signInEnded.value = failure instanceof SignInEnded
    }
  }
}
onMounted(open)
/** The page was left while the workspace was still being opened: nobody is there to see it, or what went wrong. */
let left = false
onBeforeUnmount(() => (left = true))

// A workspace is shared while it is open: leaving the page ends the session (collab/), and
// the guests are told at once. With a server, the others in its room see this one go (J134).
const stopSharing = () => store.value?.sharing?.stop()
onBeforeUnmount(stopSharing)
useEventListener(window, 'pagehide', stopSharing)

// Kept in a folder (J71): what another program writes to the file shows within seconds.
const FOLLOW_EVERY = 2000
const following = window.setInterval(() => {
  if (keptIn.value && document.visibilityState === 'visible') void store.value?.pull()
}, FOLLOW_EVERY)
onBeforeUnmount(() => window.clearInterval(following))
</script>

<template>
  <OpenWorkspace v-if="store" :store="store" :view-id="viewId" />
  <div v-else class="bg-background flex h-dvh flex-col">
    <AppHeader :plain="!stopped" />
    <main class="flex flex-1 items-start justify-center p-6 pt-[12vh]" :aria-busy="!stopped">
      <div v-if="coreMissing" class="flex max-w-sm flex-col items-start gap-3">
        <h2 class="text-lg font-semibold tracking-tight">{{ coreMissing.title }}</h2>
        <p class="text-muted-foreground text-sm leading-snug">{{ coreMissing.text }}</p>
        <Button @click="tryCoreAgain">Try again</Button>
      </div>
      <div v-else-if="unreachable" class="flex max-w-sm flex-col items-start gap-3">
        <template v-if="signInEnded">
          <h2 class="text-lg font-semibold tracking-tight">{{ SIGN_IN_ENDED.title }}</h2>
          <p class="text-muted-foreground text-sm leading-snug">{{ SIGN_IN_ENDED.text }}</p>
          <Button :disabled="signingIn" :aria-busy="signingIn" @click="signInAgainAtTheDoor">
            <LoaderCircleIcon v-if="signingIn" class="size-4 animate-spin" aria-hidden="true" />
            Sign in again
          </Button>
        </template>
        <template v-else>
          <h2 class="text-lg font-semibold tracking-tight">{{ NO_ANSWER.title }}</h2>
          <p class="text-muted-foreground text-sm leading-snug">{{ NO_ANSWER.text }}</p>
          <Button @click="open">Try again</Button>
        </template>
      </div>
      <OpeningWorkspace v-else />
    </main>
  </div>
</template>
