package api

import (
	"bufio"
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
	session, ok := s.agents.Reserve(key)
	if !ok {
		return plain(c, fiber.StatusConflict, "A tab is already sharing this session.")
	}
	err := upgrade(c, []string{agent.Protocol}, agentMessageLimit,
		func(tab *socket) { session.Open(tab) },
		func(_ *socket, text []byte) { session.Receive(text) },
		nil,
		func() { session.Closed() })
	if err != nil {
		session.Closed()
	}
	return err
}

// mcp is the agent's side: the MCP endpoint, for the bearer token of a tab that shares.
func (s *server) mcp(c fiber.Ctx) error {
	if origin := c.Get(fiber.HeaderOrigin); origin != "" && !s.isOwnOrigin(c, origin) {
		return plain(c, fiber.StatusForbidden, "Origin not allowed.")
	}
	token := bearer.FindStringSubmatch(c.Get(fiber.HeaderAuthorization))
	if token == nil {
		return unpaired(c)
	}
	session, ok := s.agents.Live(agent.Hash(token[1]))
	if !ok {
		return unpaired(c)
	}
	answer := agent.Serve(c.Method(), func(name string) string { return c.Get(name) }, c.Body(), session.Forward)
	for _, header := range answer.Header {
		c.Set(header[0], header[1])
	}
	c.Status(answer.Status)
	if !answer.Stream {
		return c.Send(answer.Body)
	}
	// An event stream that says nothing but that it is there, until the tab stops sharing.
	done := session.Done()
	return c.SendStreamWriter(func(w *bufio.Writer) {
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
