package api

import (
	"slices"
	"sync"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/mafigit/drillgram/apps/server/internal/rooms"
)

// The meeting point of shared sessions (J19): browsers meet in a room under /signal/<room>
// to find each other, and then talk directly, or through here encrypted. The same as the
// Worker of the app without a server is (apps/web/worker/signalRoom.ts), with the same rooms
// (internal/rooms), so that one web app works with both. Who comes here must be signed in.
// The rooms are in memory: one server, one meeting point.

// What a message to a room may be at most: the room reads 32,000 characters of it.
const signalMessageLimit = 1 << 20

// meetingPoint holds the rooms that have somebody in them.
type meetingPoint struct {
	ice []rooms.IceServer

	mu    sync.Mutex
	rooms map[string]*room
}

// room is one room: one thing at a time in it, as a Durable Object works.
type room struct {
	name  string
	mu    sync.Mutex
	seats []*seated
}

type seated struct {
	seat   rooms.Seat
	socket *socket
}

func newMeetingPoint(stunURL string) *meetingPoint {
	point := &meetingPoint{rooms: map[string]*room{}, ice: []rooms.IceServer{}}
	if stunURL != "" {
		point.ice = []rooms.IceServer{{URLs: stunURL}}
	}
	return point
}

// signal is GET /signal/<room>: a WebSocket into the room.
func (s *server) signal(c fiber.Ctx) error {
	name := c.Params("room")
	if !rooms.Name.MatchString(name) {
		return plain(c, fiber.StatusNotFound, "There is nothing here.")
	}
	if !isUpgrade(c) {
		return plain(c, fiber.StatusUpgradeRequired, "WebSocket required.")
	}
	// Pages of this site meet here, and no other site's.
	if origin := c.Get(fiber.HeaderOrigin); origin != "" && !s.isOwnOrigin(c, origin) {
		return plain(c, fiber.StatusForbidden, "Origin not allowed.")
	}
	if _, ok := asker(c); !ok {
		return refuse(fiber.StatusUnauthorized, "Sign in first.")
	}
	var r *room
	var me *seated
	return s.upgrade(c, nil, signalMessageLimit,
		func(conn *socket) { r, me = s.meeting.enter(name, conn) },
		func(conn *socket, text []byte) {
			// A browser says "ping" now and then to keep its connection.
			if string(text) == "ping" {
				_ = conn.Send([]byte("pong"))
				return
			}
			r.said(me, string(text), s.meeting.ice)
		},
		func(conn *socket) { conn.Close(1003, "Text is expected here.") },
		func() { s.meeting.leave(r, me) })
}

func (p *meetingPoint) enter(name string, conn *socket) (*room, *seated) {
	p.mu.Lock()
	defer p.mu.Unlock()
	r, ok := p.rooms[name]
	if !ok {
		r = &room{name: name}
		p.rooms[name] = r
	}
	me := &seated{seat: rooms.Seat{ID: uuid.NewString()}, socket: conn}
	r.mu.Lock()
	r.seats = append(r.seats, me)
	r.mu.Unlock()
	return r, me
}

func (p *meetingPoint) leave(r *room, me *seated) {
	r.mu.Lock()
	r.seats = slices.DeleteFunc(r.seats, func(other *seated) bool { return other == me })
	r.apply(rooms.OnClose(r.list(), me.seat))
	r.mu.Unlock()

	// Nobody waits in an empty room.
	p.mu.Lock()
	defer p.mu.Unlock()
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.seats) == 0 && p.rooms[r.name] == r {
		delete(p.rooms, r.name)
	}
}

func (r *room) said(me *seated, text string, ice []rooms.IceServer) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.apply(rooms.OnMessage(r.name, r.list(), me.seat, text, func() []rooms.IceServer { return ice }))
}

func (r *room) list() []rooms.Seat {
	seats := make([]rooms.Seat, len(r.seats))
	for i, one := range r.seats {
		seats[i] = one.seat
	}
	return seats
}

// apply does what the room said is to be done; r.mu is held.
func (r *room) apply(effects []rooms.Effect) {
	for _, effect := range effects {
		at := slices.IndexFunc(r.seats, func(one *seated) bool { return one.seat.ID == effect.ID })
		if at < 0 {
			continue
		}
		one := r.seats[at]
		switch effect.Do {
		case rooms.Send:
			if text, err := effect.Message.MarshalJSON(); err == nil {
				// A socket that is gone already says so when it is read.
				_ = one.socket.Send(text)
			}
		case rooms.SeatAs:
			one.seat.Role = effect.Role
		case rooms.Close:
			one.socket.Close(1000, "Goodbye.")
		}
	}
}
