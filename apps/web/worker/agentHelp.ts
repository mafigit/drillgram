/** What the Worker is told of how agents reach it: its variable AGENT_HELP (`wrangler.jsonc`). */
export interface AgentHelpEnv {
  AGENT_HELP?: string
}

/**
 * GET /api/agent/help: how an agent reaches this deployment, in its own words (Markdown), or
 * null for the app's own steps in "Connect agent". As the server answers with
 * DRILLGRAM_AGENT_HELP (`apps/server/internal/api/agent.go`).
 */
export function answerAgentHelp(env: AgentHelpEnv): Response {
  const help = env.AGENT_HELP?.trim() || null
  return Response.json({ help })
}
