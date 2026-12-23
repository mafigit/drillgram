package api

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"slices"
	"sync"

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
}

type liveSeated struct {
	seat   liveSeat
	socket *socket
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
		return turnedAway(c)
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
	return upgrade(c, nil, liveMessageLimit,
		func(conn *socket) {
			liveMoment(liveChecked, seat.User)
			r, me = s.live.enter(workspace.ID, seat, conn)
		},
		func(conn *socket, text []byte) {
			if string(text) == "ping" {
				_ = conn.Send([]byte("pong"))
				return
			}
			r.said(me, text)
		},
		func(conn *socket) { conn.Close(1003, "Text is expected here.") },
		func() { s.live.leave(r, me) })
}

// turnedAway lets the connection of somebody signed in come up and closes it at once, with nothing
// said before: a page never learns why a WebSocket was refused, only why one was closed, and would
// take the refusal for a network that fails and try again for ever. The store tells a workspace of
// somebody else and one that is not there apart no more than this does.
func turnedAway(c fiber.Ctx) error {
	return upgrade(c, nil, liveMessageLimit,
		func(conn *socket) { conn.Close(liveGone, "There is no such workspace, or you are no member of it.") },
		func(*socket, []byte) {}, nil, func() {})
}

func (l *liveRooms) enter(workspace string, seat liveSeat, conn *socket) (*liveRoom, *liveSeated) {
	l.mu.Lock()
	defer l.mu.Unlock()
	r, ok := l.rooms[workspace]
	if !ok {
		r = &liveRoom{workspace: workspace}
		l.rooms[workspace] = r
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	for slices.ContainsFunc(r.seats, func(other *liveSeated) bool { return other.seat.Colour == seat.Colour }) {
		seat.Colour++
	}
	me := &liveSeated{seat: seat, socket: conn}
	for _, other := range r.seats {
		other.send(liveMessage{Type: "joined", Seat: seat})
	}
	r.seats = append(r.seats, me)
	seats := make([]liveSeat, len(r.seats))
	for i, one := range r.seats {
		seats[i] = one.seat
	}
	me.send(liveMessage{Type: "welcome", You: seat.ID, Ice: l.ice, Seats: seats})
	return r, me
}

func (l *liveRooms) leave(r *liveRoom, me *liveSeated) {
	l.mu.Lock()
	defer l.mu.Unlock()
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.remove(me) && len(r.seats) == 0 && l.rooms[r.workspace] == r {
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

// users are the users who have a workspace open, each once.
func (l *liveRooms) users(workspace string) []string {
	r := l.room(workspace)
	if r == nil {
		return nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	var users []string
	for _, one := range r.seats {
		if !slices.Contains(users, one.seat.User) {
			users = append(users, one.seat.User)
		}
	}
	return users
}

// roleChanged tells the room what a user may do now, when that is another role than they had:
// "" when nothing lets them in any more (no member of the workspace nor of its space), and then
// they are out of the room at once.
func (l *liveRooms) roleChanged(workspace, user, role string) {
	r := l.room(workspace)
	if r == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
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
