package api_test

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/fasthttp/websocket"

	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/rooms"
)

// A connection is fasthttp's again as soon as its handler returns, and the next browser's after that.
// What the server still wants to write to it then (a ping, an agent's call) goes nowhere: it neither
// takes the server down nor reaches somebody else.

// drop ends a browser's connection as a lost network does: without a goodbye.
func drop(conn *websocket.Conn) { _ = conn.NetConn().Close() }

// goInCrowds opens and drops many connections, eight at a time.
func goInCrowds(t *testing.T, dial func() (*websocket.Conn, error)) {
	t.Helper()
	var all sync.WaitGroup
	for range 8 {
		all.Go(func() {
			for range 200 {
				conn, err := dial()
				if err != nil {
					t.Errorf("the server took no more connections: %v", err)
					return
				}
				drop(conn)
			}
		})
	}
	all.Wait()
}

func TestTheServerStaysWhenBrowsersGoWhileItPingsThem(t *testing.T) {
	s := start(t, func(cfg *config.Config) { cfg.PingEvery = 50 * time.Microsecond })
	address := s.listen()
	ada := s.user("ada@example.org")
	goInCrowds(t, func() (*websocket.Conn, error) {
		conn, _, err := ada.dial(address, "/signal/"+rooms.Of("a secret"), nil)
		return conn, err
	})
	ada.get("/api/health").is(http.StatusOK)
}

func TestTheServerStaysWhenTabsGoAsTheirTimeIsUp(t *testing.T) {
	s := start(t, func(cfg *config.Config) { cfg.AgentLife = 200 * time.Microsecond })
	address := s.listen()
	ada := s.user("ada@example.org")
	goInCrowds(t, func() (*websocket.Conn, error) {
		conn, _, err := ada.dial(address, "/api/agent/socket", nil, "drillgram-agent", newSecret(t))
		return conn, err
	})
	ada.get("/api/health").is(http.StatusOK)
}

// callOf is a call with so many bytes of arguments.
func callOf(bytes int) string {
	return callTool("read_diagram", `{"text":"`+strings.Repeat("x", bytes)+`"}`)
}

// large is a call whose arguments are nearly as large as a request may be: the server writes them
// anew before it sends them, so the tab can go between the two.
var large = callOf(3 << 20)

// What an agent may be told when the tab goes: before the call, while it is sent, or after.
var toldGone = []string{
	"The tab is offline. Open Drillgram and start sharing again.",
	"The tab disconnected. Open Drillgram and start sharing again.",
	"The tab disconnected. Check the diagram before retrying.",
}

// held sends the large call but for its end, which goes when let is closed: by then the server knows whose
// tab it is for, unless it is very busy.
func held(t *testing.T, address, token string, let <-chan struct{}) <-chan mcpAnswer {
	t.Helper()
	most, end := large[:len(large)-1], large[len(large)-1:]
	body, send := io.Pipe()
	sent := make(chan struct{})
	go func() {
		_, _ = io.WriteString(send, most)
		close(sent)
		<-let
		_, _ = io.WriteString(send, end)
		_ = send.Close()
	}()
	request, err := http.NewRequest(http.MethodPost, address+"/mcp", body)
	if err != nil {
		t.Fatal(err)
	}
	request.ContentLength = int64(len(large))
	request.Header.Set("Authorization", "Bearer "+token)
	for name, value := range postHeaders(nil) {
		request.Header.Set(name, value)
	}
	answered := make(chan mcpAnswer, 1)
	go func() {
		// Without an answer: the server refused the call before it had read it, for no tab had its token any more.
		answer := mcpAnswer{status: http.StatusUnauthorized}
		if response, err := http.DefaultClient.Do(request); err == nil {
			text, _ := io.ReadAll(response.Body)
			response.Body.Close()
			answer = mcpAnswer{status: response.StatusCode, header: response.Header, body: string(text)}
		}
		answered <- answer
	}()
	<-sent
	return answered
}

func TestACallForATabThatGoesReachesNobodyElse(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada, bob := s.user("ada@example.org"), s.user("bob@example.org")
	// How long the call is on its way through this server: a tab that stays has it after that.
	stays := share(t, ada, address)
	let := make(chan struct{})
	answered := held(t, address, stays.token, let)
	began := time.Now()
	close(let)
	stays.answer(stays.call().ID, map[string]any{"value": map[string]any{}})
	way := time.Since(began)
	<-answered

	told := map[string]int{}
	// Fewer where a call takes long, as with the race detector.
	steps := max(12, min(40, int(4*time.Second/way)))
	for step := range steps {
		gone := share(t, ada, address)
		let := make(chan struct{})
		answered := held(t, address, gone.token, let)
		close(let)
		// Each time a little later on that way, from its middle to past its end.
		after := way/2 + way*time.Duration(step)/time.Duration(steps)*3/4
		time.Sleep(after)
		drop(gone.conn)
		// Whoever comes next may get the connection the tab had.
		others := []*tab{share(t, bob, address), share(t, bob, address)}
		if answer := <-answered; answer.status == http.StatusUnauthorized {
			told["refused"]++
		} else if text, isError := toolText(t, answer); !isError || !slices.Contains(toldGone, text) {
			t.Fatalf("the agent was told %.200q (error: %v)", text, isError)
		} else {
			told[text]++
		}
		for _, other := range others {
			_ = other.conn.SetReadDeadline(time.Now().Add(20 * time.Millisecond))
			_, data, err := other.conn.ReadMessage()
			var late net.Error
			if err == nil {
				t.Fatalf("after %v a call for one tab reached another user's: %.80q", after, data)
			} else if !errors.As(err, &late) || !late.Timeout() {
				t.Fatalf("after %v another user's tab lost its connection: %v", after, err)
			}
			drop(other.conn)
		}
	}
	t.Logf("a call takes %v; the agent was told %v", way, told)
}

// A tab that reads nothing (a machine asleep, a network that hangs) holds up itself, and nobody else.
func TestATabThatReadsNothingHoldsUpNobodyAndIsClosed(t *testing.T) {
	const life = 3 * time.Second
	s := start(t, func(cfg *config.Config) { cfg.PingEvery, cfg.AgentLife = 20*time.Millisecond, life })
	address := s.listen()
	ada, bob := s.user("ada@example.org"), s.user("bob@example.org")
	began := time.Now()
	stuck := share(t, ada, address)
	_ = stuck.conn.NetConn().(*net.TCPConn).SetReadBuffer(4 << 10)
	// More than the machine keeps for a connection: the server's writing waits for the tab.
	var calls []<-chan func(*testing.T) mcpAnswer
	for range 16 {
		calls = append(calls, later(address, stuck.token, callOf(600<<10)))
	}

	// Somebody else's tab meanwhile: pinged and called as ever.
	other := share(t, bob, address)
	var pings atomic.Int32
	other.conn.SetPingHandler(func(string) error { pings.Add(1); return nil })
	go func() {
		for {
			_, data, err := other.conn.ReadMessage()
			var call agentCall
			if err != nil || json.Unmarshal(data, &call) != nil {
				return
			}
			_ = other.conn.WriteMessage(websocket.TextMessage, []byte(`{"id":"`+call.ID+`","value":{}}`))
		}
	}()
	for time.Since(began) < life-time.Second {
		asked, before := time.Now(), pings.Load()
		if text, isError := toolText(t, postMCP(t, address, other.token, nil, callTool("read_diagram", "{}"))); isError {
			t.Fatalf("a call to the other tab was told %q", text)
		}
		if took := time.Since(asked); took > 3*time.Second {
			t.Fatalf("a call to the other tab took %v", took)
		}
		time.Sleep(200 * time.Millisecond)
		if pings.Load() == before {
			t.Fatal("the other tab was not pinged meanwhile")
		}
	}

	// Its time is up: the server is done with it although it cannot be told. Until then a tab with the
	// same secret is refused, as the first one shares still.
	for {
		conn, _, err := ada.dial(address, "/api/agent/socket", nil, "drillgram-agent", stuck.secret)
		if err == nil {
			conn.Close()
			break
		}
		if took := time.Since(began); took > life+6*time.Second {
			t.Fatalf("%v after its time was up the server still held the tab that reads nothing", took-life)
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Logf("closed %v after its time was up", time.Since(began)-life)
	for _, answered := range calls {
		if text, isError := toolText(t, (<-answered)(t)); !isError || !slices.Contains(toldGone, text) {
			t.Fatalf("a call to the tab that reads nothing was told %q (error: %v)", text, isError)
		}
	}
}
