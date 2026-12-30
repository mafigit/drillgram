<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { useEventListener } from '@vueuse/core'
import { LoaderCircleIcon } from '@lucide/vue'
import AppHeader from '../components/AppHeader.vue'
import OpenWorkspace from './OpenWorkspace.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { keepName, keptName } from '../collab/name'
import { linkSharing } from '../collab/sharingArriving'
import { JoinFailed } from '../collab/shown'
import { GuestUnsent } from '../collab/unsent'
import { useCoreCard } from '../composables/useCoreCard'
import { showError } from '../composables/useErrors'
import { openSharedStore } from '../composables/useWorkspaceStore'
import type { WorkspaceStore } from '../composables/useWorkspaceStore'
import { CoreNotLoaded } from '../lib/core'
import { NOT_TAKEN_THERE, TOO_LARGE } from '../lib/largeChange'
import { PartNotLoaded, tryAgain } from '../lib/partArriving'
import { listed, notKept } from '../lib/unsent'
import type { Problem } from '../lib/workspaceLog'

// A workspace somebody else shares, opened by its link (J19): first who you are, then the
// editor on their workspace, which stays in their browser. When the session is over, or the
// link leads to nobody, this page says so.
const props = defineProps<{ room: string; viewId?: string }>()
const route = useRoute()

type Why = JoinFailed['why'] | 'bye' | 'lost'
const WHY: Record<Why, { title: string; text: string }> = {
  nobody: {
    title: 'Nobody is sharing here right now',
    text: 'The link leads to a workspace only while the one who shares it has it open. Ask them to share it again, then try once more.',
  },
  full: { title: 'This session is full', text: 'It has as many people as one browser can share with. Try again when somebody has left.' },
  noWay: {
    title: 'No way to the other browser',
    text: 'Your browser and theirs could not connect to each other. Some networks do not let two browsers talk directly.',
  },
  unreachable: { title: 'The meeting point does not answer', text: 'Browsers find each other through this site. Check the connection, then try again.' },
  bye: { title: 'This session is over', text: 'The one who shared the workspace stopped sharing it. It is still theirs, with everything that reached them.' },
  lost: {
    title: 'This session is over',
    text: 'The connection to the one who shares is gone: they closed the workspace, or a network dropped out. What had reached them by then is in their browser.',
  },
}

const name = ref(keptName())
const store = shallowRef<WorkspaceStore>()
const joining = ref(false)
/** Why there is no session, when one was asked for. */
const why = ref<Why>()
/** What this guest did that the one who shares is not known to have: held here, and nowhere else. */
const unsent = new GuestUnsent()
/** The same in words, for a page without a session. `by`: who did it; `ended`: the one who shares stopped, and no way leads back. */
const notReached = shallowRef<{ changes: string[]; by: string; ended: boolean }>()
const one = computed(() => notReached.value?.changes.length === 1)
/** Closes the card that says that what joins did not load. */
let closeNotLoaded = () => {}
// On its way while the name is typed; where it does not come, "Join" asks for it again and says so.
void linkSharing().catch(() => {})
/** What was not kept, on a card that waits until it was read: the next change does not take it away. */
const untilRead = (text: string) => showError(text, undefined, true)
/** The core every workspace opens on did not load, and nobody was joined; or it cannot read this one, or broke. */
const { missing: coreMissing, isMissing: isCoreMissing, isOfCore, anew: forgetCard, tryAgain: tryCoreAgain } = useCoreCard(() => void join(), () => {
  leave()
  store.value = undefined
})

/** The session was left because of the core. Else, where the core did not load, the form stays as it is. */
const stopped = computed(() => (coreMissing.value instanceof CoreNotLoaded ? undefined : coreMissing.value))

function said(problem: Problem, lost: string[]) {
  if (isOfCore(problem)) return
  // Not made at all: nothing that waits went with it.
  if (problem === 'tooLarge') {
    showError(TOO_LARGE)
    return
  }
  // None: the log has them all, only the answer was lost.
  if (lost.length === 0) return
  if (problem === 'conflict') untilRead(notKept('Somebody else changed the workspace meanwhile. It is shown as it is now.', lost, 'not kept'))
  else if (problem === 'takenBack' || problem === 'takenBackWithMore') untilRead(notKept(NOT_TAKEN_THERE, lost, 'taken back'))
  else if (problem === 'readOnly') untilRead(notKept('Only the one who shares the workspace can do that.', lost, 'taken back'))
}

function ended(reason: 'bye' | 'lost') {
  store.value = undefined
  why.value = reason
  const changes = unsent.changes()
  notReached.value = changes.length > 0 ? { changes, by: unsent.by!, ended: reason === 'bye' } : undefined
}

async function join() {
  if (joining.value || name.value.trim() === '') return
  joining.value = true
  forgetCard()
  closeNotLoaded()
  try {
    // After the "#" of the link: the key of the session, which this browser tells no server.
    const ready = await openSharedStore(props.room, route.hash.slice(1), keepName(name.value), said, ended, unsent, () => left)
    if (!ready) return
    // Or its log is over already, before the editor was here to show it.
    if (left || coreMissing.value) return ready.sharing.stop()
    store.value = ready
    why.value = undefined
    const by = notReached.value?.by
    notReached.value = undefined
    if (ready.dropped.length > 0) untilRead(listed(`${ready.dropped.length} ${ready.dropped.length === 1 ? 'change' : 'changes'} ${by} made ${ready.dropped.length === 1 ? 'was' : 'were'} not passed on, as somebody else joined:`, ready.dropped))
  } catch (failure) {
    if (left || isCoreMissing(failure)) return
    if (failure instanceof PartNotLoaded) closeNotLoaded = showError(failure.message, { label: 'Try again', press: () => (closeNotLoaded(), tryAgain(failure, () => void join())) })
    else why.value = failure instanceof JoinFailed ? failure.why : 'unreachable'
  } finally {
    joining.value = false
  }
}

// Leaving the page is leaving the session: the others see it at once, not when the
// connection times out.
const leave = () => store.value?.sharing?.stop()
/** The page was left while it was still joining. */
let left = false
onBeforeUnmount(() => {
  left = true
  closeNotLoaded()
  leave()
})
useEventListener(window, 'pagehide', leave)
</script>

<template>
  <OpenWorkspace v-if="store" :store="store" :view-id="viewId" />
  <div v-else class="bg-background flex h-dvh flex-col">
    <AppHeader />
    <main class="flex flex-1 items-start justify-center overflow-auto p-6 pt-[12vh]">
      <div class="bg-card flex w-full max-w-sm flex-col gap-4 rounded-xl border p-6 shadow-sm">
        <!-- Not the form: the press of Enter that the core broke over would send it. -->
        <template v-if="stopped">
          <h2 class="text-lg font-semibold tracking-tight">{{ stopped.title }}</h2>
          <p class="text-muted-foreground text-sm leading-snug">{{ stopped.text }}</p>
          <Button @click="tryCoreAgain">Try again</Button>
        </template>
        <template v-else-if="why">
          <h2 class="text-lg font-semibold tracking-tight">{{ WHY[why].title }}</h2>
          <p role="status" class="text-muted-foreground text-sm leading-snug">{{ WHY[why].text }}</p>
          <div v-if="notReached" class="flex flex-col gap-2 text-sm leading-snug">
            <p>
              As far as this browser knows, {{ notReached.changes.length }} of your changes did not reach them.
              <template v-if="notReached.ended">This link does not lead back to them. Ask for a new link and make {{ one ? 'it' : 'them' }} again there:</template>
              <template v-else>
                {{ one ? 'It waits' : 'They wait' }} here only while this page is open: "Try again" as {{ notReached.by }} passes {{ one ? 'it' : 'them' }} on. If they do not come back, make {{ one ? 'it' : 'them' }} again in a new session:
              </template>
            </p>
            <ul aria-label="Changes that did not reach them" class="text-muted-foreground max-h-48 list-disc overflow-y-auto pl-5">
              <li v-for="(change, at) in notReached.changes" :key="at">{{ change }}</li>
            </ul>
          </div>
        </template>
        <template v-else>
          <h2 class="text-lg font-semibold tracking-tight">Join a shared workspace</h2>
          <p class="text-muted-foreground text-sm leading-snug">
            Somebody shares a workspace with you. You change it together, in their browser: nothing of it is kept in yours. Your browser connects to theirs directly, so they and the others see your name and can see your IP address.
          </p>
        </template>
        <form v-if="!stopped" aria-label="Join" class="flex flex-col gap-3" :aria-busy="joining" @submit.prevent="join">
          <label class="flex flex-col gap-1.5 text-sm font-medium">
            Your name
            <Input v-model="name" v-focus required maxlength="40" autocomplete="nickname" placeholder="As the others see you" class="h-9" />
          </label>
          <Button type="submit" :disabled="joining || name.trim() === ''" :aria-busy="joining" :class="{ 'disabled:opacity-100': joining }">
            <LoaderCircleIcon v-if="joining" class="animate-spin" aria-hidden="true" />
            {{ why ? 'Try again' : 'Join' }}
          </Button>
        </form>
        <RouterLink to="/" class="text-muted-foreground hover:text-foreground text-sm underline underline-offset-2">To my own diagrams</RouterLink>
      </div>
    </main>
  </div>
</template>
