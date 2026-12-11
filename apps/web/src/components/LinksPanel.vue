<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { CheckIcon, CopyIcon, LoaderCircleIcon, RefreshCwIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { showError } from '../composables/useErrors'
import { api, failureText } from '../lib/api'

// Links to a workspace (J137), in "Share" for its owner: a link to give out instead of a name.
// Whoever opens the view link may look while it is on; whoever opens the invite link becomes a
// member, with the role chosen here. A new link stops the old one; so does turning it off.
const props = defineProps<{ workspace: string }>()
const router = useRouter()

type Kind = 'view' | 'invite'
type InviteRole = 'editor' | 'viewer'
type Link = { kind: Kind; role: InviteRole; token: string }
const KINDS: { kind: Kind; label: string; text: string }[] = [
  { kind: 'view', label: 'View link', text: 'Whoever signed in opens it may look at this workspace, while the link is on.' },
  { kind: 'invite', label: 'Invite link', text: 'Whoever signed in opens it becomes a member, with this role.' },
]

const links = ref<Partial<Record<Kind, Link>>>()
const inviteRole = ref<InviteRole>('viewer')
/** The press being worked on: one at a time. */
const working = ref<{ kind: Kind; what: 'make' | 'role' | 'off' }>()
const copied = ref<Kind>()

const path = () => `/workspaces/${props.workspace}/links`
const address = (link: Link) => new URL(router.resolve({ name: 'join', params: { token: link.token } }).href, window.location.origin).href

onMounted(async () => {
  try {
    const all = await api.get<Link[]>(path())
    links.value = Object.fromEntries(all.map((link) => [link.kind, link]))
    if (links.value.invite) inviteRole.value = links.value.invite.role
  } catch (failure) {
    links.value = {}
    showError(failureText(failure))
  }
})

async function work(kind: Kind, what: 'make' | 'role' | 'off', job: () => Promise<void>) {
  if (working.value) return
  working.value = { kind, what }
  try {
    await job()
  } catch (failure) {
    showError(failureText(failure))
  } finally {
    working.value = undefined
  }
}

const make = (kind: Kind) =>
  work(kind, 'make', async () => {
    const link = await api.post<Link>(path(), kind === 'invite' ? { kind, role: inviteRole.value } : { kind })
    links.value = { ...links.value, [kind]: link }
  })

const turnOff = (kind: Kind) =>
  work(kind, 'off', async () => {
    await api.delete(`${path()}/${kind}`)
    const { [kind]: _gone, ...rest } = links.value ?? {}
    links.value = rest
  })

function setRole(role: InviteRole) {
  const before = inviteRole.value
  inviteRole.value = role
  const link = links.value?.invite
  if (!link) return
  void work('invite', 'role', async () => {
    try {
      await api.patch(`${path()}/invite`, { role })
      links.value = { ...links.value, invite: { ...link, role } }
    } catch (failure) {
      inviteRole.value = before
      throw failure
    }
  })
}

async function copy(link: Link) {
  try {
    await navigator.clipboard.writeText(address(link))
    copied.value = link.kind
    setTimeout(() => (copied.value = undefined), 2000)
  } catch {
    showError('The browser did not let the link be copied. Select it in its field and copy it by hand.')
  }
}

const busyWith = (kind: Kind, what: 'make' | 'role' | 'off') => working.value?.kind === kind && working.value.what === what
</script>

<template>
  <section aria-label="Links" class="flex flex-col gap-3 border-t pt-3">
    <p v-if="links === undefined" role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
      <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
      Loading the links
    </p>
    <template v-else>
      <div v-for="one in KINDS" :key="one.kind" role="group" :aria-label="one.label" class="flex flex-col gap-1.5" :aria-busy="working?.kind === one.kind">
        <div class="flex items-center gap-2">
          <p class="flex-1 text-sm font-medium">{{ one.label }}</p>
          <select
            v-if="one.kind === 'invite'"
            :value="inviteRole"
            aria-label="Invite role"
            title="What whoever opens the invite link may do"
            :disabled="working !== undefined"
            class="border-input bg-background h-8 rounded-lg border px-1.5 text-sm outline-none"
            @change="setRole(($event.target as HTMLSelectElement).value as InviteRole)"
          >
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
          </select>
        </div>
        <p class="text-muted-foreground text-xs leading-snug">{{ one.text }}</p>
        <div v-if="links[one.kind]" class="flex items-center gap-1">
          <Input readonly :aria-label="one.label" :model-value="address(links[one.kind]!)" class="h-8 min-w-0 flex-1 text-xs" @focus="($event.target as HTMLInputElement).select()" />
          <Button
            variant="outline"
            size="icon"
            :aria-label="copied === one.kind ? 'Copied' : `Copy ${one.label.toLowerCase()}`"
            :title="copied === one.kind ? 'Copied' : `Copy ${one.label.toLowerCase()}`"
            @click="copy(links[one.kind]!)"
          >
            <CheckIcon v-if="copied === one.kind" aria-hidden="true" />
            <CopyIcon v-else aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            :aria-label="`New ${one.label.toLowerCase()}`"
            title="Make a new link: the old one stops working"
            :disabled="working !== undefined"
            :aria-busy="busyWith(one.kind, 'make')"
            :class="{ 'disabled:opacity-100': busyWith(one.kind, 'make') }"
            @click="make(one.kind)"
          >
            <LoaderCircleIcon v-if="busyWith(one.kind, 'make')" class="animate-spin" aria-hidden="true" />
            <RefreshCwIcon v-else aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            :aria-label="`Turn off ${one.label.toLowerCase()}`"
            title="Turn the link off: it stops working"
            :disabled="working !== undefined"
            :aria-busy="busyWith(one.kind, 'off')"
            :class="{ 'disabled:opacity-100': busyWith(one.kind, 'off') }"
            @click="turnOff(one.kind)"
          >
            <LoaderCircleIcon v-if="busyWith(one.kind, 'off')" class="animate-spin" aria-hidden="true" />
            <XIcon v-else aria-hidden="true" />
          </Button>
        </div>
        <Button
          v-else
          variant="outline"
          size="sm"
          :disabled="working !== undefined"
          :aria-busy="busyWith(one.kind, 'make')"
          :class="{ 'disabled:opacity-100': busyWith(one.kind, 'make') }"
          @click="make(one.kind)"
        >
          <LoaderCircleIcon v-if="busyWith(one.kind, 'make')" class="animate-spin" aria-hidden="true" />
          Create {{ one.label.toLowerCase() }}
        </Button>
      </div>
    </template>
  </section>
</template>
