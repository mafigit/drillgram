<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { EyeIcon, EyeOffIcon, LoaderCircleIcon, PlugIcon } from '@lucide/vue'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import CodeCopy from './CodeCopy.vue'
import { useBusy } from '../composables/useBusy'
import { showError } from '../composables/useErrors'
import { connectAgent, sharingEndedNotice } from '../lib/agentConnection'
import { loadAgentHelp } from '../lib/agentHelp'
import type { AgentConnection } from '../lib/agentConnection'
import type { AgentTool } from '../lib/agentProtocol'
import { agentActive, agentCalled, agentCalls, agentSharingEnds } from '../lib/agentSharing'
import { browserOnly } from '../lib/api'
import { renderMarkdown } from '../lib/markdown'

const props = defineProps<{ runTool: (tool: AgentTool, signal: AbortSignal) => Promise<Record<string, unknown>> }>()
const open = ref(false)
const connection = shallowRef<AgentConnection>()
// The token is masked: this dialog is often on a shared screen. Copy takes it whole all the same.
const tokenShown = ref(false)
const urlField = useId()
const tokenField = useId()
const { busy, run } = useBusy()
let sharing: AbortController | undefined

// Agents may come in whenever this browser has Drillgram open: the tab shares as soon as a
// workspace opens, and again when its hour is up. Kept in this browser alone. Behind a proxy
// that names the user (an MCP portal) the agent needs no token, so nothing has to be copied.
const ALWAYS = 'drillgram.agentAlways'
function remembered(): boolean {
  try {
    return window.localStorage.getItem(ALWAYS) === '1'
  } catch {
    return false // No storage (a private window): as long as the page.
  }
}
const always = ref(remembered())
watch(always, (now) => {
  try {
    if (now) window.localStorage.setItem(ALWAYS, '1')
    else window.localStorage.removeItem(ALWAYS)
  } catch {
    // As above.
  }
  if (now && !connection.value && !busy.value) start()
}, { flush: 'sync' })

// How agents reach this deployment, in its own words, where its operator set them
// (DRILLGRAM_AGENT_HELP, the Worker's AGENT_HELP): an MCP portal in front makes the app's own
// steps wrong. Asked once, when somebody goes for the button (pointer, focus or open), never
// before: a page that nobody shares from asks nothing (J62). Until the answer is there the
// dialog says neither the app's steps nor the deployment's.
const help = ref<string>()
const helpAsked = ref(false)
const helpKnown = ref(false)
function askHelp() {
  if (helpAsked.value) return
  helpAsked.value = true
  void loadAgentHelp().then((said) => {
    help.value = said === undefined ? undefined : renderMarkdown(said)
    helpKnown.value = true
  })
}
watch(open, (now) => {
  if (now) askHelp()
})
onMounted(() => {
  if (always.value) start()
})

const clients = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'Codex' },
  { id: 'claudeCode', label: 'Claude Code' },
] as const

const tokenPrompt = [
  "printf 'Drillgram bearer token: '",
  'IFS= read -rs DRILLGRAM_MCP_TOKEN',
  "printf '\\n'",
  'export DRILLGRAM_MCP_TOKEN',
].join('\n')

function shellQuote(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'"
}

const commands = computed(() => {
  const url = connection.value?.url ?? ''
  const claudeConfig = JSON.stringify({
    type: 'http',
    url,
    headers: { Authorization: 'Bearer ${DRILLGRAM_MCP_TOKEN}' },
  })
  return [
    { client: 'codex', add: 'codex mcp add drillgram --url ' + shellQuote(url) + ' --bearer-token-env-var DRILLGRAM_MCP_TOKEN', run: 'codex' },
    { client: 'claudeCode', add: 'claude mcp add-json --scope local drillgram ' + shellQuote(claudeConfig), run: 'claude' },
  ]
})

/**
 * A tool call of the agent, counted while it runs: the chip says that the agent is at work. The
 * first is the sign that an agent is connected: the relay's socket opens long before.
 */
const runTool: typeof props.runTool = async (tool, signal) => {
  agentCalled.value = true
  agentCalls.value++
  try {
    return await props.runTool(tool, signal)
  } finally {
    agentCalls.value--
  }
}

function start() {
  void run(async () => {
    const attempt = new AbortController()
    sharing = attempt
    try {
      connection.value = await connectAgent(runTool, (reason) => {
        if (sharing !== attempt) return
        stop()
        const notice = sharingEndedNotice(reason, always.value)
        if (notice) showError(notice)
        else start()
      }, attempt.signal)
      // The rest of the app knows: a chip says so, and leaving the workspace asks first.
      if (sharing === attempt) {
        agentActive.value = true
        agentSharingEnds.value = connection.value.ends
      }
    } catch {
      if (sharing !== attempt) return
      stop()
      showError('Could not start agent sharing. Check your connection and try again.')
    }
  })
}

function stop() {
  const current = sharing
  sharing = undefined
  current?.abort()
  connection.value = undefined
  tokenShown.value = false
  agentActive.value = false
  agentCalled.value = false
  agentSharingEnds.value = undefined
}

onBeforeUnmount(stop)
</script>

<template>
  <Dialog v-model:open="open">
    <DialogTrigger as-child>
      <Button
        variant="ghost"
        size="icon"
        :aria-label="connection ? 'Agent sharing active' : 'Connect agent'"
        :title="connection ? 'Agent sharing active' : 'Connect agent: an AI agent reads and changes this workspace with you, over MCP'"
        :class="{ 'bg-accent': connection }"
        @pointerenter="askHelp"
        @focus="askHelp"
      >
        <PlugIcon aria-hidden="true" />
      </Button>
    </DialogTrigger>
    <DialogContent class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg" :aria-busy="busy">
      <DialogHeader>
        <DialogTitle>Connect agent</DialogTitle>
        <!-- eslint-disable-next-line vue/no-v-html -- lib/markdown.ts makes it safe -->
        <div v-if="help" class="agent-help text-sm leading-relaxed" v-html="help" />
        <DialogDescription v-if="help || !helpKnown">
          Your agent can delete boxes and move through the undo history. Sharing lasts up to one hour or until this workspace closes.
        </DialogDescription>
        <DialogDescription v-else-if="helpKnown">
          Let your MCP client read and edit this workspace through {{ browserOnly ? 'Cloudflare' : 'this server' }}. It can delete boxes and
          move through the undo history. Sharing lasts up to one hour or until this workspace closes.
        </DialogDescription>
      </DialogHeader>
      <template v-if="connection">
        <div class="flex flex-col gap-1.5">
          <label :for="urlField" class="text-sm font-medium">MCP URL</label>
          <div class="flex items-center gap-1.5">
            <Input :id="urlField" :model-value="connection.url" readonly spellcheck="false" class="min-w-0 flex-1" @focus="(event: FocusEvent) => (event.target as HTMLInputElement).select()" />
            <CodeCopy :code="() => connection?.url ?? ''" label="URL" />
          </div>
        </div>
        <div class="flex flex-col gap-1.5">
          <label :for="tokenField" class="text-sm font-medium">Bearer token</label>
          <div class="flex items-center gap-1.5">
            <Input
              :id="tokenField"
              :model-value="connection.token"
              :type="tokenShown ? 'text' : 'password'"
              readonly
              spellcheck="false"
              autocomplete="off"
              class="min-w-0 flex-1 font-mono text-xs"
              @focus="(event: FocusEvent) => (event.target as HTMLInputElement).select()"
            />
            <Button
              type="button"
              variant="outline"
              size="xs"
              class="pointer-coarse:h-8 pointer-coarse:px-2.5"
              :aria-label="tokenShown ? 'Hide token' : 'Show token'"
              :title="tokenShown ? 'Hide the token' : 'Show the token'"
              :aria-pressed="tokenShown"
              @click="tokenShown = !tokenShown"
            >
              <EyeOffIcon v-if="tokenShown" aria-hidden="true" />
              <EyeIcon v-else aria-hidden="true" />
              {{ tokenShown ? 'Hide' : 'Show' }}
            </Button>
            <CodeCopy :code="() => connection?.token ?? ''" label="token" />
          </div>
        </div>
        <section v-if="helpKnown && !help" class="flex min-w-0 flex-col gap-2 border-t pt-3">
          <h3 class="font-semibold">How to connect</h3>
          <TabsRoot default-value="claude">
            <TabsList aria-label="MCP clients" class="flex gap-1 border-b pb-1">
              <TabsTrigger
                v-for="client in clients"
                :key="client.id"
                :value="client.id"
                class="text-muted-foreground data-[state=active]:bg-accent data-[state=active]:text-foreground focus-visible:ring-ring rounded-md px-2.5 py-1 font-medium focus-visible:ring-2"
              >
                {{ client.label }}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="claude" class="flex flex-col gap-2 pt-3">
              <p>Use the deployed HTTPS URL for Claude on the web or desktop.</p>
              <ol class="flex list-decimal flex-col gap-1 pl-5">
                <li>In <strong>Customize → Connectors</strong>, select <strong>Add custom connector</strong>.</li>
                <li>Name it Drillgram and paste the MCP URL above.</li>
                <li>Choose <strong>No sign-in</strong> and open <strong>Request headers</strong>.</li>
                <li>Add <code>Authorization</code> with <code>Bearer</code>, a space, and the token above.</li>
                <li>Save the connector and turn it on in your chat.</li>
              </ol>
              <p class="text-muted-foreground">If Request headers is missing, use the Claude Code tab.</p>
            </TabsContent>
            <TabsContent v-for="command in commands" :key="command.client" :value="command.client" class="pt-3">
              <p>In Bash or Zsh, run this block and paste the token when prompted. Use the same terminal for the next block.</p>
              <div class="code-block">
                <pre><code>{{ tokenPrompt }}</code></pre>
                <div class="code-block-copy"><CodeCopy :code="() => tokenPrompt" /></div>
              </div>
              <p class="mt-2">Add Drillgram once. Run the last line to start the client with the current token.</p>
              <div class="code-block">
                <pre><code>{{ command.add + '\n' + command.run }}</code></pre>
                <div class="code-block-copy"><CodeCopy :code="() => command.add + '\n' + command.run" /></div>
              </div>
              <p class="mt-2">Type <code>/mcp</code> in the client to check the connection.</p>
            </TabsContent>
          </TabsRoot>
        </section>
      </template>
      <label class="flex items-center gap-2 text-sm">
        <input v-model="always" type="checkbox" class="accent-primary size-4" />
        Let agents in whenever Drillgram is open here
      </label>
      <DialogFooter>
        <Button v-if="connection" variant="outline" @click="stop">Stop sharing</Button>
        <Button v-else :disabled="busy" :aria-busy="busy" @click="start">
          <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
          Start sharing
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.agent-help :deep(p + p),
.agent-help :deep(p + ul),
.agent-help :deep(p + ol),
.agent-help :deep(ul + p),
.agent-help :deep(ol + p) {
  margin-top: 0.5rem;
}
.agent-help :deep(ul) {
  list-style: disc;
  padding-left: 1.25rem;
}
.agent-help :deep(ol) {
  list-style: decimal;
  padding-left: 1.25rem;
}
.agent-help :deep(strong) {
  font-weight: 600;
}
.agent-help :deep(a) {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.agent-help :deep(code) {
  font-family: var(--font-mono);
  font-size: 0.85em;
}
.agent-help :deep(pre) {
  margin-top: 0.5rem;
  border-radius: var(--radius-sm);
  background: var(--muted);
  padding: 0.625rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 0.75rem;
}
</style>
