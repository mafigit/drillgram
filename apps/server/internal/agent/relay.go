package agent

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"regexp"
	"sync"
	"time"

	"github.com/google/uuid"
)

// What the tab and the relay agree on (apps/web/src/lib/agentProtocol.ts).
const (
	// Protocol is the WebSocket subprotocol the tab asks for, the tab's secret beside it.
	Protocol = "drillgram-agent"
	// MaxPending is how many calls may wait for the tab at once.
	MaxPending = 16
)

// Credential is the tab's secret, and the bearer token an agent is given (its hash).
var Credential = regexp.MustCompile(`^[a-f0-9]{64}$`)

// Hash is the SHA-256 of a text in hexadecimal: the token is the hash of the tab's secret, so
// an agent cannot pose as the tab, and the relay keeps a session under the hash of the token.
func Hash(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])
}

// What a call gets when the tab does not answer it, in the Worker's words (agentSession.ts).
const (
	offline      = "The tab is offline. Open Drillgram and start sharing again."
	busy         = "The tab has too many tool calls in progress."
	silent       = "The tab did not reply. Check the diagram before retrying."
	sendFailed   = "The tab disconnected. Open Drillgram and start sharing again."
	disconnected = "The tab disconnected. Check the diagram before retrying."
)

// Socket is the tab's WebSocket.
type Socket interface {
	// Send sends a text message.
	Send(text []byte) error
	// Close closes it with a code and a reason the tab is told.
	Close(code int, reason string)
}

// Relay keeps the sessions of the tabs that share, in memory: one server, one relay. Sessions
// end with the server, as they do when a tab closes.
type Relay struct {
	// Life is how long a tab shares at most (then it starts again, with a new token), Timeout
	// how long a call waits for the tab's answer.
	Life    time.Duration
	Timeout time.Duration

	mu       sync.Mutex
	sessions map[string]*Session
	// opened counts the sessions, so the newest of a user is known.
	opened uint64
}

// NewRelay makes a relay; the Worker's times are an hour and half a minute.
func NewRelay(life, timeout time.Duration) *Relay {
	return &Relay{Life: life, Timeout: timeout, sessions: map[string]*Session{}}
}

// Session is a tab that shares, under the hash of its token.
type Session struct {
	relay *Relay
	key   string
	// user is who opened the tab, order when: the newest tab of a user gets the calls that
	// come for the user and not for a token.
	user    string
	order   uint64
	expires time.Time
	// ready is closed when the tab's socket is open: a browser is told that it is (101) a
	// moment before the server has the socket in its hands, and may give the token to an
	// agent in that moment.
	ready chan struct{}
	done  chan struct{}

	mu      sync.Mutex
	socket  Socket
	timer   *time.Timer
	pending map[string]chan Reply
	ended   bool
}

// Busy says whether a tab shares under this key already: a second one is refused.
func (r *Relay) Busy(key string) bool {
	_, ok := r.Live(key)
	return ok
}

// Reserve makes the session of a user's tab whose socket is about to open (Open). false:
// another tab shares under this key.
func (r *Relay) Reserve(key, user string) (*Session, bool) {
	if r.Busy(key) {
		return nil, false
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, taken := r.sessions[key]; taken {
		return nil, false
	}
	r.opened++
	session := &Session{
		relay:   r,
		key:     key,
		user:    user,
		order:   r.opened,
		expires: time.Now().Add(r.Life),
		ready:   make(chan struct{}),
		done:    make(chan struct{}),
		pending: map[string]chan Reply{},
	}
	r.sessions[key] = session
	return session, true
}

// Open gives the session its tab's socket.
func (s *Session) Open(socket Socket) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.socket = socket
	// The tab ends its sharing after the same time; the relay does not wait for it.
	s.timer = time.AfterFunc(time.Until(s.expires), func() { socket.Close(1000, "Sharing expired") })
	close(s.ready)
}

// Live gives the session of a key whose tab is there and whose time is not up.
func (r *Relay) Live(key string) (*Session, bool) {
	r.mu.Lock()
	session, ok := r.sessions[key]
	r.mu.Unlock()
	if !ok {
		return nil, false
	}
	if time.Now().Before(session.expires) {
		return session, true
	}
	session.mu.Lock()
	socket := session.socket
	session.mu.Unlock()
	if socket != nil {
		socket.Close(1000, "Sharing expired")
	} else {
		session.Closed()
	}
	return nil, false
}

// Newest gives the session of the tab that a user opened last, of those that share.
func (r *Relay) Newest(user string) (*Session, bool) {
	r.mu.Lock()
	var keys []string
	for key, session := range r.sessions {
		if session.user == user {
			keys = append(keys, key)
		}
	}
	r.mu.Unlock()
	var newest *Session
	for _, key := range keys {
		if session, ok := r.Live(key); ok && (newest == nil || session.order > newest.order) {
			newest = session
		}
	}
	return newest, newest != nil
}

// Done is closed when the session ends.
func (s *Session) Done() <-chan struct{} { return s.done }

// Forward sends a call of a tool to the tab: the agent's MCP request is waiting for it.
func (s *Session) Forward(name string, args json.RawMessage) func() Reply {
	id := uuid.NewString()
	answer := func(text string) func() Reply { return func() Reply { return Reply{Error: text, Failed: true} } }
	select {
	case <-s.ready:
	case <-s.done:
	case <-time.After(s.relay.Timeout):
	}
	s.mu.Lock()
	if s.ended || s.socket == nil {
		s.mu.Unlock()
		return answer(offline)
	}
	if len(s.pending) >= MaxPending {
		s.mu.Unlock()
		return answer(busy)
	}
	replied := make(chan Reply, 1)
	s.pending[id] = replied
	socket := s.socket
	s.mu.Unlock()

	timer := time.NewTimer(s.relay.Timeout)
	call, err := json.Marshal(struct {
		ID   string `json:"id"`
		Tool struct {
			Name string          `json:"name"`
			Args json.RawMessage `json:"args"`
		} `json:"tool"`
	}{ID: id, Tool: struct {
		Name string          `json:"name"`
		Args json.RawMessage `json:"args"`
	}{name, args}})
	if err == nil {
		err = socket.Send(call)
	}
	if err != nil {
		s.finish(id, Reply{Error: sendFailed, Failed: true})
	}
	return func() Reply {
		defer timer.Stop()
		select {
		case reply := <-replied:
			return reply
		case <-timer.C:
			s.finish(id, Reply{Error: silent, Failed: true})
			return <-replied
		}
	}
}

// Receive takes a message of the tab: the answer to a call.
func (s *Session) Receive(text []byte) {
	var raw json.RawMessage
	if json.Unmarshal(text, &raw) != nil || string(raw) == "null" {
		s.mu.Lock()
		socket := s.socket
		s.mu.Unlock()
		socket.Close(1008, "Invalid tool response")
		return
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil {
		// JSON, but no answer of a tab: nobody waits for it.
		return
	}
	var id string
	if json.Unmarshal(fields["id"], &id) != nil {
		return
	}
	reply := Reply{Value: fields["value"]}
	if failure, ok := fields["error"]; ok {
		reply.Failed = true
		if json.Unmarshal(failure, &reply.Error) != nil {
			reply.Error = string(failure)
		}
	}
	s.finish(id, reply)
}

// Closed ends the session: its socket is gone. Every call that waits is told.
func (s *Session) Closed() {
	s.relay.mu.Lock()
	if s.relay.sessions[s.key] == s {
		delete(s.relay.sessions, s.key)
	}
	s.relay.mu.Unlock()

	s.mu.Lock()
	if s.timer != nil {
		s.timer.Stop()
	}
	if s.ended {
		s.mu.Unlock()
		return
	}
	s.ended = true
	waiting := s.pending
	s.pending = map[string]chan Reply{}
	s.mu.Unlock()
	close(s.done)
	for _, replied := range waiting {
		replied <- Reply{Error: disconnected, Failed: true}
	}
}

func (s *Session) finish(id string, reply Reply) {
	s.mu.Lock()
	replied, ok := s.pending[id]
	delete(s.pending, id)
	s.mu.Unlock()
	if ok {
		replied <- reply
	}
}
