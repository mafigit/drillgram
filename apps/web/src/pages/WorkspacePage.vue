<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useEventListener } from '@vueuse/core'
import { useRoute, useRouter } from 'vue-router'
import { LoaderCircleIcon } from '@lucide/vue'
import AppHeader from '../components/AppHeader.vue'
import OpenWorkspace from './OpenWorkspace.vue'
import { Button } from '@/components/ui/button'
import { showError } from '../composables/useErrors'
import { useSession } from '../composables/useSession'
import { openWorkspaceStore } from '../composables/useWorkspaceStore'
import type { WorkspaceStore } from '../composables/useWorkspaceStore'
import { useWorkspaces } from '../composables/useWorkspaces'
import { ApiError, NO_ANSWER, SIGN_IN_ENDED, SignInEnded } from '../lib/api'
import { keptIn } from '../lib/folder'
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
function said(problem: Problem) {
  if (problem === 'offline') showError(NO_ANSWER.waiting)
  else if (problem === 'signInEnded') showError(SIGN_IN_ENDED.waiting)
  else if (problem === 'conflict') showError('This workspace was changed somewhere else. It is shown as it is now; your last change was not kept.')
  else if (problem === 'readOnly') showError('You can look at this workspace, not change it. Your change was taken back.')
  else if (problem === 'signedOut') signInAgain()
  else if (problem === 'gone') {
    showError('This workspace is not there any more.')
    void router.replace('/')
  }
}

// With a server (J134): the owner changed what this user may do while the workspace is open.
// The editor opens it again as fits the new role; taken out, the user is shown out.
function roleChanged(role: MemberRole | undefined) {
  store.value?.sharing?.stop()
  store.value = undefined
  if (role) return void open()
  showError('You are no member of this workspace any more.')
  void router.replace('/')
}

async function open() {
  unreachable.value = false
  signInEnded.value = false
  try {
    store.value = await openWorkspaceStore(props.workspace, said, roleChanged)
    opened(props.workspace)
  } catch (failure) {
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
    <AppHeader :plain="!unreachable" />
    <main class="flex flex-1 items-start justify-center p-6 pt-[12vh]" :aria-busy="!unreachable">
      <div v-if="unreachable" class="flex max-w-sm flex-col items-start gap-3">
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
      <p v-else role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
        <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
        Opening the workspace
      </p>
    </main>
  </div>
</template>
