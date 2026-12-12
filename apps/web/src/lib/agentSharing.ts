import { ref, shallowRef } from 'vue'
import { agentRelay } from './api'

// What the rest of the app knows of agent sharing (J7): whether the open workspace is shared
// with an agent, whether one has called yet, and the question that is asked before that
// workspace is left, which ends the sharing. The connection itself is `AgentConnectionDialog.vue`'s.

/**
 * This build can share a workspace with an agent: it has "Connect agent". The one place that
 * says so: the editor shows the button by it, and the tour (J63) has a step on it. Every build
 * with a relay for the agent's calls (`agentRelay`): the one with a server and the one for Cloudflare.
 */
export const agentSharingAvailable = agentRelay

/**
 * The open workspace is shared with an agent: an MCP client may call it, whether or not one has.
 * Leaving the workspace ends that, and is asked first.
 */
export const agentActive = ref(false)
/** An agent has called a tool since sharing began: from then on the chip says it is connected. */
export const agentCalled = ref(false)
/** When sharing ends by itself (`Date.now()`'s time), while it is on. */
export const agentSharingEnds = ref<number>()
/** How many tool calls of the agent are being worked on right now. */
export const agentCalls = ref(0)

/** The question whether to leave the workspace, while it is asked (`AgentPresence.vue` asks it). */
export const leaving = shallowRef<{ answer: (leave: boolean) => void }>()

/** Asks whether to leave. A question that is still open is answered with "stay" first. */
export function askToLeave(): Promise<boolean> {
  leaving.value?.answer(false)
  return new Promise((resolve) => {
    const asked = {
      answer(leave: boolean) {
        if (leaving.value === asked) leaving.value = undefined
        resolve(leave)
      },
    }
    leaving.value = asked
  })
}

type Place = { params: Record<string, unknown> }
/** Where an address is: in a workspace, in a shared session, or in neither. */
const placeOf = (route: Place) => route.params.workspace ?? route.params.room

/** Whether going from one address to another leaves the workspace; another diagram of it does not. */
export function leavesWorkspace(to: Place, from: Place): boolean {
  const here = placeOf(from)
  return here !== undefined && placeOf(to) !== here
}

/**
 * Whether the app may go from one address to another: while sharing with an agent, leaving the
 * workspace ends the sharing, and is asked first, whether or not an agent has called yet. `stillThere`: whether the workspace of an
 * address exists; one that was just deleted is left without a question.
 */
export async function mayLeave(to: Place, from: Place, stillThere: (place: string) => boolean): Promise<boolean> {
  if (!agentActive.value || !leavesWorkspace(to, from) || !stillThere(String(placeOf(from)))) return true
  return askToLeave()
}
