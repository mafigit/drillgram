package api_test

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/fasthttp/websocket"

	"github.com/mafigit/drillgram/apps/server/internal/config"
)

// J7: an agent changes the open diagram. The tab that shares opens a WebSocket to the server,
// the agent's MCP client talks to /mcp with the token, and the server passes the calls on, as
// the Worker of the app without a server does (apps/web/worker/).

func sha(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])
}

// tab is a browser tab that shares its workspace with an agent.
type tab struct {
	t      *testing.T
	conn   *websocket.Conn
	secret string
	// token is what the user gives the agent: the hash of the tab's secret.
	token string
}

type agentCall struct {
	ID   string `json:"id"`
	Tool struct {
		Name string          `json:"name"`
		Args json.RawMessage `json:"args"`
	} `json:"tool"`
}

func newSecret(t *testing.T) string {
	t.Helper()
	bytes := make([]byte, 32)
	if _, err := rand.Read(bytes); err != nil {
		t.Fatal(err)
	}
	return hex.EncodeToString(bytes)
}

// share opens the agent socket of a signed-in browser.
func share(t *testing.T, c *client, address string) *tab {
	t.Helper()
	secret := newSecret(t)
	conn, answer, err := c.dial(address, "/api/agent/socket", nil, "drillgram-agent", secret)
	if err != nil {
		status := 0
		if answer != nil {
			status = answer.StatusCode
		}
		t.Fatalf("the tab could not share: %d %v", status, err)
	}
	t.Cleanup(func() { conn.Close() })
	if conn.Subprotocol() != "drillgram-agent" {
		t.Fatalf("the server took the subprotocol %q", conn.Subprotocol())
	}
	return &tab{t: t, conn: conn, secret: secret, token: sha(secret)}
}

// call is the next call the tab is sent.
func (tb *tab) call() agentCall {
	tb.t.Helper()
	got := next(tb.t, tb.conn)
	if got.closed != nil {
		tb.t.Fatalf("the tab's socket was closed: %v", got.closed)
	}
	var call agentCall
	if err := json.Unmarshal([]byte(got.text), &call); err != nil || call.ID == "" {
		tb.t.Fatalf("the tab got no call: %s", got.text)
	}
	return call
}

func (tb *tab) answer(id string, reply map[string]any) {
	tb.t.Helper()
	reply["id"] = id
	if err := tb.conn.WriteMessage(websocket.TextMessage, []byte(encode(tb.t, reply))); err != nil {
		tb.t.Fatal(err)
	}
}

// mcpAnswer is what /mcp answered.
type mcpAnswer struct {
	status int
	header http.Header
	body   string
}

// postMCP sends a request to /mcp as an agent's client does, with the token.
func postMCP(t *testing.T, address, token string, headers map[string]string, body string) mcpAnswer {
	t.Helper()
	return must(t)(tryMCP(address, http.MethodPost, token, postHeaders(headers), body, false, false))
}

func postHeaders(more map[string]string) map[string]string {
	headers := map[string]string{"Accept": "application/json, text/event-stream", "Content-Type": "application/json"}
	for name, value := range more {
		headers[name] = value
	}
	return headers
}

func must(t *testing.T) func(mcpAnswer, error) mcpAnswer {
	return func(answer mcpAnswer, err error) mcpAnswer {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return answer
	}
}

// later sends a request to /mcp while the test goes on, as the tab, and gives its answer.
func later(address, token, body string) <-chan func(*testing.T) mcpAnswer {
	answered := make(chan func(*testing.T) mcpAnswer, 1)
	go func() {
		answer, err := tryMCP(address, http.MethodPost, token, postHeaders(nil), body, false, false)
		answered <- func(t *testing.T) mcpAnswer { t.Helper(); return must(t)(answer, err) }
	}()
	return answered
}

// tryMCP sends any request to /mcp. stream: the answer stays open; only its head is read, and
// with first its first event, up to the first blank line.
func tryMCP(address, method, token string, headers map[string]string, body string, stream, first bool) (mcpAnswer, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var sent io.Reader
	if body != "" {
		sent = strings.NewReader(body)
	}
	request, err := http.NewRequestWithContext(ctx, method, address+"/mcp", sent)
	if err != nil {
		return mcpAnswer{}, err
	}
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	for name, value := range headers {
		request.Header.Set(name, value)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return mcpAnswer{}, fmt.Errorf("%s /mcp: %w", method, err)
	}
	defer response.Body.Close()
	if stream {
		answer := mcpAnswer{status: response.StatusCode, header: response.Header}
		if first {
			reader := bufio.NewReader(response.Body)
			for !strings.HasSuffix(answer.body, "\n\n") {
				line, err := reader.ReadString('\n')
				answer.body += line
				if err != nil {
					return answer, fmt.Errorf("the first event of the stream: %w", err)
				}
			}
		}
		return answer, nil
	}
	text, err := io.ReadAll(response.Body)
	if err != nil {
		return mcpAnswer{}, err
	}
	return mcpAnswer{status: response.StatusCode, header: response.Header, body: string(text)}, nil
}

// readCatalogue is the list of tools the server offers (internal/agent/tools.json).
func readCatalogue() (string, error) {
	data, err := os.ReadFile("../agent/tools.json")
	return string(data), err
}

const ping = `{"jsonrpc":"2.0","id":1,"method":"ping"}`

func callTool(name string, args string) string {
	return fmt.Sprintf(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":%q,"arguments":%s}}`, name, args)
}

// toolText is the text of the one content of a tool's result, and whether it is an error.
func toolText(t *testing.T, answer mcpAnswer) (string, bool) {
	t.Helper()
	var result struct {
		Result struct {
			Content []struct {
				Text string `json:"text"`
			} `json:"content"`
			IsError bool `json:"isError"`
		} `json:"result"`
	}
	if answer.status != http.StatusOK || json.Unmarshal([]byte(answer.body), &result) != nil || len(result.Result.Content) != 1 {
		t.Fatalf("no result of a tool: %d %s", answer.status, answer.body)
	}
	return result.Result.Content[0].Text, result.Result.IsError
}

type mcpCase struct {
	Name    string `json:"name"`
	Request struct {
		Method  string            `json:"method"`
		Headers map[string]string `json:"headers"`
		Body    json.RawMessage   `json:"body"`
		Text    *string           `json:"text"`
	} `json:"request"`
	Tab      json.RawMessage `json:"tab"`
	Calls    []any           `json:"calls"`
	Response struct {
		Status  int               `json:"status"`
		Headers map[string]string `json:"headers"`
		Body    json.RawMessage   `json:"body"`
		Partial bool              `json:"partial"`
		Text    *string           `json:"text"`
		Stream  bool              `json:"stream"`
		First   *string           `json:"first"`
	} `json:"response"`
}

// J7: where agents reach Drillgram another way than straight at /mcp (an MCP portal), the
// deployment says how in its own words (DRILLGRAM_AGENT_HELP), and the sharing dialog shows them.
func TestTheServerSaysHowAgentsConnectInTheDeploymentsOwnWords(t *testing.T) {
	type said struct {
		Help *string `json:"help"`
	}
	var plain said
	start(t).admin().get("/api/agent/help").is(http.StatusOK).into(&plain)
	if plain.Help != nil {
		t.Fatalf("not told, the server says %q", *plain.Help)
	}

	help := "Connect through the [MCP portal](https://portal.example.org), not straight to this server."
	s := start(t, func(cfg *config.Config) { cfg.AgentHelp = help })
	var told said
	s.admin().get("/api/agent/help").is(http.StatusOK).into(&told)
	if told.Help == nil || *told.Help != help {
		t.Fatalf("the help is %v", told.Help)
	}
	// Somebody who is not signed in learns nothing of the deployment, and is refused nothing.
	var stranger said
	s.client().get("/api/agent/help").is(http.StatusOK).into(&stranger)
	if stranger.Help != nil {
		t.Fatalf("a stranger is told %q", *stranger.Help)
	}
}

// The cases the Worker answers too (testdata/mcp.json).
func TestTheServerAnswersAnAgentAsTheWorkerDoes(t *testing.T) {
	s := start(t, func(cfg *config.Config) { cfg.AgentTimeout = 5 * time.Second })
	address := s.listen()
	tb := share(t, s.user("ada@example.org"), address)

	var cases struct {
		Cases []mcpCase `json:"cases"`
	}
	fixture(t, "mcp.json", &cases)
	var catalogue any
	if data, err := readCatalogue(); err != nil {
		t.Fatal(err)
	} else {
		catalogue = decode(t, data)
	}

	for _, c := range cases.Cases {
		t.Run(c.Name, func(t *testing.T) {
			tb.t = t
			body := string(c.Request.Body)
			if c.Request.Text != nil {
				body = *c.Request.Text
			}
			answered := make(chan func(*testing.T) mcpAnswer, 1)
			go func() {
				answer, err := tryMCP(address, c.Request.Method, tb.token, c.Request.Headers, body, c.Response.Stream, c.Response.First != nil)
				answered <- func(t *testing.T) mcpAnswer { t.Helper(); return must(t)(answer, err) }
			}()
			var calls []any
			for range c.Calls {
				call := tb.call()
				calls = append(calls, map[string]any{"name": call.Tool.Name, "args": decode(t, string(call.Tool.Args))})
				// The tab's answer as it wrote it: its fields in their order.
				reply := fmt.Sprintf(`{"id":%q,%s`, call.ID, strings.TrimPrefix(string(c.Tab), "{"))
				if err := tb.conn.WriteMessage(websocket.TextMessage, []byte(reply)); err != nil {
					t.Fatal(err)
				}
			}
			got := (<-answered)(t)
			if want := c.Calls; len(want) > 0 && !sameJSON(want, calls, false) {
				t.Errorf("the tab was sent %s, want %s", encode(t, calls), encode(t, want))
			}
			if got.status != c.Response.Status {
				t.Fatalf("status %d, want %d: %s", got.status, c.Response.Status, got.body)
			}
			for name, value := range c.Response.Headers {
				if got.header.Get(name) != value {
					t.Errorf("%s is %q, want %q", name, got.header.Get(name), value)
				}
			}
			switch {
			case c.Response.First != nil:
				if got.body != *c.Response.First {
					t.Errorf("the first event is %q, want %q", got.body, *c.Response.First)
				}
			case c.Response.Text != nil:
				if got.body != *c.Response.Text {
					t.Errorf("the answer is %q, want %q", got.body, *c.Response.Text)
				}
			case c.Response.Body != nil:
				want := decode(t, strings.ReplaceAll(string(c.Response.Body), `"$catalogue"`, encode(t, catalogue)))
				if !sameJSON(want, decode(t, got.body), c.Response.Partial) {
					t.Errorf("the answer is %s, want %s", got.body, encode(t, want))
				}
			}
		})
	}
}

// Only a page of the server, of somebody signed in, opens a tab's socket, with its secret.
func TestATabSharesFromASignedInPageOfTheServer(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada := s.user("ada@example.org")
	secret := newSecret(t)

	conn, answer, err := s.client().dial(address, "/api/agent/socket", nil, "drillgram-agent", secret)
	refusedWith(t, http.StatusUnauthorized, conn, answer, err)
	conn, answer, err = ada.dial(address, "/api/agent/socket", http.Header{"Origin": {"https://elsewhere.example.org"}}, "drillgram-agent", secret)
	refusedWith(t, http.StatusForbidden, conn, answer, err)
	conn, answer, err = ada.dial(address, "/api/agent/socket", http.Header{"Origin": nil}, "drillgram-agent", secret)
	refusedWith(t, http.StatusForbidden, conn, answer, err)
	conn, answer, err = ada.dial(address, "/api/agent/socket", nil, "drillgram-agent", "not-a-secret")
	refusedWith(t, http.StatusUnauthorized, conn, answer, err)
	conn, answer, err = ada.dial(address, "/api/agent/socket", nil, "drillgram-agent")
	refusedWith(t, http.StatusUnauthorized, conn, answer, err)

	// What is no WebSocket is told so, in the Worker's words.
	ada.headers["Origin"] = "http://example.com"
	if got := ada.get("/api/agent/socket").is(http.StatusUpgradeRequired); got.body != "WebSocket required." {
		t.Fatalf("the answer is %q", got.body)
	}
	delete(ada.headers, "Origin")

	first, _, err := ada.dial(address, "/api/agent/socket", nil, "drillgram-agent", secret)
	if err != nil {
		t.Fatal(err)
	}
	defer first.Close()
	// One tab per secret.
	conn, answer, err = ada.dial(address, "/api/agent/socket", nil, "drillgram-agent", secret)
	refusedWith(t, http.StatusConflict, conn, answer, err)
}

// /mcp knows nobody: the token of a tab that shares is the way in, and nothing else.
func TestAnAgentComesInWithTheTokenOfATabThatShares(t *testing.T) {
	s := start(t)
	address := s.listen()
	tb := share(t, s.user("ada@example.org"), address)

	for name, token := range map[string]string{
		"no token":                tb.token[:0],
		"a token of nobody":       strings.Repeat("0", 64),
		"a token that is no hex":  tb.token[:63] + "x",
		"no token, but something": "abc",
	} {
		got := postMCP(t, address, token, nil, ping)
		if got.status != http.StatusUnauthorized || got.header.Get("WWW-Authenticate") != "Bearer" ||
			got.body != "No active Drillgram tab matches this bearer token. Start sharing in Drillgram." {
			t.Errorf("%s: %d %v %q", name, got.status, got.header, got.body)
		}
	}
	if got := postMCP(t, address, sha(tb.secret), nil, ping); got.status != http.StatusOK {
		t.Fatalf("the tab's token: %d %s", got.status, got.body)
	}
	// The secret itself is no token: the agent never has it.
	if got := postMCP(t, address, tb.secret, nil, ping); got.status != http.StatusUnauthorized {
		t.Fatalf("the secret: %d %s", got.status, got.body)
	}
	if got := postMCP(t, address, tb.token, map[string]string{"Origin": "https://elsewhere.example.org"}, ping); got.status != http.StatusForbidden || got.body != "Origin not allowed." {
		t.Fatalf("a page of another site: %d %s", got.status, got.body)
	}

	// The tab stops sharing: the token is worth nothing.
	tb.conn.Close()
	deadline := time.Now().Add(5 * time.Second)
	for postMCP(t, address, tb.token, nil, ping).status != http.StatusUnauthorized {
		if time.Now().After(deadline) {
			t.Fatal("the token still works after the tab closed")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestACallTheTabDoesNotAnswerIsAnErrorOfTheTool(t *testing.T) {
	s := start(t, func(cfg *config.Config) { cfg.AgentTimeout = 300 * time.Millisecond })
	address := s.listen()
	tb := share(t, s.user("ada@example.org"), address)

	answered := later(address, tb.token, callTool("read_diagram", "{}"))
	tb.call()
	text, isError := toolText(t, (<-answered)(t))
	if !isError || text != "The tab did not reply. Check the diagram before retrying." {
		t.Fatalf("the agent was told %q (error: %v)", text, isError)
	}
}

func TestATabTakesSixteenCallsAtATime(t *testing.T) {
	s := start(t, func(cfg *config.Config) { cfg.AgentTimeout = 10 * time.Second })
	address := s.listen()
	tb := share(t, s.user("ada@example.org"), address)

	var answers []<-chan func(*testing.T) mcpAnswer
	for range 16 {
		answers = append(answers, later(address, tb.token, callTool("read_diagram", "{}")))
	}
	var calls []agentCall
	for range 16 {
		calls = append(calls, tb.call())
	}
	text, isError := toolText(t, postMCP(t, address, tb.token, nil, callTool("read_diagram", "{}")))
	if !isError || text != "The tab has too many tool calls in progress." {
		t.Fatalf("the seventeenth call was told %q (error: %v)", text, isError)
	}
	for _, call := range calls {
		tb.answer(call.ID, map[string]any{"value": map[string]any{"elements": []any{}}})
	}
	for _, answer := range answers {
		if text, isError := toolText(t, (<-answer)(t)); isError {
			t.Fatalf("a call was told %q", text)
		}
	}
}

func TestACallIsToldWhenTheTabGoes(t *testing.T) {
	s := start(t)
	address := s.listen()
	tb := share(t, s.user("ada@example.org"), address)

	answered := later(address, tb.token, callTool("read_diagram", "{}"))
	tb.call()
	tb.conn.Close()
	text, isError := toolText(t, (<-answered)(t))
	if !isError || text != "The tab disconnected. Check the diagram before retrying." {
		t.Fatalf("the agent was told %q (error: %v)", text, isError)
	}
}

func TestATabThatAnswersNonsenseIsSentAway(t *testing.T) {
	s := start(t)
	address := s.listen()
	tb := share(t, s.user("ada@example.org"), address)

	// JSON that answers nothing is let be.
	for _, said := range []string{`5`, `{"id":"nobody asked","value":{}}`, `[]`} {
		if err := tb.conn.WriteMessage(websocket.TextMessage, []byte(said)); err != nil {
			t.Fatal(err)
		}
	}
	if got := postMCP(t, address, tb.token, nil, ping); got.status != http.StatusOK {
		t.Fatalf("the tab no longer shares: %d", got.status)
	}
	if err := tb.conn.WriteMessage(websocket.TextMessage, []byte("no JSON")); err != nil {
		t.Fatal(err)
	}
	closedWith(t, tb.conn, websocket.ClosePolicyViolation, "Invalid tool response")
}

func TestSharingEndsAfterItsTime(t *testing.T) {
	s := start(t, func(cfg *config.Config) { cfg.AgentLife = 500 * time.Millisecond })
	address := s.listen()
	tb := share(t, s.user("ada@example.org"), address)
	if got := postMCP(t, address, tb.token, nil, ping); got.status != http.StatusOK {
		t.Fatalf("the tab does not share: %d", got.status)
	}
	closedWith(t, tb.conn, websocket.CloseNormalClosure, "Sharing expired")
	if got := postMCP(t, address, tb.token, nil, ping); got.status != http.StatusUnauthorized {
		t.Fatalf("the token works after its time: %d", got.status)
	}
}
