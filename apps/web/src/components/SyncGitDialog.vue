<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { CheckIcon, CopyIcon, LoaderCircleIcon } from '@lucide/vue'
import { WorkspaceFileError, workspaceFileName } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { followNotices, loadNotices, useBroughtNotices } from '../composables/useBroughtNotices'
import { showError } from '../composables/useErrors'
import { useGitSync } from '../composables/useGitSync'
import type { GitState } from '../composables/useGitSync'
import { useWorkspaces } from '../composables/useWorkspaces'
import { ApiError, failureText } from '../lib/api'
import { agoWords } from '../lib/agoWords'
import { vFocus } from '../lib/focus'
import BroughtNotice from './BroughtNotice.vue'

// "Sync with git…" of the File menu (J199): the workspace is kept in a git repository as well. An owner says where,
// lets Drillgram in and connects; every member sees how it stands. With a server that takes a key the host is to
// let in, two steps; a browser alone takes a token, one step. From then on there is no difference.
const props = defineProps<{
  workspace: string
  /** The user owns the workspace: the others look. */
  owner: boolean
  /** Takes what came into the log. */
  pull: () => void
}>()

const router = useRouter()
const { workspaces, load, fromData } = useWorkspaces()
const { answer, git, look, prepare, sync, acceptHostKey, disconnect, file } = useGitSync(props.workspace, () => props.pull())
const { notices } = useBroughtNotices()

const opened = ref(false)
type Work = 'next' | 'connect' | 'sync' | 'accept' | 'disconnect' | 'token' | 'file'
const working = ref<Work>()
/** How it stands is being asked for: a press does not wait for that. */
const looking = ref(false)
/** What a press ended in, said in the dialog: it lies over the cards. */
const problem = ref<string>()
type Field = 'repository' | 'branch' | 'file' | 'token'
const wrong = ref<{ field: Field; text: string }>()

const withToken = computed(() => answer.value?.available === true && answer.value.with === 'token')
/** The first of the two steps with a key, or gone back to. */
const atPlace = ref(true)
const asking = ref(false)
const replacing = ref(false)
const shows = computed(() => {
  if (!answer.value) return 'nothing'
  if (git.value?.connected) return asking.value ? 'asking' : replacing.value ? 'token' : 'state'
  if (!props.owner) return 'unconnected'
  return withToken.value || atPlace.value || !git.value ? 'place' : 'key'
})

const place = reactive({ repository: '', branch: 'main', file: '' })
const token = ref('')
let filled = ''
function fill() {
  // What was typed meanwhile stays.
  if (filled !== '' && filled !== JSON.stringify(place)) return
  const named = workspaces.value.find((known) => known.id === props.workspace)?.name ?? 'Workspace'
  const { repository = '', branch = 'main', file = workspaceFileName(named) } = git.value ?? {}
  Object.assign(place, { repository, branch, file })
  filled = JSON.stringify(place)
}

/** Under way: pressed here, or anywhere else. */
const syncing = computed(() => working.value === 'connect' || working.value === 'sync' || working.value === 'accept' || git.value?.syncing === true)
const busy = computed(() => working.value !== undefined || git.value?.syncing === true)
/** What is wrong, one thing at a time: what the last press ended in, else why nothing is synced. */
const failing = computed(() => (syncing.value ? undefined : (git.value?.error ?? undefined)))
const otherKey = computed(() => (failing.value?.code === 'hostKey' && git.value?.otherHostKey ? git.value.otherHostKey : undefined))
const host = computed(() => /^(?:[a-z+]+:\/\/)?(?:[^@/]*@)?(\[[^\]]+\]|[^:/]+)/i.exec(git.value?.repository ?? '')?.[1] ?? 'The host')

/** The dialog was closed over a sync pressed here that goes on: its end is said on a card. */
let unsaid = false
async function press(what: Work, work: () => Promise<GitState | null | void>) {
  if (working.value) return
  working.value = what
  problem.value = wrong.value = undefined
  try {
    const stands = await work()
    unsaid = stands?.syncing === true
    // Else the dialog says it.
    if (!opened.value && stands?.error && !stands.syncing) showError(stands.error.message)
  } catch (failure) {
    const text = failure instanceof WorkspaceFileError ? failure.message : failureText(failure)
    const field = failure instanceof ApiError ? failure.data.field : undefined
    const there: readonly unknown[] = shows.value === 'place' ? ['repository', 'branch', 'file', ...(withToken.value ? ['token'] : [])] : shows.value === 'token' ? ['token'] : []
    if (!opened.value) showError(text)
    else if (there.includes(field)) wrong.value = { field: field as Field, text }
    else problem.value = text
  } finally {
    working.value = undefined
  }
}

const typed = () => ({ repository: place.repository.trim(), branch: place.branch.trim(), file: place.file.trim() })
/** The token goes out once and is not kept in the page. */
function sent() {
  const given = token.value
  token.value = ''
  return given === '' ? {} : { token: given }
}

const next = () =>
  press('next', async () => {
    await prepare(typed())
    atPlace.value = false
  })
const connect = () =>
  press('connect', async () => {
    if (withToken.value) await prepare({ ...typed(), ...sent() })
    return sync()
  })
const syncNow = () => press('sync', sync)
const accept = (key: string) => press('accept', () => acceptHostKey(key))
const replaceToken = () =>
  press('token', async () => {
    const { repository, branch, file } = git.value!
    await prepare({ repository, branch, file, ...sent() })
    replacing.value = false
    return sync()
  })
const leave = () =>
  press('disconnect', async () => {
    await disconnect()
    asking.value = false
    atPlace.value = true
  })
const openFile = () =>
  press('file', async () => {
    const [data] = await Promise.all([file(), load()])
    await router.push(`/w/${(await fromData(data)).id}`)
  })
function back() {
  atPlace.value = true
  problem.value = undefined
}

const copied = ref(false)
async function copyKey() {
  try {
    await navigator.clipboard.writeText(git.value?.publicKey ?? '')
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } catch {
    problem.value = 'The browser did not let the key be copied. Select it in its field and copy it by hand.'
  }
}

async function lookNow() {
  looking.value = true
  problem.value = undefined
  try {
    const named = workspaces.value.some((known) => known.id === props.workspace)
    await Promise.all([look(), named ? undefined : load().catch(() => {})])
    // Connected or prepared since, by somebody else: unless something was typed.
    if (git.value && !working.value && filled === JSON.stringify(place)) atPlace.value = false
    fill()
    if (git.value?.connected) void loadNotices(props.workspace)
  } catch (failure) {
    if (!working.value) problem.value = failureText(failure)
  } finally {
    looking.value = false
  }
}
function open() {
  wrong.value = undefined
  asking.value = replacing.value = false
  token.value = filled = ''
  atPlace.value = !git.value
  fill()
  opened.value = true
  void lookNow()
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
      if (unsaid && now && !now.syncing) {
        unsaid = false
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
  return { open, hint: !connected ? undefined : error?.code === 'hostKey' ? 'Needs an owner' : error ? 'Not synced' : 'On' }
})
defineExpose({ entry })

const TITLE: Record<Field, string> = { repository: 'Repository', branch: 'Branch', file: 'File', token: 'Token' }
const fields = computed(() => [
  { name: 'repository' as const, hint: withToken.value ? 'Its web address, as https://…' : 'Its SSH address, as git@… or ssh://…' },
  { name: 'branch' as const, hint: undefined },
  { name: 'file' as const, hint: 'Where the workspace is kept in the repository' },
])
const describedBy = (field: Field, hint: boolean) => [wrong.value?.field === field && `git-${field}-wrong`, hint && `git-${field}-hint`].filter(Boolean).join(' ') || undefined
</script>

<template>
  <Dialog v-model:open="opened">
    <DialogContent class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg" :aria-busy="busy">
      <DialogHeader>
        <DialogTitle>Sync with git</DialogTitle>
        <DialogDescription>The workspace is kept as a file in a git repository as well: what changes here goes there, and what changes there comes here.</DialogDescription>
      </DialogHeader>

      <p v-if="shows === 'nothing' && looking" role="status" class="text-muted-foreground flex items-center gap-2">
        <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
        Looking how it stands
      </p>

      <p v-else-if="shows === 'unconnected'">This workspace is not kept in a repository. An owner of it can connect one.</p>

      <form v-else-if="shows === 'place'" id="git-place" class="grid gap-3" @submit.prevent="withToken ? connect() : next()">
        <div v-for="field in fields" :key="field.name" class="grid gap-1">
          <label :for="`git-${field.name}`" class="font-medium">{{ TITLE[field.name] }}</label>
          <Input
            :id="`git-${field.name}`"
            v-model="place[field.name]"
            v-focus="field.name === 'repository'"
            required
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :disabled="working !== undefined"
            :aria-invalid="wrong?.field === field.name || undefined"
            :aria-describedby="describedBy(field.name, field.hint !== undefined)"
          />
          <p v-if="wrong?.field === field.name" :id="`git-${field.name}-wrong`" role="alert" class="text-destructive">{{ wrong.text }}</p>
          <p v-if="field.hint" :id="`git-${field.name}-hint`" class="text-muted-foreground text-xs">{{ field.hint }}</p>
        </div>
        <template v-if="withToken">
          <div class="grid gap-1">
            <label for="git-token" class="font-medium">Token</label>
            <Input
              id="git-token"
              v-model="token"
              type="password"
              autocomplete="off"
              :required="!git?.hasToken"
              :placeholder="git?.hasToken ? 'Kept. Leave it empty to use it again' : undefined"
              :disabled="working !== undefined"
              :aria-invalid="wrong?.field === 'token' || undefined"
              :aria-describedby="describedBy('token', true)"
            />
            <p v-if="wrong?.field === 'token'" id="git-token-wrong" role="alert" class="text-destructive">{{ wrong.text }}</p>
            <p id="git-token-hint" class="text-muted-foreground text-xs leading-snug">
              It stays in this browser and goes only to the host. It needs the right to write this one repository, nothing more. A personal token of GitLab reaches all your
              projects: take a project's token where you can.
            </p>
          </div>
          <p class="leading-snug">The repository gets the whole workspace: its diagrams, its history, and the comments with their authors' names. Whoever may read the repository reads them.</p>
        </template>
      </form>

      <div v-else-if="shows === 'key' && git" class="grid gap-3">
        <div class="grid gap-1">
          <p class="font-medium">1. Let this key in at the host, with the right to write</p>
          <div class="flex items-center gap-1.5">
            <Input v-focus readonly aria-label="Public key" :model-value="git.publicKey" class="min-w-0 flex-1 font-mono text-xs md:text-xs" @focus="($event.target as HTMLInputElement).select()" />
            <Button variant="outline" size="sm" @click="copyKey">
              <CheckIcon v-if="copied" aria-hidden="true" />
              <CopyIcon v-else aria-hidden="true" />
              {{ copied ? 'Copied' : 'Copy key' }}
            </Button>
          </div>
          <p class="text-muted-foreground text-xs">It is this workspace's own. Add it as a deploy key of the repository.</p>
        </div>
        <div class="grid gap-1">
          <p class="font-medium">2. Compare the key {{ host }} shows</p>
          <p class="font-mono text-xs break-all">{{ git.hostKey }}</p>
          <p class="text-muted-foreground text-xs">Your host says in its help which it is. If it is another one, do not connect.</p>
        </div>
        <p class="leading-snug">The repository gets the whole workspace: its diagrams, its history, and the comments with their authors' names. Whoever may read the repository reads them.</p>
      </div>

      <div v-else-if="git && (shows === 'state' || shows === 'asking' || shows === 'token')" class="grid gap-3">
        <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <template v-for="field in ['repository', 'branch', 'file'] as const" :key="field">
            <dt class="text-muted-foreground">{{ TITLE[field] }}</dt>
            <dd class="min-w-0 break-words">{{ git[field] }}</dd>
          </template>
        </dl>
        <p role="status">
          <template v-if="syncing">Syncing…</template>
          <template v-else-if="git.syncedAgo !== null">Last synced {{ agoWords(git.syncedAgo) }}, commit <code :title="git.commit">{{ git.commit.slice(0, 7) }}</code></template>
          <template v-else>Not synced yet.</template>
        </p>
        <p class="text-muted-foreground text-xs leading-snug">
          It syncs by itself from time to time; "Sync now" does it at once. The workspace's name goes into the file, too; a name changed in the file does not come here.
        </p>
        <form v-if="shows === 'token'" id="git-token-form" class="grid gap-1" @submit.prevent="replaceToken">
          <label for="git-new-token" class="font-medium">New token</label>
          <Input
            id="git-new-token"
            v-model="token"
            v-focus
            type="password"
            autocomplete="off"
            required
            :disabled="working !== undefined"
            :aria-invalid="wrong?.field === 'token' || undefined"
            :aria-describedby="describedBy('token', true)"
          />
          <p v-if="wrong?.field === 'token'" id="git-token-wrong" role="alert" class="text-destructive">{{ wrong.text }}</p>
          <p id="git-token-hint" class="text-muted-foreground text-xs leading-snug">It stays in this browser, goes only to the host, and takes the place of the one before.</p>
        </form>
      </div>

      <div v-if="problem || (failing && shows !== 'asking')" class="grid justify-items-start gap-2">
        <p role="alert" class="text-destructive leading-snug">{{ problem ?? failing!.message }}</p>
        <template v-if="!problem && failing">
          <!-- The name in "another" is theirs as well, and stands in quotes in the sentence. -->
          <figure v-if="failing.words && failing.code !== 'another'" class="w-full">
            <figcaption class="text-muted-foreground text-xs">In the other side's words</figcaption>
            <blockquote class="border-l-2 pl-2.5 break-words">{{ failing.words }}</blockquote>
          </figure>
          <template v-if="otherKey">
            <dl class="grid gap-1">
              <dt class="text-muted-foreground text-xs">Accepted</dt>
              <dd class="font-mono text-xs break-all">{{ git?.hostKey }}</dd>
              <dt class="text-muted-foreground text-xs">Shown now</dt>
              <dd class="font-mono text-xs break-all">{{ otherKey }}</dd>
            </dl>
            <Button v-if="owner" variant="outline" size="sm" :disabled="busy" @click="accept(otherKey)">Accept the new key</Button>
          </template>
          <Button
            v-if="failing.code === 'another' && owner"
            variant="outline"
            size="sm"
            :disabled="busy"
            :aria-busy="working === 'file'"
            :class="{ 'disabled:opacity-100': working === 'file' }"
            @click="openFile"
          >
            <LoaderCircleIcon v-if="working === 'file'" class="animate-spin" aria-hidden="true" />
            Open it as a workspace of its own
          </Button>
        </template>
        <Button v-if="shows === 'nothing'" variant="outline" size="sm" :disabled="busy" @click="lookNow">Try again</Button>
      </div>

      <p v-if="shows === 'asking'" class="leading-snug">
        Disconnect? The file stays in the repository, and nothing more is sent or fetched. {{ withToken ? 'The token' : 'The key' }}, the notices below and the copies kept with them go.
      </p>

      <section v-if="git?.connected && notices.length > 0" aria-label="What did not fit" class="grid gap-2 border-t pt-3">
        <h3 class="font-medium">What did not fit</h3>
        <ul class="flex max-h-72 flex-col gap-3 overflow-y-auto">
          <li v-for="one in notices" :key="one.id"><BroughtNotice :workspace="workspace" :one="one" @failed="(text) => (opened ? (problem = text) : showError(text))" /></li>
        </ul>
      </section>

      <!-- In sight however long the notices are. -->
      <DialogFooter v-if="owner && shows !== 'nothing' && shows !== 'unconnected'" class="bg-muted sticky -bottom-4 gap-2">
        <template v-if="shows === 'place'">
          <Button variant="ghost" @click="opened = false">Cancel</Button>
          <Button type="submit" form="git-place" :disabled="busy" :aria-busy="working === 'next' || syncing" :class="{ 'disabled:opacity-100': working === 'next' || syncing }">
            <LoaderCircleIcon v-if="working === 'next' || syncing" class="animate-spin" aria-hidden="true" />
            {{ withToken ? 'Connect' : 'Next' }}
          </Button>
        </template>
        <template v-else-if="shows === 'key'">
          <Button variant="ghost" :disabled="busy" @click="back">Back</Button>
          <Button :disabled="busy" :aria-busy="syncing" :class="{ 'disabled:opacity-100': syncing }" @click="connect">
            <LoaderCircleIcon v-if="syncing" class="animate-spin" aria-hidden="true" />
            Connect
          </Button>
        </template>
        <template v-else-if="shows === 'asking'">
          <Button variant="ghost" :disabled="working === 'disconnect'" @click="asking = false">Keep it connected</Button>
          <Button variant="destructive" :disabled="working !== undefined" :aria-busy="working === 'disconnect'" :class="{ 'disabled:opacity-100': working === 'disconnect' }" @click="leave">
            <LoaderCircleIcon v-if="working === 'disconnect'" class="animate-spin" aria-hidden="true" />
            Disconnect
          </Button>
        </template>
        <template v-else-if="shows === 'token'">
          <Button variant="ghost" @click="((replacing = false), (token = ''))">Cancel</Button>
          <Button type="submit" form="git-token-form" :disabled="working !== undefined" :aria-busy="working === 'token'" :class="{ 'disabled:opacity-100': working === 'token' }">
            <LoaderCircleIcon v-if="working === 'token'" class="animate-spin" aria-hidden="true" />
            Replace token
          </Button>
        </template>
        <template v-else>
          <Button variant="ghost" class="sm:mr-auto" :disabled="working !== undefined" @click="asking = true">Disconnect</Button>
          <Button v-if="withToken" variant="outline" :disabled="working !== undefined" @click="replacing = true">Replace token</Button>
          <Button :disabled="syncing" :aria-busy="syncing" :class="{ 'disabled:opacity-100': syncing }" @click="syncNow">
            <LoaderCircleIcon v-if="syncing" class="animate-spin" aria-hidden="true" />
            Sync now
          </Button>
        </template>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
