package api

import (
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

// socket is a WebSocket of a browser: one writer at a time, closed once.
type socket struct {
	conn *websocket.Conn
	mu   sync.Mutex
	shut bool
}

func (s *socket) Send(text []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	_ = s.conn.SetWriteDeadline(time.Now().Add(writeLimit))
	return s.conn.WriteMessage(websocket.TextMessage, text)
}

// Close says goodbye with a code and a reason, and lets the reading end once the browser has
// answered, or after closeWithin.
func (s *socket) Close(code int, reason string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.shut {
		return
	}
	s.shut = true
	_ = s.conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, reason), time.Now().Add(writeLimit))
	_ = s.conn.SetReadDeadline(time.Now().Add(closeWithin))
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
		_ = conn.SetReadDeadline(time.Now().Add(pongWithin))
		conn.SetPongHandler(func(string) error {
			browser.mu.Lock()
			defer browser.mu.Unlock()
			if !browser.shut {
				_ = conn.SetReadDeadline(time.Now().Add(pongWithin))
			}
			return nil
		})
		stop := make(chan struct{})
		defer close(stop)
		go func() {
			ticker := time.NewTicker(s.cfg.PingEvery)
			defer ticker.Stop()
			for {
				select {
				case <-stop:
					return
				case <-ticker.C:
					if conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeLimit)) != nil {
						return
					}
				}
			}
		}()
		opened(browser)
		defer closed()
		for {
			kind, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			// Any message is a sign of life, as a pong is.
			browser.mu.Lock()
			if !browser.shut {
				_ = conn.SetReadDeadline(time.Now().Add(pongWithin))
			}
			browser.mu.Unlock()
			if kind == websocket.TextMessage {
				text(browser, data)
			} else if binary != nil {
				binary(browser)
			}
		}
	})
}
