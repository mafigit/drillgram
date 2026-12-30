package api

import (
	"bufio"
	"encoding/json"
	"regexp"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"

	"github.com/mafigit/drillgram/apps/server/internal/agent"
)

// An agent changes the open diagram (J7): the tab that shares opens a WebSocket here, and the
// agent's MCP client talks to /mcp with the token the tab gave its user. The same as the
// Worker of the app without a server does (apps/web/worker/index.ts), with the same answers,
// so that one web app works with both. The tab must be signed in; /mcp knows the token only.

// What a tab's answer may be at most: an exported PNG goes this way.
const agentMessageLimit = 32 << 20

var bearer = regexp.MustCompile(`(?i)^Bearer ([a-f0-9]{64})$`)

// plain answers in words, as the Worker answers what is not MCP.
func plain(c fiber.Ctx, status int, text string) error {
	return c.Status(status).SendString(text)
}

// agentHelp says how an agent reaches this deployment, in its own words (DRILLGRAM_AGENT_HELP),
// or null: "Connect agent" then shows the app's steps. As the Worker does (worker/agentHelp.ts).
// Only to somebody signed in; anybody else is told null, not refused: a refusal would be an
// error in the browser's console.
func (s *server) agentHelp(c fiber.Ctx) error {
	if _, ok := asker(c); !ok || s.cfg.AgentHelp == "" {
		return c.JSON(fiber.Map{"help": nil})
	}
	return c.JSON(fiber.Map{"help": s.cfg.AgentHelp})
}

// agentSocket is the tab's side: GET /api/agent/socket, a WebSocket with the subprotocols
// drillgram-agent and the tab's secret.
func (s *server) agentSocket(c fiber.Ctx) error {
	if origin := c.Get(fiber.HeaderOrigin); origin == "" || !s.isOwnOrigin(c, origin) {
		return plain(c, fiber.StatusForbidden, "Origin not allowed.")
	}
	if !isUpgrade(c) {
		return plain(c, fiber.StatusUpgradeRequired, "WebSocket required.")
	}
	protocols := strings.Split(c.Get(fiber.HeaderSecWebSocketProtocol), ",")
	for i := range protocols {
		protocols[i] = strings.TrimSpace(protocols[i])
	}
	if len(protocols) != 2 || protocols[0] != agent.Protocol || !agent.Credential.MatchString(protocols[1]) {
		return plain(c, fiber.StatusUnauthorized, "Invalid sharing credential.")
	}
	// The token is the hash of the secret, the session's key the hash of the token.
	key := agent.Hash(agent.Hash(protocols[1]))
	asking, _ := asker(c)
	session, ok := s.agents.Reserve(key, asking.user.ID)
	if !ok {
		return plain(c, fiber.StatusConflict, "A tab is already sharing this session.")
	}
	err := s.upgrade(c, []string{agent.Protocol}, agentMessageLimit,
		func(tab *socket) { session.Open(tab) },
		func(_ *socket, text []byte) { session.Receive(text) },
		nil,
		func() { session.Closed() })
	if err != nil {
		session.Closed()
	}
	return err
}

// What an agent the proxy names is told when no tab of its user shares.
const noTab = "No Drillgram tab of yours is open for agents. Open Drillgram in a browser and let agents work in it."

// mcp is the agent's side: the MCP endpoint, for the bearer token of a tab that shares, or for
// a user the proxy in front names (an MCP portal), whose newest tab that shares gets the calls.
// A user without such a tab is answered all the same, so that the portal stays connected.
func (s *server) mcp(c fiber.Ctx) error {
	if origin := c.Get(fiber.HeaderOrigin); origin != "" && !s.isOwnOrigin(c, origin) {
		return plain(c, fiber.StatusForbidden, "Origin not allowed.")
	}
	var session *agent.Session
	if token := bearer.FindStringSubmatch(c.Get(fiber.HeaderAuthorization)); token != nil {
		session, _ = s.agents.Live(agent.Hash(token[1]))
	}
	if session == nil {
		// A session cookie is no way in: a page could send it without its user knowing.
		asking, ok := asker(c)
		if !ok || asking.by == "session" {
			return unpaired(c)
		}
		session, _ = s.agents.Newest(asking.user.ID)
	}
	var forward agent.Forward = func(string, json.RawMessage) func() agent.Reply {
		return func() agent.Reply { return agent.Reply{Error: noTab, Failed: true} }
	}
	var done <-chan struct{}
	if session != nil {
		forward, done = session.Forward, session.Done()
	}
	return answerMCP(c, agent.TabTools, forward, done)
}

// answerMCP answers a request to /mcp of an agent that is offered these tools, which forward runs. A stream it opens goes on until
// done, or until the agent goes.
func answerMCP(c fiber.Ctx, tools *agent.Tools, forward agent.Forward, done <-chan struct{}) error {
	answer := agent.Serve(c.Method(), func(name string) string { return c.Get(name) }, c.Body(), tools, forward)
	for _, header := range answer.Header {
		c.Set(header[0], header[1])
	}
	c.Status(answer.Status)
	if answer.Parts != nil {
		return sendParts(c, answer.Parts, answer.Sent)
	}
	if !answer.Stream {
		return c.Send(answer.Body)
	}
	// An event stream that, after what it says first, says nothing but that it is there, until
	// the tab stops sharing (or, without a tab, until the agent goes).
	return c.SendStreamWriter(func(w *bufio.Writer) {
		if _, err := w.Write(answer.Body); err != nil || w.Flush() != nil {
			return
		}
		ticker := time.NewTicker(agent.KeepAlive * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				if _, err := w.WriteString(": keepalive\n\n"); err != nil {
					return
				}
				if err := w.Flush(); err != nil {
					return
				}
			}
		}
	})
}

func unpaired(c fiber.Ctx) error {
	c.Set(fiber.HeaderWWWAuthenticate, "Bearer")
	return plain(c, fiber.StatusUnauthorized, "No active Drillgram tab matches this bearer token. Start sharing in Drillgram.")
}
