// Package rooms is the room of a shared session (J19), as the meeting point keeps it: who is
// in it, and who gets which message. It says what the web app's `src/collab/rooms.ts` says,
// which the Cloudflare Worker and the app's dev server run; the two are held to one another by
// the scenarios in internal/api/testdata/rooms.json, which the tests of both play.
//
// Browsers meet here to find each other. What they say to each other afterwards goes from
// browser to browser, but for two browsers that find no direct way: theirs is passed on here
// (`relay`), encrypted by them with a key the server never sees.
//
// No state of its own and no sockets: the seats are given with every call, and what is to be
// done comes back as a list of effects, in the order they are to be done.
package rooms

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"regexp"
	"unicode/utf16"
)

// A host and this many guests: every guest is a connection of the host's browser.
const MaxGuests = 12

// MaxMessage is the most a message may be, in the characters of JavaScript (UTF-16 units):
// a message of the handshake is a few thousand.
const MaxMessage = 32_000

// Name is a room's name: 128 bits of a hash, as 22 characters.
var Name = regexp.MustCompile(`^[A-Za-z0-9_-]{22}$`)

// Role is what somebody in a room is there for; "" is somebody who has not said yet.
type Role string

const (
	Host  Role = "host"
	Guest Role = "guest"
)

// Seat is somebody connected to the room.
type Seat struct {
	ID   string
	Role Role
}

// IceServer is a server WebRTC asks on its way to a direct connection: STUN. (The Worker
// hands out TURN servers too, where it has a key of Cloudflare's for them.)
type IceServer struct {
	URLs string `json:"urls"`
}

// Message is what the room says to a browser, as JSON.
type Message struct {
	Type string
	Ice  []IceServer
	Peer string
	From string
	Data json.RawMessage
}

// MarshalJSON writes the message with its fields as rooms.ts has them: `ice` always on
// "hosting" and "joining" (an empty list too), and `data` on "signal" and "relay" even when
// it is null.
func (m Message) MarshalJSON() ([]byte, error) {
	fields := []field{{"type", m.Type}}
	switch m.Type {
	case "hosting", "joining":
		fields = append(fields, field{"ice", nonNil(m.Ice)})
	case "joined":
		fields = append(fields, field{"peer", m.Peer})
		if m.Ice != nil {
			fields = append(fields, field{"ice", m.Ice})
		}
	case "left":
		fields = append(fields, field{"peer", m.Peer})
	case "signal", "relay":
		if m.From != "" {
			fields = append(fields, field{"from", m.From})
		}
		if m.Data != nil {
			fields = append(fields, field{"data", m.Data})
		}
	}
	return marshalFields(fields)
}

// Do is what the server is to do with a socket.
type Do string

const (
	Send   Do = "send"
	SeatAs Do = "seat"
	Close  Do = "close"
)

// Effect is one thing to do: send a message to a seat, give a seat its role, or close it.
type Effect struct {
	Do      Do
	ID      string
	Message Message
	Role    Role
}

func send(to string, message Message) Effect { return Effect{Do: Send, ID: to, Message: message} }
func closeSeat(id string) Effect             { return Effect{Do: Close, ID: id} }

// Of gives the name of the room a secret opens: it goes into the link, the secret stays with
// the host.
func Of(secret string) string {
	hash := sha256.Sum256([]byte(secret))
	return base64.RawURLEncoding.EncodeToString(hash[:16])
}

// toRoom is what a browser says to the room.
type toRoom struct {
	Type   string
	Secret string
	To     string
	Data   json.RawMessage
}

func parse(text string) (toRoom, bool) {
	if len(utf16.Encode([]rune(text))) > MaxMessage {
		return toRoom{}, false
	}
	var said map[string]json.RawMessage
	if err := json.Unmarshal([]byte(text), &said); err != nil || said == nil {
		return toRoom{}, false
	}
	var kind string
	if err := json.Unmarshal(said["type"], &kind); err != nil {
		return toRoom{}, false
	}
	str := func(name string) (string, bool) {
		raw, there := said[name]
		if !there {
			return "", true
		}
		var value string
		if err := json.Unmarshal(raw, &value); err != nil || string(raw) == "null" {
			return "", false
		}
		return value, true
	}
	switch kind {
	case "host":
		raw, there := said["secret"]
		var secret string
		if !there || json.Unmarshal(raw, &secret) != nil || string(raw) == "null" {
			return toRoom{}, false
		}
		return toRoom{Type: "host", Secret: secret}, true
	case "join":
		return toRoom{Type: "join"}, true
	case "signal":
		to, ok := str("to")
		if !ok {
			return toRoom{}, false
		}
		// What is said in a handshake is passed on as it is; nothing said is nothing.
		return toRoom{Type: "signal", To: to, Data: said["data"]}, true
	case "relay":
		to, ok := str("to")
		raw, there := said["data"]
		var data string
		if !ok || !there || json.Unmarshal(raw, &data) != nil || string(raw) == "null" {
			return toRoom{}, false
		}
		return toRoom{Type: "relay", To: to, Data: raw}, true
	}
	return toRoom{}, false
}

// OnMessage is what is to be done when somebody in the room said something. seats:
// everybody connected, the speaker too. ice gives the servers a new connection is to use; it
// is asked only for somebody who takes a seat.
func OnMessage(room string, seats []Seat, from Seat, text string, ice func() []IceServer) []Effect {
	said, ok := parse(text)
	// Nothing this room understands: whoever sends it has no business here.
	if !ok {
		return []Effect{closeSeat(from.ID)}
	}
	host, hosted := find(seats, func(seat Seat) bool { return seat.Role == Host })

	switch said.Type {
	case "host":
		if from.Role != "" || hosted || Of(said.Secret) != room {
			return []Effect{send(from.ID, Message{Type: "refused"}), closeSeat(from.ID)}
		}
		return []Effect{{Do: SeatAs, ID: from.ID, Role: Host}, send(from.ID, Message{Type: "hosting", Ice: ice()})}
	case "join":
		if from.Role != "" {
			return []Effect{closeSeat(from.ID)}
		}
		if !hosted {
			return []Effect{send(from.ID, Message{Type: "nobody"}), closeSeat(from.ID)}
		}
		guests := 0
		for _, seat := range seats {
			if seat.Role == Guest {
				guests++
			}
		}
		if guests >= MaxGuests {
			return []Effect{send(from.ID, Message{Type: "full"}), closeSeat(from.ID)}
		}
		servers := nonNil(ice())
		return []Effect{
			{Do: SeatAs, ID: from.ID, Role: Guest},
			send(from.ID, Message{Type: "joining", Ice: servers}),
			send(host.ID, Message{Type: "joined", Peer: from.ID, Ice: servers}),
		}
	}

	// The handshake of two browsers, and what two say that found no direct way: between a
	// guest and the host only, never guest to guest.
	passed := Message{Type: said.Type, Data: said.Data}
	switch from.Role {
	case Guest:
		if !hosted {
			return nil
		}
		passed.From = from.ID
		return []Effect{send(host.ID, passed)}
	case Host:
		if guest, ok := find(seats, func(seat Seat) bool { return seat.ID == said.To && seat.Role == Guest }); ok {
			return []Effect{send(guest.ID, passed)}
		}
		return nil
	}
	return []Effect{closeSeat(from.ID)}
}

// OnClose is what is to be done when somebody's connection to the room is gone. seats: who
// is still there.
func OnClose(seats []Seat, gone Seat) []Effect {
	if gone.Role == Host {
		// Without its host a session is over, and nobody waits in a room without one.
		var effects []Effect
		for _, seat := range seats {
			if seat.ID != gone.ID {
				effects = append(effects, send(seat.ID, Message{Type: "ended"}), closeSeat(seat.ID))
			}
		}
		return effects
	}
	if host, ok := find(seats, func(seat Seat) bool { return seat.Role == Host }); ok && gone.Role == Guest {
		return []Effect{send(host.ID, Message{Type: "left", Peer: gone.ID})}
	}
	return nil
}

func find(seats []Seat, match func(Seat) bool) (Seat, bool) {
	for _, seat := range seats {
		if match(seat) {
			return seat, true
		}
	}
	return Seat{}, false
}

func nonNil(servers []IceServer) []IceServer {
	if servers == nil {
		return []IceServer{}
	}
	return servers
}

type field struct {
	name  string
	value any
}

// marshalFields writes a JSON object with its fields in the order given.
func marshalFields(fields []field) ([]byte, error) {
	out := []byte{'{'}
	for i, f := range fields {
		if i > 0 {
			out = append(out, ',')
		}
		name, _ := json.Marshal(f.name)
		value, err := json.Marshal(f.value)
		if err != nil {
			return nil, err
		}
		out = append(append(append(out, name...), ':'), value...)
	}
	return append(out, '}'), nil
}
