package api

import (
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/fasthttp/websocket"
	"github.com/gofiber/fiber/v3"
	"github.com/valyala/fasthttp"
)

// How the server keeps a WebSocket: it says "ping" (a control frame, which every browser
// answers by itself) every 25 seconds (Config.PingEvery), so that a proxy in front sees traffic and
// does not cut a quiet connection, and takes a connection that does not answer for twice as long as
// gone.
const (
	pongWithin = 50 * time.Second
	writeLimit = 10 * time.Second
	// closeWithin is how long a socket that was closed waits for the other side's word.
	closeWithin = 3 * time.Second
)

// socket is a WebSocket of a browser. Everything the server writes to one goes through it, as whoever
// holds a socket (a room, an agent's session, a timer, the pings) may still do so when the browser is gone:
// the connection is fasthttp's again once its handler returns, which gives it to the next browser. So a
// socket that is gone writes nothing, and the handler returns only when no write is under way (end).
type socket struct {
	conn *websocket.Conn
	// writing is held by the one text that is being written, for as long as the browser takes for it.
	writing sync.Mutex

	// mu is never held while something is written.
	mu sync.Mutex
	// shut: it was told goodbye. gone: its handler is over.
	shut, gone bool
	// underWay counts the writes that began before it was gone.
	underWay sync.WaitGroup
}

var errGone = errors.New("the browser is gone")

// begin says whether a write may begin; when it may, underWay.Done ends it.
func (s *socket) begin() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.gone {
		return false
	}
	s.underWay.Add(1)
	return true
}

func (s *socket) isGone() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.gone
}

// end is the last thing its handler does with it: no write begins after, and none is under way.
func (s *socket) end() {
	s.mu.Lock()
	s.gone = true
	s.mu.Unlock()
	// Nobody reads any more: a write that waits for the browser ends now, and not at its own deadline.
	_ = s.conn.NetConn().SetDeadline(time.Now())
	s.underWay.Wait()
}

func (s *socket) Send(text []byte) error {
	if !s.begin() {
		return errGone
	}
	defer s.underWay.Done()
	s.writing.Lock()
	defer s.writing.Unlock()
	// It may have gone while this text waited for its turn. Its deadline would undo the one of end,
	// and the handler would wait for each such text of a browser that takes them slowly.
	if s.isGone() {
		return errGone
	}
	_ = s.conn.SetWriteDeadline(time.Now().Add(writeLimit))
	return s.conn.WriteMessage(websocket.TextMessage, text)
}

// ping asks whether the browser is there.
func (s *socket) ping() error {
	if !s.begin() {
		return errGone
	}
	defer s.underWay.Done()
	return s.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeLimit))
}

// Close says goodbye with a code and a reason, and lets the reading end once the browser has
// answered, or after closeWithin: also where the browser takes nothing, and so no goodbye.
func (s *socket) Close(code int, reason string) {
	s.mu.Lock()
	if s.shut || s.gone {
		s.mu.Unlock()
		return
	}
	s.shut = true
	s.underWay.Add(1)
	defer s.underWay.Done()
	deadline := time.Now().Add(closeWithin)
	_ = s.conn.SetReadDeadline(deadline)
	s.mu.Unlock()
	_ = s.conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, reason), deadline)
}

// heard gives the browser its time anew: it said something, or answered a ping.
func (s *socket) heard() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.shut {
		_ = s.conn.SetReadDeadline(time.Now().Add(pongWithin))
	}
}

// isUpgrade says whether a request asks for a WebSocket.
func isUpgrade(c fiber.Ctx) bool {
	return strings.EqualFold(strings.TrimSpace(c.Get(fiber.HeaderUpgrade)), "websocket")
}

// upgrade takes a request as a WebSocket and reads its messages until it closes: text gets
// each text message, binary (when given) each other one. Answers to pings keep it open.
func (s *server) upgrade(c fiber.Ctx, protocols []string, limit int64, opened func(*socket), text func(*socket, []byte), binary func(*socket), closed func()) error {
	upgrader := websocket.FastHTTPUpgrader{
		Subprotocols: protocols,
		// Whether the page may connect was decided before: the origin is the server's own.
		CheckOrigin: func(*fasthttp.RequestCtx) bool { return true },
	}
	return upgrader.Upgrade(c.RequestCtx(), func(conn *websocket.Conn) {
		defer conn.Close()
		browser := &socket{conn: conn}
		conn.SetReadLimit(limit)
		browser.heard()
		conn.SetPongHandler(func(string) error {
			browser.heard()
			return nil
		})
		stop := make(chan struct{})
		go func() {
			ticker := time.NewTicker(s.cfg.PingEvery)
			defer ticker.Stop()
			for {
				select {
				case <-stop:
					return
				case <-ticker.C:
					if browser.ping() != nil {
						return
					}
				}
			}
		}()
		opened(browser)
		defer closed()
		// First of all: what the server does as somebody leaves may wait for who is writing to them.
		defer browser.end()
		defer close(stop)
		for {
			kind, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			// Any message is a sign of life, as a pong is.
			browser.heard()
			if kind == websocket.TextMessage {
				text(browser, data)
			} else if binary != nil {
				binary(browser)
			}
		}
	})
}
