<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { CheckIcon, CopyIcon, LoaderCircleIcon } from '@lucide/vue'
import MembersPanel from './MembersPanel.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle } from '@/components/ui/popover'
import type { MemberRole } from '../collab/mesh'
import { keepName, keptName } from '../collab/name'
import type { Sharing } from '../collab/shown'
import { useBusy } from '../composables/useBusy'
import { showError } from '../composables/useErrors'
import { PartNotLoaded, tryAgain } from '../lib/partArriving'

// Working together (J19): who has the workspace shares it under a link, and whoever opens
// the link changes it with them, browser to browser (collab/). In the top bar: who is here; "Share"
// in the File menu (FileMenu.vue, `open`) opens the panel to share, to see the link again, to stop
// or to leave, under the File button.
// With a server (J134) there is no link: who opens the workspace is here with the others, by
// account, and "Share" is its members (MembersPanel.vue). `workspace` and `role`: its id, and
// what this user may do in it.
const props = defineProps<{ sharing: Sharing; workspace?: string; role?: MemberRole }>()
const router = useRouter()
const { busy, run } = useBusy()

const opened = ref(false)
defineExpose({ open: () => (opened.value = true) })

const name = ref(keptName())
const on = computed(() => props.sharing.state.value === 'on')
const host = props.sharing.role === 'host'
const member = props.sharing.role === 'member'
const people = computed(() => props.sharing.people.value.map((person) => ({ ...person, you: person.id === props.sharing.you.value })))

// Once, on the first live session of this browser (J134): the others see one's name, and the
// browsers connect directly, so they can see one's IP address too.
const NOTICED = 'drillgram.live.noticed'
const NOTICE_STAYS = 12_000
const notice = ref(false)
let noticeTimer: ReturnType<typeof setTimeout> | undefined
const noticed = () => {
  try {
    return window.localStorage.getItem(NOTICED) === '1'
  } catch {
    return false
  }
}
function closeNotice() {
  clearTimeout(noticeTimer)
  notice.value = false
}
if (member) {
  const stop = watch(
    () => people.value.length,
    (count) => {
      if (count < 2) return
      stop()
      if (noticed()) return
      try {
        window.localStorage.setItem(NOTICED, '1')
      } catch {
        // No storage: it is said in this page only.
      }
      notice.value = true
      noticeTimer = setTimeout(closeNotice, NOTICE_STAYS)
    },
    { immediate: true },
  )
}

/** Closes the card that says that what shares did not load. It is about this workspace: with another one it goes. */
let closeNotLoaded = () => {}
watch(() => props.sharing, () => closeNotLoaded())
onBeforeUnmount(() => closeNotLoaded())
const start = () =>
  run(async () => {
    closeNotLoaded()
    try {
      await props.sharing.start(keepName(name.value))
    } catch (failure) {
      // What shares comes with this press (collab/sharingArriving.ts), and did not.
      if (failure instanceof PartNotLoaded) {
        // The panel closes with a press elsewhere: it opens again for the link to be in it.
        const again = () => ((opened.value = true), void start())
        closeNotLoaded = showError(failure.message, { label: 'Try again', press: () => (closeNotLoaded(), tryAgain(failure, again)) })
        return
      }
      showError(failure instanceof Error ? failure.message : 'Sharing could not be started.')
    }
  })

/** A guest who leaves goes back to their own diagrams. */
function leave() {
  props.sharing.stop()
  void router.push('/')
}

const copied = ref(false)
async function copy() {
  try {
    await navigator.clipboard.writeText(props.sharing.link.value ?? '')
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } catch {
    showError('The browser did not let the link be copied. Select it in its field and copy it by hand.')
  }
}
</script>

<template>
  <div class="flex items-center gap-1">
    <!-- Who is here, at a glance: a dot with a letter each, in the colour of their pointer. -->
    <ul v-if="on" aria-label="People here" class="flex items-center max-sm:hidden">
      <li
        v-for="person in people"
        :key="person.id"
        :aria-label="person.you ? `${person.name} (you)` : person.name"
        :title="person.you ? `${person.name} (you)` : person.name"
        class="person-dot ring-background -mr-1.5 grid size-6 place-items-center rounded-full text-[11px] font-semibold ring-2 last:mr-0"
        :style="{ '--colour': `var(--line-${person.colour})` }"
      >
        <span aria-hidden="true">{{ [...person.name][0]?.toUpperCase() }}</span>
      </li>
    </ul>
    <Popover v-model:open="opened">
      <PopoverAnchor as-child>
        <span class="block h-8 w-0" aria-hidden="true" />
      </PopoverAnchor>
      <PopoverContent align="end" class="w-80" aria-label="Share">
        <MembersPanel v-if="member && workspace" :workspace="workspace" :role="role" />
        <template v-else-if="host && !on">
          <PopoverHeader>
            <PopoverTitle>Work together</PopoverTitle>
            <PopoverDescription class="leading-snug">
              Whoever opens your link changes this workspace with you, while you have it open. Their browsers connect to yours directly: they see your name, and can see your IP address.
            </PopoverDescription>
          </PopoverHeader>
          <form aria-label="Share" class="flex flex-col gap-2.5" :aria-busy="busy" @submit.prevent="start">
            <label class="flex flex-col gap-1.5 text-sm font-medium">
              Your name
              <Input v-model="name" required maxlength="40" autocomplete="nickname" placeholder="As the others see you" class="h-9" />
            </label>
            <Button type="submit" :disabled="busy || name.trim() === ''" :aria-busy="busy" :class="{ 'disabled:opacity-100': busy }">
              <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
              Start sharing
            </Button>
          </form>
        </template>
        <template v-else>
          <PopoverHeader>
            <PopoverTitle>{{ host ? 'You are sharing this workspace' : 'A shared workspace' }}</PopoverTitle>
            <PopoverDescription class="leading-snug">
              {{
                host
                  ? 'Give the link to who you want to work with. It leads here while you have this workspace open.'
                  : 'You work in the browser of who shares it: nothing of it is kept in yours.'
              }}
            </PopoverDescription>
          </PopoverHeader>
          <div v-if="host" class="flex items-center gap-1.5">
            <Input readonly aria-label="Share link" :model-value="sharing.link.value" class="h-9 min-w-0 flex-1 text-xs" @focus="($event.target as HTMLInputElement).select()" />
            <Button variant="outline" size="icon-lg" :aria-label="copied ? 'Copied' : 'Copy link'" :title="copied ? 'Copied' : 'Copy link'" @click="copy">
              <CheckIcon v-if="copied" aria-hidden="true" />
              <CopyIcon v-else aria-hidden="true" />
            </Button>
          </div>
          <ul aria-label="In this session" class="flex flex-col gap-1">
            <li v-for="person in people" :key="person.id" class="flex items-center gap-2">
              <span class="person-dot size-2.5 rounded-full" :style="{ '--colour': `var(--line-${person.colour})` }" aria-hidden="true" />
              <span class="truncate">{{ person.name }}</span>
              <span v-if="person.you" class="text-muted-foreground text-xs">you</span>
              <span v-else-if="person.id === 'host'" class="text-muted-foreground text-xs">shares</span>
            </li>
          </ul>
          <Button v-if="host" variant="outline" @click="sharing.stop()">Stop sharing</Button>
          <Button v-else variant="outline" @click="leave">Leave</Button>
        </template>
      </PopoverContent>
    </Popover>
    <div
      v-if="notice"
      role="status"
      class="bg-popover fixed top-14 right-3 z-50 flex w-80 max-w-[calc(100%-1.5rem)] flex-col gap-2 rounded-xl border p-4 text-sm shadow-lg"
    >
      <p class="leading-snug">You work on this workspace live with the others who have it open. They see your name, and their browsers connect to yours directly, so they can see your IP address.</p>
      <Button variant="outline" size="sm" class="self-end" @click="closeNotice">Got it</Button>
    </div>
  </div>
</template>

<style scoped>
.person-dot {
  background: var(--colour);
  color: var(--background);
}
</style>
