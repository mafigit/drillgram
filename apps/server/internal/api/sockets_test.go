package api_test

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/fasthttp/websocket"
	"github.com/gofiber/fiber/v3"
)

// What app.Test cannot do, a server on a port of this machine can: WebSockets, and answers
// that stay open.

// listen serves the server on a port of this machine and gives its address.
func (s *server) listen() string {
	s.t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		s.t.Fatal(err)
	}
	go func() { _ = s.app.Listener(listener, fiber.ListenConfig{DisableStartupMessage: true}) }()
	s.t.Cleanup(func() { _ = s.app.ShutdownWithTimeout(time.Second) })
	return "http://" + listener.Addr().String()
}

// dial opens a WebSocket as the client's browser does: with its cookies, from a page of the
// server (its Origin) unless the headers say otherwise.
func (c *client) dial(address, path string, headers http.Header, protocols ...string) (*websocket.Conn, *http.Response, error) {
	sent := http.Header{"Origin": {address}}
	for name, values := range headers {
		sent[name] = values
	}
	var cookies []string
	for name, value := range c.cookies {
		cookies = append(cookies, name+"="+value)
	}
	if len(cookies) > 0 {
		sent.Set("Cookie", strings.Join(cookies, "; "))
	}
	dialer := websocket.Dialer{Subprotocols: protocols, HandshakeTimeout: 5 * time.Second}
	return dialer.Dial("ws"+strings.TrimPrefix(address, "http")+path, sent)
}

// refusedWith fails the test unless a WebSocket was refused with this status.
func refusedWith(t *testing.T, status int, conn *websocket.Conn, answer *http.Response, err error) {
	t.Helper()
	if err == nil {
		conn.Close()
		t.Fatalf("the WebSocket was opened, want %d", status)
	}
	if answer == nil || answer.StatusCode != status {
		got := 0
		if answer != nil {
			got = answer.StatusCode
		}
		t.Fatalf("the WebSocket was refused with %d (%v), want %d", got, err, status)
	}
}

// heard is the next thing a socket gets: a text, or how it was closed.
type heard struct {
	text   string
	closed *websocket.CloseError
}

// next reads what comes next on a socket, waiting at most a few seconds.
func next(t *testing.T, conn *websocket.Conn) heard {
	t.Helper()
	_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	kind, data, err := conn.ReadMessage()
	var closed *websocket.CloseError
	switch {
	case errors.As(err, &closed):
		return heard{closed: closed}
	case err != nil:
		t.Fatalf("nothing came: %v", err)
	case kind != websocket.TextMessage:
		t.Fatalf("a message that is no text came")
	}
	return heard{text: string(data)}
}

// closedWith fails the test unless the socket is closed next, with this code and reason.
func closedWith(t *testing.T, conn *websocket.Conn, code int, reason string) {
	t.Helper()
	got := next(t, conn)
	if got.closed == nil {
		t.Fatalf("the socket got %q, want it closed with %d", got.text, code)
	}
	if got.closed.Code != code || got.closed.Text != reason {
		t.Fatalf("the socket was closed with %d %q, want %d %q", got.closed.Code, got.closed.Text, code, reason)
	}
}

// fixture reads a file of testdata, which the web app's tests read too.
func fixture(t *testing.T, name string, into any) {
	t.Helper()
	data, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, into); err != nil {
		t.Fatalf("testdata/%s: %v", name, err)
	}
}

// sameJSON says whether two JSON values are equal; partial: whether got holds at least want.
func sameJSON(want, got any, partial bool) bool {
	if !partial {
		return reflect.DeepEqual(want, got)
	}
	switch w := want.(type) {
	case map[string]any:
		g, ok := got.(map[string]any)
		if !ok {
			return false
		}
		for key, value := range w {
			if inner, there := g[key]; !there || !sameJSON(value, inner, true) {
				return false
			}
		}
		return true
	case []any:
		g, ok := got.([]any)
		if !ok || len(g) != len(w) {
			return false
		}
		for i := range w {
			if !sameJSON(w[i], g[i], true) {
				return false
			}
		}
		return true
	}
	return reflect.DeepEqual(want, got)
}

func decode(t *testing.T, text string) any {
	t.Helper()
	var value any
	if err := json.Unmarshal([]byte(text), &value); err != nil {
		t.Fatalf("no JSON: %v: %s", err, text)
	}
	return value
}

func encode(t *testing.T, value any) string {
	t.Helper()
	out, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}
