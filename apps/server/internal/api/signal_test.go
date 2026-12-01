package api_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/fasthttp/websocket"

	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/rooms"
)

// J19: working together. The browsers of a shared session meet in a room under
// /signal/<room>, as at the Worker of the app without a server (apps/web/worker/signalRoom.ts).

const stun = "stun:stun.example.org:3478"

type roomStep struct {
	Open    string                     `json:"open"`
	Say     string                     `json:"say"`
	Message json.RawMessage            `json:"message"`
	Text    *string                    `json:"text"`
	Leave   string                     `json:"leave"`
	Hear    map[string]json.RawMessage `json:"hear"`
}

// The scenarios the rooms of the web app play too (testdata/rooms.json).
func TestTheRoomsAreTheWorkersRooms(t *testing.T) {
	var file struct {
		Secret    string          `json:"secret"`
		Ice       json.RawMessage `json:"ice"`
		Scenarios []struct {
			Name  string     `json:"name"`
			Steps []roomStep `json:"steps"`
		} `json:"scenarios"`
	}
	fixture(t, "rooms.json", &file)
	room := rooms.Of(file.Secret)

	for _, scenario := range file.Scenarios {
		t.Run(scenario.Name, func(t *testing.T) {
			s := start(t, func(cfg *config.Config) { cfg.StunURL = stun })
			address := s.listen()
			ada := s.user("ada@example.org")
			sockets := map[string]*websocket.Conn{}
			// What stands for what: the room's ids are learnt as they are heard.
			names := map[string]string{"$secret": file.Secret, "$room": room}
			fill := func(text string) string {
				for name, value := range names {
					text = strings.ReplaceAll(text, `"`+name+`"`, encode(t, value))
				}
				return strings.ReplaceAll(text, `"$ice"`, string(file.Ice))
			}

			for at, step := range scenario.Steps {
				switch {
				case step.Open != "":
					conn, _, err := ada.dial(address, "/signal/"+room, nil)
					if err != nil {
						t.Fatalf("step %d: %v", at, err)
					}
					t.Cleanup(func() { conn.Close() })
					sockets[step.Open] = conn
				case step.Say != "":
					said := fill(string(step.Message))
					if step.Text != nil {
						said = *step.Text
					}
					if err := sockets[step.Say].WriteMessage(websocket.TextMessage, []byte(said)); err != nil {
						t.Fatalf("step %d: %v", at, err)
					}
				case step.Leave != "":
					sockets[step.Leave].Close()
				default:
					for who, expected := range step.Hear {
						var events []json.RawMessage
						if err := json.Unmarshal(expected, &events); err != nil {
							t.Fatal(err)
						}
						for _, event := range events {
							got := next(t, sockets[who])
							if string(event) == `"closed"` {
								if got.closed == nil || got.closed.Code != websocket.CloseNormalClosure {
									t.Fatalf("step %d: %s got %+v, want it closed", at, who, got)
								}
								continue
							}
							if got.closed != nil {
								t.Fatalf("step %d: %s was closed (%v), want %s", at, who, got.closed, event)
							}
							var raw struct {
								Text *string `json:"text"`
							}
							if json.Unmarshal(event, &raw) == nil && raw.Text != nil {
								if got.text != *raw.Text {
									t.Fatalf("step %d: %s got %q, want %q", at, who, got.text, *raw.Text)
								}
								continue
							}
							learn(names, event, got.text)
							want := decode(t, fill(string(event)))
							if !sameJSON(want, decode(t, got.text), false) {
								t.Fatalf("step %d: %s got %s, want %s", at, who, got.text, encode(t, want))
							}
						}
					}
				}
			}
		})
	}
}

// learn takes the ids that a message names where the scenario has a name for them.
func learn(names map[string]string, want json.RawMessage, got string) {
	var expected, heard map[string]any
	if json.Unmarshal(want, &expected) != nil || json.Unmarshal([]byte(got), &heard) != nil {
		return
	}
	for _, field := range []string{"peer", "from"} {
		name, ok := expected[field].(string)
		if !ok || !strings.HasPrefix(name, "$") {
			continue
		}
		if _, known := names[name]; !known {
			if id, ok := heard[field].(string); ok {
				names[name] = id
			}
		}
	}
}

func TestOnlySignedInPagesOfTheServerMeet(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada := s.user("ada@example.org")
	room := rooms.Of("a secret")

	conn, answer, err := s.client().dial(address, "/signal/"+room, nil)
	refusedWith(t, http.StatusUnauthorized, conn, answer, err)
	conn, answer, err = ada.dial(address, "/signal/"+room, http.Header{"Origin": {"https://elsewhere.example.org"}})
	refusedWith(t, http.StatusForbidden, conn, answer, err)
	conn, answer, err = ada.dial(address, "/signal/not-a-room", nil)
	refusedWith(t, http.StatusNotFound, conn, answer, err)
	if got := ada.get("/signal/" + room).is(http.StatusUpgradeRequired); got.body != "WebSocket required." {
		t.Fatalf("the answer is %q", got.body)
	}
	// A browser that does not say where its page is from is let in, as at the Worker.
	conn, _, err = ada.dial(address, "/signal/"+room, http.Header{"Origin": nil})
	if err != nil {
		t.Fatal(err)
	}
	conn.Close()
}

// The servers a browser asks on its way to a direct connection: the STUN server the server is
// told of, or none, so that by default no browser is sent outside the deployment.
func TestARoomNamesTheStunServerItIsToldOf(t *testing.T) {
	for want, cfg := range map[string]func(*config.Config){
		`[]`: func(*config.Config) {},
		`[{"urls":"stun:stun.example.org:3478"}]`: func(cfg *config.Config) { cfg.StunURL = "stun:stun.example.org:3478" },
	} {
		s := start(t, cfg)
		address := s.listen()
		conn, _, err := s.user("ada@example.org").dial(address, "/signal/"+rooms.Of("secret"), nil)
		if err != nil {
			t.Fatal(err)
		}
		if err := conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"host","secret":"secret"}`)); err != nil {
			t.Fatal(err)
		}
		if got := next(t, conn).text; got != `{"type":"hosting","ice":`+want+`}` {
			t.Errorf("the host was told %s", got)
		}
		conn.Close()
	}
}

func TestARoomHasAHostAndTwelveGuestsAtMost(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada := s.user("ada@example.org")
	room := rooms.Of("secret")
	open := func() *websocket.Conn {
		t.Helper()
		conn, _, err := ada.dial(address, "/signal/"+room, nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.Close() })
		return conn
	}
	say := func(conn *websocket.Conn, text string) {
		t.Helper()
		if err := conn.WriteMessage(websocket.TextMessage, []byte(text)); err != nil {
			t.Fatal(err)
		}
	}
	host := open()
	say(host, `{"type":"host","secret":"secret"}`)
	next(t, host)
	for range 12 {
		guest := open()
		say(guest, `{"type":"join"}`)
		if got := next(t, guest).text; !strings.HasPrefix(got, `{"type":"joining"`) {
			t.Fatalf("a guest was told %s", got)
		}
		next(t, host)
	}
	late := open()
	say(late, `{"type":"join"}`)
	if got := next(t, late).text; got != `{"type":"full"}` {
		t.Fatalf("the thirteenth guest was told %s", got)
	}
	closedWith(t, late, websocket.CloseNormalClosure, "Goodbye.")
}

func TestARoomTakesTextOnly(t *testing.T) {
	s := start(t)
	address := s.listen()
	conn, _, err := s.user("ada@example.org").dial(address, "/signal/"+rooms.Of("secret"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err := conn.WriteMessage(websocket.BinaryMessage, []byte{1, 2, 3}); err != nil {
		t.Fatal(err)
	}
	closedWith(t, conn, websocket.CloseUnsupportedData, "Text is expected here.")
}
