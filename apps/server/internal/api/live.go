package api

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"slices"
	"sync"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/mafigit/drillgram/apps/server/internal/rooms"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// Working together by account (J134, #86). Who opens a workspace is in its room here, under
// /api/workspaces/<id>/live, with everybody else who has it open: a member of the workspace or
// of its space (store.Role, J133), and nobody else (4404, turnedAway). The room says who each one is, as the server knows
// them: their user, their name, their role. What a browser says of itself is never asked.
//
// The browsers talk to each other directly (WebRTC): the room passes on their handshake, an
// offer, an answer and the addresses they can be reached at, and says from whom each piece
// is. The key that the connection is encrypted with is named in that handshake, so a browser
// knows whose browser it talks to only because the room is signed in and passes on what it is
// given whole (RFC 8827, RFC 8844). Past 8 people, or where two browsers find no direct way,
// the room passes on what they say to each other too (`relay`): plain, over the TLS of the
// server, which is trusted with the workspace anyway.
//
// Each browser writes its own changes to the log of the workspace, as its own user; the room
// passes on what the log kept (`kept`), so that nobody misses one. The rooms are in memory, as
// those of shared sessions by a link are (signal.go): one server, one place to meet.

// liveMessageLimit is the most a message to the room may be: a handshake is a few thousand
// characters, a piece passed on four thousand at most (frames.ts in the web app).
const liveMessageLimit = 64 << 10

// liveGone is how the room closes the socket of somebody who may not be in it, or not any more.
const liveGone = 4404

// notInRoom is what somebody signed in is told at the door of a room that is not open to them.
const notInRoom = "There is no such workspace, or you are no member of it."

// liveAskWithin is how long somebody waits at the door for the word on their role.
const liveAskWithin = 10 * time.Second

// The moments on somebody's way into a room at which who may be in it can change unseen.
const (
	// liveChecked: their role was read, and they have no seat yet.
	liveChecked = "checked"
	// liveSeatedAndAsked: they have a seat, and their role was read again.
	liveSeatedAndAsked = "seated and asked"
)

// liveMoment is told of each of these moments, by the id of the user on their way: a test holds the
// way there (export_test.go). It does nothing else.
var liveMoment = func(moment, user string) {}

// liveSeat is somebody in the room, as the server knows them. Colour: the lowest number no
// other seat has, so that everybody draws everybody in the same colour.
type liveSeat struct {
	ID     string `json:"id"`
	User   string `json:"user"`
	Name   string `json:"name"`
	Role   string `json:"role"`
	Colour int    `json:"colour"`
}

type liveRooms struct {
	ice []rooms.IceServer

	mu    sync.Mutex
	rooms map[string]*liveRoom
}

// liveRoom is the room of one workspace: one thing at a time in it.
type liveRoom struct {
	workspace string
	mu        sync.Mutex
	seats     []*liveSeated
	// arriving have a seat kept for them and are not in the room yet (enter): asked again when it
	// changes who may be in it, and else neither told anything nor told of.
	arriving []*liveSeated
}

type liveSeated struct {
	seat   liveSeat
	socket *socket
	// toldRole: whoever changed their role told the room so, after they had their seat.
	toldRole bool
}

func newLiveRooms(stunURL string) *liveRooms {
	live := &liveRooms{rooms: map[string]*liveRoom{}, ice: []rooms.IceServer{}}
	if stunURL != "" {
		live.ice = []rooms.IceServer{{URLs: stunURL}}
	}
	return live
}

// enterLive is GET /api/workspaces/:id/live: a WebSocket into the room of a workspace.
func (s *server) enterLive(c fiber.Ctx) error {
	if !isUpgrade(c) {
		return plain(c, fiber.StatusUpgradeRequired, "WebSocket required.")
	}
	// The pages of this site, and no other site's: a socket is no request that sameSite sees.
	if origin := c.Get(fiber.HeaderOrigin); origin != "" && !s.isOwnOrigin(c, origin) {
		return plain(c, fiber.StatusForbidden, "Origin not allowed.")
	}
	workspace, asking, err := s.workspace(c, store.RoleViewer)
	if errors.Is(err, store.ErrNotFound) {
		return s.turnedAway(c)
	}
	if err != nil {
		return err
	}
	name := asking.user.Name
	if name == "" {
		name = asking.user.Email
	}
	seat := liveSeat{ID: uuid.NewString(), User: asking.user.ID, Name: name, Role: workspace.Role}
	var r *liveRoom
	var me *liveSeated
	return s.upgrade(c, nil, liveMessageLimit,
		func(conn *socket) {
			liveMoment(liveChecked, seat.User)
			if r, me = s.enterRoom(workspace.ID, seat, conn); me == nil {
				conn.Close(liveGone, notInRoom)
			}
		},
		func(conn *socket, text []byte) {
			if me == nil {
				return
			}
			if string(text) == "ping" {
				_ = conn.Send([]byte("pong"))
				return
			}
			r.said(me, text)
		},
		func(conn *socket) { conn.Close(1003, "Text is expected here.") },
		func() {
			if me != nil {
				s.live.leave(r, me)
			}
		})
}

// enterRoom takes somebody into the room of a workspace with the role they have there now, or
// gives no seat back when they have none. What they may do was read before (enterLive), and may
// have changed since: who was in no room then was not asked again (recheckLive). So they take a
// seat first, from where on every change asks for them, and are asked for once more; only then
// are they let in, and the others told.
func (s *server) enterRoom(workspace string, seat liveSeat, conn *socket) (*liveRoom, *liveSeated) {
	r, me := s.live.arrive(workspace, seat, conn)
	// Not the request's context: that is over once the connection is a WebSocket.
	ctx, cancel := context.WithTimeout(context.Background(), liveAskWithin)
	defer cancel()
	role, err := s.store.Role(ctx, workspace, seat.User)
	liveMoment(liveSeatedAndAsked, seat.User)
	if err != nil {
		if !errors.Is(err, store.ErrNotFound) {
			// Not known is not let in. The browser takes the end of the connection for a server that
			// fails, and tries again.
			slog.Error("a role was not asked again at the door of a room", "workspace", workspace, "error", err)
			conn.Close(1011, "The server could not look up your role.")
		}
		s.live.leave(r, me)
		return nil, nil
	}
	if !s.live.enter(r, me, role) {
		s.live.leave(r, me)
		return nil, nil
	}
	return r, me
}

// turnedAway lets the connection of somebody signed in come up and closes it at once, with nothing
// said before: a page never learns why a WebSocket was refused, only why one was closed, and would
// take the refusal for a network that fails and try again for ever. The store tells a workspace of
// somebody else and one that is not there apart no more than this does.
func (s *server) turnedAway(c fiber.Ctx) error {
	return s.upgrade(c, nil, liveMessageLimit,
		func(conn *socket) { conn.Close(liveGone, notInRoom) },
		func(*socket, []byte) {}, nil, func() {})
}

// arrive keeps a seat in the room of a workspace for somebody who is not in it yet.
func (l *liveRooms) arrive(workspace string, seat liveSeat, conn *socket) (*liveRoom, *liveSeated) {
	l.mu.Lock()
	defer l.mu.Unlock()
	r, ok := l.rooms[workspace]
	if !ok {
		r = &liveRoom{workspace: workspace}
		l.rooms[workspace] = r
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	me := &liveSeated{seat: seat, socket: conn}
	r.arriving = append(r.arriving, me)
	return r, me
}

// enter lets somebody who has a seat kept for them into the room, with a role that was read after
// they had it, and tells the others; false: they were taken out since. A role that the room was
// told of in the meantime was read after a later change than this one.
func (l *liveRooms) enter(r *liveRoom, me *liveSeated, role string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	at := slices.Index(r.arriving, me)
	if at < 0 {
		return false
	}
	r.arriving = slices.Delete(r.arriving, at, at+1)
	if !me.toldRole {
		me.seat.Role = role
	}
	for slices.ContainsFunc(r.seats, func(other *liveSeated) bool { return other.seat.Colour == me.seat.Colour }) {
		me.seat.Colour++
	}
	for _, other := range r.seats {
		other.send(liveMessage{Type: "joined", Seat: me.seat})
	}
	r.seats = append(r.seats, me)
	seats := make([]liveSeat, len(r.seats))
	for i, one := range r.seats {
		seats[i] = one.seat
	}
	me.send(liveMessage{Type: "welcome", You: me.seat.ID, Ice: l.ice, Seats: seats})
	return true
}

// leave gives back a seat, of somebody in the room or on their way into it, or taken out of it
// before; a room nobody is in goes.
func (l *liveRooms) leave(r *liveRoom, me *liveSeated) {
	l.mu.Lock()
	defer l.mu.Unlock()
	r.mu.Lock()
	defer r.mu.Unlock()
	r.arriving = slices.DeleteFunc(r.arriving, func(one *liveSeated) bool { return one == me })
	r.remove(me)
	if len(r.seats) == 0 && len(r.arriving) == 0 && l.rooms[r.workspace] == r {
		delete(l.rooms, r.workspace)
	}
}

// remove takes a seat out of the room and tells the others; r.mu is held. False: it was out already.
func (r *liveRoom) remove(me *liveSeated) bool {
	at := slices.Index(r.seats, me)
	if at < 0 {
		return false
	}
	r.seats = slices.Delete(r.seats, at, at+1)
	for _, other := range r.seats {
		other.send(liveMessage{Type: "left", Seat: me.seat.ID})
	}
	return true
}

// room is the room of a workspace when somebody has it open.
func (l *liveRooms) room(workspace string) *liveRoom {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.rooms[workspace]
}

// said is what a browser says to the room: a piece of a handshake, or what it says to a browser
// it has no direct way to. To another seat of the room only, and with its sender, as the
// server knows it. Anything else: the browser has no business here.
func (r *liveRoom) said(me *liveSeated, text []byte) {
	var message struct {
		Type string          `json:"type"`
		To   string          `json:"to"`
		Data json.RawMessage `json:"data"`
	}
	known := json.Unmarshal(text, &message) == nil && (message.Type == "signal" || message.Type == "relay")
	if known && message.Type == "relay" {
		var piece string
		known = json.Unmarshal(message.Data, &piece) == nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	// Out of the room, and their browser has not answered that yet.
	if !slices.Contains(r.seats, me) {
		return
	}
	if !known {
		me.socket.Close(1000, "Goodbye.")
		return
	}
	if message.To == me.seat.ID {
		return
	}
	at := slices.IndexFunc(r.seats, func(other *liveSeated) bool { return other.seat.ID == message.To })
	if at < 0 {
		return
	}
	passed := liveMessage{Type: message.Type, From: me.seat.ID}
	if message.Data != nil {
		passed.Data = message.Data
	}
	r.seats[at].send(passed)
}

// kept tells the room of a workspace what its log kept after the entry numbered after.
func (l *liveRooms) kept(ctx context.Context, db *store.Store, workspace string, after int64) {
	r := l.room(workspace)
	if r == nil {
		return
	}
	head, entries, err := db.Log(ctx, workspace, after)
	if err != nil {
		// The answer to the append is not held up: the browsers read the log at their next change.
		slog.Error("the room of a workspace was not told what its log kept", "workspace", workspace, "error", err)
		return
	}
	views := viewLogEntries(entries)
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, one := range r.seats {
		one.send(liveMessage{Type: "kept", Head: head, Entries: views})
	}
}

// users are the users who have a workspace open or are on their way into its room, each once.
func (l *liveRooms) users(workspace string) []string {
	r := l.room(workspace)
	if r == nil {
		return nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	var users []string
	for _, there := range [][]*liveSeated{r.seats, r.arriving} {
		for _, one := range there {
			if !slices.Contains(users, one.seat.User) {
				users = append(users, one.seat.User)
			}
		}
	}
	return users
}

// roleChanged tells the room what a user may do now, when that is another role than they had:
// "" when nothing lets them in any more (no member of the workspace nor of its space), and then
// they are out of the room at once. Who is on their way into it learns that at its door (enter).
func (l *liveRooms) roleChanged(workspace, user, role string) {
	r := l.room(workspace)
	if r == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.arriving = slices.DeleteFunc(r.arriving, func(one *liveSeated) bool {
		if one.seat.User != user {
			return false
		}
		one.seat.Role, one.toldRole = role, true
		return role == ""
	})
	for _, one := range slices.Clone(r.seats) {
		if one.seat.User != user {
			continue
		}
		if role == "" {
			r.remove(one)
			one.socket.Close(liveGone, "You are no member of this workspace any more.")
			continue
		}
		if one.seat.Role == role {
			continue
		}
		one.seat.Role = role
		for _, other := range r.seats {
			other.send(liveMessage{Type: "role", Seat: one.seat.ID, Role: role})
		}
	}
}

// gone sends everybody out of the room of a workspace that was deleted.
func (l *liveRooms) gone(workspace string) {
	r := l.room(workspace)
	if r == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.arriving = nil
	for _, one := range slices.Clone(r.seats) {
		r.remove(one)
		one.socket.Close(liveGone, "This workspace is not there any more.")
	}
}

// liveMessage is what the room says, its fields in this order, those not set left out.
type liveMessage struct {
	Type    string `json:"type"`
	You     any    `json:"you,omitempty"`
	Ice     any    `json:"ice,omitempty"`
	Seats   any    `json:"seats,omitempty"`
	Seat    any    `json:"seat,omitempty"`
	Role    any    `json:"role,omitempty"`
	From    any    `json:"from,omitempty"`
	Data    any    `json:"data,omitempty"`
	Head    any    `json:"head,omitempty"`
	Entries any    `json:"entries,omitempty"`
}

func (one *liveSeated) send(message liveMessage) {
	text, err := json.Marshal(message)
	if err == nil {
		// A socket that is gone already says so when it is read.
		_ = one.socket.Send(text)
	}
}
