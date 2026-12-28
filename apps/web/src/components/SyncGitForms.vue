<script setup lang="ts">
import { computed } from 'vue'
import { CheckIcon, CopyIcon, LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useBroughtNotices } from '../composables/useBroughtNotices'
import { showError } from '../composables/useErrors'
import type { GitDialog, GitField } from '../composables/useGitDialog'
import { agoWords } from '../lib/agoWords'
import { vFocus } from '../lib/focus'
import BroughtNotice from './BroughtNotice.vue'

// What is in "Sync with git…" (J199): where to, the key to let in or the token, and how it stands. What it asks for
// is composables/useGitDialog.ts, which stays while the dialog is closed.
const props = defineProps<{ workspace: string; owner: boolean; state: GitDialog }>()

const {
  git,
  withToken,
  shows,
  place,
  token,
  syncing,
  busy,
  failing,
  otherKey,
  host,
  next,
  connect,
  syncNow,
  accept,
  replaceToken,
  leave,
  openFile,
  back,
  copied,
  copyKey,
  lookNow,
  looking,
  problem,
  wrong,
  asking,
  replacing,
  working,
  opened,
} = props.state
const { notices } = useBroughtNotices()

const TITLE: Record<GitField, string> = { repository: 'Repository', branch: 'Branch', file: 'File', token: 'Token' }
const fields = computed(() => [
  { name: 'repository' as const, hint: withToken.value ? 'Its web address, as https://…' : 'Its SSH address, as git@… or ssh://…' },
  { name: 'branch' as const, hint: undefined },
  { name: 'file' as const, hint: 'Where the workspace is kept in the repository' },
])
/** What a token needs, no more; of both hosts, as the host is known only once its address was typed. */
const RIGHTS = 'What it needs at GitHub: "Contents", read and write, for this one repository; at GitLab: the scope "api" and the role Developer.'
const describedBy = (field: GitField, hint: boolean) => [wrong.value?.field === field && `git-${field}-wrong`, hint && `git-${field}-hint`].filter(Boolean).join(' ') || undefined
</script>

<template>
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
          It stays in this browser and goes only to the host. {{ RIGHTS }} A personal token of GitLab reaches all your projects: take a project's token where you can.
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
      <p id="git-token-hint" class="text-muted-foreground text-xs leading-snug">It stays in this browser, goes only to the host, and takes the place of the one before. {{ RIGHTS }}</p>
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
</template>
