/** Where the server and the Worker say how an agent reaches this deployment. */
export const AGENT_HELP_PATH = '/api/agent/help'
/** How long "Connect agent" waits for it before it shows the app's own steps. */
export const HELP_WAIT_MS = 3_000

/**
 * How an agent reaches this deployment, in its own words (Markdown): set by whoever runs it
 * (DRILLGRAM_AGENT_HELP on the server, AGENT_HELP on the Worker), where something in front (an
 * MCP portal) changes how agents connect. Undefined: "Connect agent" shows the app's own steps,
 * also when nobody answers as asked (an older server, no network).
 */
export async function loadAgentHelp(fetcher: typeof fetch = fetch): Promise<string | undefined> {
  try {
    // The dialog waits for this: an answer that does not come is none.
    const answer = await fetcher(AGENT_HELP_PATH, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(HELP_WAIT_MS) })
    if (!answer.ok || !answer.headers.get('Content-Type')?.includes('application/json')) return undefined
    const { help } = (await answer.json()) as { help?: unknown }
    return typeof help === 'string' && help.trim() !== '' ? help : undefined
  } catch {
    return undefined
  }
}
