<script setup lang="ts">
import { onMounted, ref, shallowRef, useId } from 'vue'
import { LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useBusy } from '../composables/useBusy'
import { api, failureText } from '../lib/api'
import { vFocus } from '../lib/focus'
import CodeCopy from './CodeCopy.vue'

// What is in "Access tokens" (J201): a new one, told once, and those there are.
interface AccessToken {
  id: string
  name: string
  /** Else it only reads. */
  mayChange: boolean
  expiresAt: string
  lastUsedAt: string | null
  /** In the answer to who made it, and never again. */
  token?: string
}

const tokens = shallowRef<AccessToken[]>()
const problem = ref('')
const { busy: looking, run: look } = useBusy()
const load = () =>
  look(async () => {
    problem.value = ''
    try {
      tokens.value = await api.get<AccessToken[]>('/me/tokens')
    } catch (failure) {
      problem.value = failureText(failure)
    }
  })
onMounted(load)

// Which name, what for and how long; the new one stays in sight until the dialog is closed or another is made.
const name = ref('')
const days = ref<number | string>(90)
const may = ref<'read' | 'change'>('read')
const wrong = ref('')
const made = shallowRef<AccessToken>()
const url = new URL('/mcp', location.href).href
const urlField = useId()
const tokenField = useId()
const { busy: making, run: runMaking } = useBusy()
const make = () =>
  runMaking(async () => {
    wrong.value = ''
    try {
      const token = await api.post<AccessToken>('/me/tokens', { name: name.value.trim(), days: Number(days.value), mayChange: may.value === 'change' })
      made.value = token
      tokens.value = [token, ...(tokens.value ?? [])]
      name.value = ''
      may.value = 'read'
    } catch (failure) {
      wrong.value = failureText(failure)
    }
  })

// Its agent is shut out at once and for good: asked once more.
const asked = ref<string>()
const notRevoked = ref('')
const { busy: revoking, run: runRevoking } = useBusy()
function ask(token?: AccessToken) {
  asked.value = token?.id
  notRevoked.value = ''
}
const revoke = ({ id }: AccessToken) =>
  runRevoking(async () => {
    notRevoked.value = ''
    try {
      await api.delete(`/me/tokens/${id}`)
      tokens.value = tokens.value?.filter((one) => one.id !== id)
      if (made.value?.id === id) made.value = undefined
      ask()
    } catch (failure) {
      notRevoked.value = failureText(failure)
    }
  })

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const on = (at: string) => day.format(new Date(at))
const selectAll = (event: FocusEvent) => (event.target as HTMLInputElement).select()
</script>

<template>
  <form class="grid min-w-0 gap-3" :aria-busy="making" @submit.prevent="make">
    <div class="flex flex-wrap items-end gap-3">
      <label class="flex min-w-40 flex-1 flex-col gap-1.5 text-sm font-medium">
        Name
        <Input v-model="name" v-focus required maxlength="200" placeholder="Agent on my laptop" autocomplete="off" class="h-9" />
      </label>
      <label class="flex w-40 flex-col gap-1.5 text-sm font-medium">
        It may
        <select v-model="may" class="form-select h-9">
          <option value="read">Only read</option>
          <option value="change">Read and change</option>
        </select>
      </label>
      <label class="flex w-36 flex-col gap-1.5 text-sm font-medium">
        Ends after (days)
        <Input v-model="days" type="number" min="1" max="365" required class="h-9" />
      </label>
      <Button type="submit" class="h-9" :disabled="making" :aria-busy="making">
        <LoaderCircleIcon v-if="making" class="animate-spin" aria-hidden="true" />
        Make token
      </Button>
    </div>
    <p v-if="may === 'change'" role="status" class="text-muted-foreground text-xs leading-snug">
      Its agent changes every workspace that you can edit. The history has each change as yours, by an agent, and you can undo it.
    </p>
    <p v-if="wrong" role="alert" class="text-destructive text-sm leading-snug">{{ wrong }}</p>
  </form>

  <section v-if="made" class="bg-muted/50 grid min-w-0 gap-3 rounded-md border p-3" aria-label="Your new token">
    <p role="status" class="text-sm leading-snug">Give these to your MCP client. Copy the token now: it is not shown again.</p>
    <div class="flex flex-col gap-1.5">
      <label :for="urlField" class="text-sm font-medium">MCP URL</label>
      <div class="flex items-center gap-1.5">
        <Input :id="urlField" :model-value="url" readonly spellcheck="false" class="min-w-0 flex-1" @focus="selectAll" />
        <CodeCopy :code="() => url" label="URL" />
      </div>
    </div>
    <div class="flex flex-col gap-1.5">
      <label :for="tokenField" class="text-sm font-medium">Bearer token</label>
      <div class="flex items-center gap-1.5">
        <!-- Masked: this dialog may be on a shared screen. Copy takes it whole all the same. -->
        <Input :id="tokenField" :model-value="made.token" type="password" readonly spellcheck="false" autocomplete="off" class="min-w-0 flex-1 font-mono text-xs" @focus="selectAll" />
        <CodeCopy :code="() => made?.token ?? ''" label="token" />
      </div>
    </div>
  </section>

  <section class="grid min-w-0 gap-2 border-t pt-3" aria-label="Your tokens" :aria-busy="looking || revoking">
    <div v-if="problem" class="grid justify-items-start gap-2">
      <p role="alert" class="text-destructive text-sm leading-snug">{{ problem }}</p>
      <Button variant="outline" size="sm" @click="load">Try again</Button>
    </div>
    <p v-else-if="!tokens" role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
      <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
      Looking for your tokens
    </p>
    <p v-else-if="tokens.length === 0" class="text-muted-foreground text-sm">You have no tokens.</p>
    <ul v-else class="grid min-w-0 gap-2">
      <li v-for="token in tokens" :key="token.id" class="grid min-w-0 gap-1.5 text-sm">
        <div class="flex min-w-0 items-center gap-2">
          <div class="min-w-0 flex-1">
            <p class="truncate font-medium">{{ token.name }}</p>
            <p class="text-muted-foreground text-xs">
              {{ token.mayChange ? 'Reads and changes' : 'Only reads' }} · {{ Date.parse(token.expiresAt) > Date.now() ? 'Ends' : 'Ended' }} {{ on(token.expiresAt) }} · {{ token.lastUsedAt ? `Last used ${on(token.lastUsedAt)}` : 'Never used' }}
            </p>
          </div>
          <Button v-if="asked !== token.id" variant="outline" size="sm" :disabled="revoking" :aria-label="`Revoke ${token.name}`" @click="ask(token)">Revoke</Button>
        </div>
        <div v-if="asked === token.id" class="flex flex-wrap items-center gap-2">
          <p class="min-w-40 flex-1 leading-snug">Once revoked, its agent can do nothing. What it changed stays.</p>
          <Button variant="ghost" size="sm" :disabled="revoking" @click="ask()">Keep</Button>
          <Button variant="destructive" size="sm" :disabled="revoking" :aria-busy="revoking" @click="revoke(token)">
            <LoaderCircleIcon v-if="revoking" class="animate-spin" aria-hidden="true" />
            Revoke
          </Button>
          <p v-if="notRevoked" role="alert" class="text-destructive w-full leading-snug">{{ notRevoked }}</p>
        </div>
      </li>
    </ul>
    <p class="text-muted-foreground text-xs leading-snug">
      A new password of your own does not end your tokens: revoke those you do not trust any more. They end when an admin gives you a new password.
    </p>
  </section>
</template>
