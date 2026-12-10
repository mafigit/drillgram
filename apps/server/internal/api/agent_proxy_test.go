package api_test

import (
	"net/http"
	"testing"
	"time"
)

// J7 behind a proxy that signs people in, such as the MCP portal of an organisation: the proxy
// names the user, and their agent reaches the tab that this user shares, without its token. The
// Worker has no users, so these are the server's alone.

// The requests of these tests come from this machine, which is the proxy.
var loopback = network("127.0.0.1")

// The proxy puts its own token into Authorization: it is no tab's.
const portalToken = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJhZGEifQ.c2lnbmF0dXJl"

func namedBy(email string) map[string]string { return map[string]string{"X-WEBAUTH-USER": email} }

// laterAs sends a request to /mcp while the test goes on, as the proxy does for a user.
func laterAs(address, email, body string) <-chan func(*testing.T) mcpAnswer {
	answered := make(chan func(*testing.T) mcpAnswer, 1)
	go func() {
		answer, err := tryMCP(address, http.MethodPost, portalToken, postHeaders(namedBy(email)), body, false, false)
		answered <- func(t *testing.T) mcpAnswer { t.Helper(); return must(t)(answer, err) }
	}()
	return answered
}

// answers lets a tab answer the next call it is sent, and gives the call.
func (tb *tab) answers() agentCall {
	tb.t.Helper()
	call := tb.call()
	tb.answer(call.ID, map[string]any{"value": map[string]any{"elements": []any{}}})
	return call
}

func TestAnAgentTheProxyNamesReachesTheTabOfItsUser(t *testing.T) {
	s := start(t, behindProxy(loopback))
	address := s.listen()
	ada := share(t, s.user("ada@example.org"), address)
	bob := share(t, s.user("bob@example.org"), address)

	answered := laterAs(address, "ada@example.org", callTool("read_diagram", "{}"))
	if call := ada.answers(); call.Tool.Name != "read_diagram" {
		t.Fatalf("Ada's tab was sent %q", call.Tool.Name)
	}
	if text, isError := toolText(t, (<-answered)(t)); isError {
		t.Fatalf("the agent was told %q", text)
	}

	answered = laterAs(address, "bob@example.org", callTool("read_diagram", "{}"))
	bob.answers()
	if text, isError := toolText(t, (<-answered)(t)); isError {
		t.Fatalf("Bob's agent was told %q", text)
	}
}

func TestTheNewestTabOfAUserGetsTheCalls(t *testing.T) {
	s := start(t, behindProxy(loopback))
	address := s.listen()
	ada := s.user("ada@example.org")
	older := share(t, ada, address)
	newer := share(t, ada, address)

	answered := laterAs(address, "ada@example.org", callTool("read_diagram", "{}"))
	newer.answers()
	(<-answered)(t)

	// The newer one closes: the older one is there still.
	newer.conn.Close()
	deadline := time.Now().Add(5 * time.Second)
	for postMCP(t, address, newer.token, nil, ping).status != http.StatusUnauthorized {
		if time.Now().After(deadline) {
			t.Fatal("the newer tab still shares after it closed")
		}
		time.Sleep(20 * time.Millisecond)
	}
	answered = laterAs(address, "ada@example.org", callTool("read_diagram", "{}"))
	older.answers()
	if text, isError := toolText(t, (<-answered)(t)); isError {
		t.Fatalf("the agent was told %q", text)
	}
}

// The portal stays connected while no tab is open: it says hello and lists the tools, and a
// call says what to do.
func TestAnAgentOfAUserWithoutATabIsToldToOpenOne(t *testing.T) {
	s := start(t, behindProxy(loopback))
	address := s.listen()
	s.user("ada@example.org")

	hello := `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"portal","version":"1"}}}`
	for _, body := range []string{hello, ping, `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`} {
		if got := postMCP(t, address, portalToken, namedBy("ada@example.org"), body); got.status != http.StatusOK {
			t.Fatalf("%s: %d %s", body, got.status, got.body)
		}
	}
	text, isError := toolText(t, postMCP(t, address, portalToken, namedBy("ada@example.org"), callTool("read_diagram", "{}")))
	if !isError || text != "No Drillgram tab of yours is open for agents. Open Drillgram in a browser and let agents work in it." {
		t.Fatalf("the agent was told %q (error: %v)", text, isError)
	}
}

// Only the proxy names a user here: a session cookie, or the header from elsewhere, is nobody.
func TestOnlyTheProxyNamesTheUserOfAnAgent(t *testing.T) {
	refused := func(t *testing.T, got mcpAnswer) {
		t.Helper()
		if got.status != http.StatusUnauthorized || got.body != "No active Drillgram tab matches this bearer token. Start sharing in Drillgram." {
			t.Fatalf("%d %q", got.status, got.body)
		}
	}

	s := start(t, behindProxy(elsewhere))
	address := s.listen()
	share(t, s.user("ada@example.org"), address)
	refused(t, postMCP(t, address, portalToken, namedBy("ada@example.org"), ping))

	s = start(t)
	address = s.listen()
	ada := s.user("ada@example.org")
	share(t, ada, address)
	refused(t, postMCP(t, address, portalToken, namedBy("ada@example.org"), ping))
	cookies := map[string]string{"Cookie": "drillgram_session=" + ada.cookies["drillgram_session"]}
	refused(t, postMCP(t, address, "", cookies, ping))
}
