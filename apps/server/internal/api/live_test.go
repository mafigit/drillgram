package api_test

import (
	"encoding/json"
	"net/http"
	"reflect"
	"slices"
	"testing"

	"github.com/fasthttp/websocket"

	"github.com/mafigit/drillgram/apps/server/internal/config"
)

// J134 (#86): working together by account. Who opens a workspace is in its room on the server
// (/api/workspaces/<id>/live), with everybody else who has it open. The room lets in its
// members only, says who each one is as the server knows them, passes on what one browser says
// to another saying from whom, and passes on what the log kept.

// livePath is the room of a workspace.
func livePath(workspace string) string { return "/api/workspaces/" + workspace + "/live" }

// atTheDoor is what the room tells who may not be in it, whether there is such a workspace or not.
const atTheDoor = "There is no such workspace, or you are no member of it."

// enter opens the room of a workspace as a browser of the client does.
func (c *client) enter(t *testing.T, address, workspace string) *websocket.Conn {
	t.Helper()
	conn, _, err := c.dial(address, livePath(workspace), nil)
	if err != nil {
		t.Fatalf("the room was not opened: %v", err)
	}
	t.Cleanup(func() { conn.Close() })
	return conn
}

// hears reads the next message of a socket as JSON, and fails unless it holds what is wanted.
func hears(t *testing.T, conn *websocket.Conn, want string) map[string]any {
	t.Helper()
	got := next(t, conn)
	if got.closed != nil {
		t.Fatalf("the socket was closed (%v), want %s", got.closed, want)
	}
	if !sameJSON(decode(t, want), decode(t, got.text), true) {
		t.Fatalf("heard %s, want %s", got.text, want)
	}
	var said map[string]any
	_ = json.Unmarshal([]byte(got.text), &said)
	return said
}

func say(t *testing.T, conn *websocket.Conn, text string) {
	t.Helper()
	if err := conn.WriteMessage(websocket.TextMessage, []byte(text)); err != nil {
		t.Fatal(err)
	}
}

func idOf(t *testing.T, c *client) string {
	t.Helper()
	var me userView
	c.get("/api/me").is(http.StatusOK).into(&me)
	return me.ID
}

func TestTheRoomOfAWorkspaceLetsInItsMembersOnly(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	shared := workspaces(ada)[0].ID
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)

	conn, answer, err := s.client().dial(address, livePath(shared), nil)
	refusedWith(t, http.StatusUnauthorized, conn, answer, err)
	conn, answer, err = ada.dial(address, livePath(shared), http.Header{"Origin": {"https://elsewhere.example.org"}})
	refusedWith(t, http.StatusForbidden, conn, answer, err)
	if got := ada.get(livePath(shared)).is(http.StatusUpgradeRequired); got.body != "WebSocket required." {
		t.Fatalf("the answer is %q", got.body)
	}

	// A viewer is a member: in, and named so.
	hears(t, ada.enter(t, address, shared), `{"type":"welcome"}`)
	hears(t, ben.enter(t, address, shared), `{"type":"welcome"}`)
}

// A browser is told only of a connection that came up why it was closed: one that is refused looks to
// it like a network that fails, and it would try for ever. So who is signed in and may not be in the
// room is let up to its door and told there. The words and all before them are the same for a
// workspace of somebody else, one that is deleted and one that never was: nobody learns from the room
// that a workspace exists.
func TestTheRoomTellsWhoMayNotBeInItAtTheDoorAndNothingElse(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada, ben, eve := s.user("ada@example.org"), s.user("ben@example.org"), s.user("eve@example.org")
	shared := workspaces(ada)[0].ID
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	var empty, deleted workspaceView
	ada.post("/api/workspaces", obj{"name": "Nobody has it open"}).is(http.StatusCreated).into(&empty)
	ada.post("/api/workspaces", obj{"name": "Deleted"}).is(http.StatusCreated).into(&deleted)
	ada.delete("/api/workspaces/" + deleted.ID).is(http.StatusNoContent)
	adaSocket := ada.enter(t, address, shared)
	adaSeat := hears(t, adaSocket, `{"type":"welcome"}`)["you"].(string)

	var first http.Header
	for what, id := range map[string]string{"of somebody else, open": shared, "of somebody else": empty.ID, "deleted": deleted.ID, "never there": "00000000-0000-4000-8000-000000000000", "no id": "shop"} {
		conn, answer, err := eve.dial(address, livePath(id), nil)
		if err != nil {
			t.Fatalf("%s: the connection did not come up: %v", what, err)
		}
		t.Cleanup(func() { conn.Close() })
		// What the server says as the connection comes up is the same but for the time and the answer to the browser's own key.
		answer.Header.Del("Date")
		answer.Header.Del("Sec-Websocket-Accept")
		if first == nil {
			first = answer.Header
		} else if !reflect.DeepEqual(first, answer.Header) {
			t.Fatalf("%s: the headers are %v, those of another %v", what, answer.Header, first)
		}
		// Whatever is said at the door is answered by nobody and heard by nobody.
		_ = conn.WriteMessage(websocket.TextMessage, []byte("ping"))
		_ = conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"relay","to":"`+adaSeat+`","data":".{}"}`))
		closedWith(t, conn, 4404, atTheDoor)
	}

	// Nobody in the room heard of it, and no seat was taken: what Ada hears next is Ben, with the first colour after hers.
	hears(t, ben.enter(t, address, shared), `{"type":"welcome","seats":[{"name":"ada","colour":0},{"name":"ben","colour":1}]}`)
	hears(t, adaSocket, `{"type":"joined","seat":{"name":"ben","colour":1}}`)
}

func TestTheRoomSaysWhoIsThereAsTheServerKnowsThem(t *testing.T) {
	s := start(t, func(cfg *config.Config) { cfg.StunURL = stun })
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	adaID, benID := idOf(t, ada), idOf(t, ben)
	shared := workspaces(ada)[0].ID
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)

	adaSocket := ada.enter(t, address, shared)
	welcome := hears(t, adaSocket, `{"type":"welcome","ice":[{"urls":"`+stun+`"}],"seats":[{"user":"`+adaID+`","name":"ada","role":"owner","colour":0}]}`)
	adaSeat := welcome["you"].(string)

	// What a browser says of itself counts for nothing: it says nothing of itself.
	benSocket := ben.enter(t, address, shared)
	welcome = hears(t, benSocket, `{"type":"welcome","seats":[{"id":"`+adaSeat+`","name":"ada","role":"owner","colour":0},{"user":"`+benID+`","name":"ben","role":"editor","colour":1}]}`)
	benSeat := welcome["you"].(string)
	hears(t, adaSocket, `{"type":"joined","seat":{"id":"`+benSeat+`","user":"`+benID+`","name":"ben","role":"editor","colour":1}}`)

	benSocket.Close()
	hears(t, adaSocket, `{"type":"left","seat":"`+benSeat+`"}`)
}

func TestTheServerStampsWhoSaidIt(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	shared := workspaces(ada)[0].ID
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	adaSocket := ada.enter(t, address, shared)
	adaSeat := hears(t, adaSocket, `{"type":"welcome"}`)["you"].(string)
	benSocket := ben.enter(t, address, shared)
	benSeat := hears(t, benSocket, `{"type":"welcome"}`)["you"].(string)
	hears(t, adaSocket, `{"type":"joined"}`)

	// An offer that says it is from somebody else is from Ben: the server says so.
	say(t, benSocket, `{"type":"signal","to":"`+adaSeat+`","from":"`+adaSeat+`","data":{"description":{"type":"offer","sdp":"v=0"}}}`)
	got := next(t, adaSocket).text
	if want := `{"type":"signal","from":"` + benSeat + `","data":{"description":{"type":"offer","sdp":"v=0"}}}`; got != want {
		t.Fatalf("Ada heard %s, want %s", got, want)
	}
	say(t, adaSocket, `{"type":"relay","to":"`+benSeat+`","data":".{\"t\":\"pointer\"}"}`)
	if got, want := next(t, benSocket).text, `{"type":"relay","from":"`+adaSeat+`","data":".{\"t\":\"pointer\"}"}`; got != want {
		t.Fatalf("Ben heard %s, want %s", got, want)
	}

	// To nobody in the room, or to oneself: nothing is passed on. Nonsense: the socket is closed.
	say(t, benSocket, `{"type":"signal","to":"somebody","data":{}}`)
	say(t, benSocket, `{"type":"signal","to":"`+benSeat+`","data":{}}`)
	say(t, benSocket, `{"type":"host","secret":"x"}`)
	closedWith(t, benSocket, websocket.CloseNormalClosure, "Goodbye.")
	hears(t, adaSocket, `{"type":"left","seat":"`+benSeat+`"}`)
}

func TestTheRoomHearsWhatTheLogKept(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada, ben, cleo := s.user("ada@example.org"), s.user("ben@example.org"), s.user("cleo@example.org")
	benID := idOf(t, ben)
	shared := workspaces(ada)[0].ID
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "cleo@example.org", "role": "viewer"}).is(http.StatusCreated)
	sockets := []*websocket.Conn{ada.enter(t, address, shared)}
	hears(t, sockets[0], `{"type":"welcome"}`)
	sockets = append(sockets, ben.enter(t, address, shared))
	hears(t, sockets[1], `{"type":"welcome"}`)
	hears(t, sockets[0], `{"type":"joined"}`)
	sockets = append(sockets, cleo.enter(t, address, shared))
	hears(t, sockets[2], `{"type":"welcome"}`)
	hears(t, sockets[0], `{"type":"joined"}`)
	hears(t, sockets[1], `{"type":"joined"}`)

	// A viewer writes nothing: refused, and nobody hears of it.
	cleo.post("/api/workspaces/"+shared+"/log", obj{"after": 0, "entries": []obj{{"id": "c1", "type": "change"}}}).is(http.StatusForbidden)
	// Ben writes his change himself, as himself; everybody in the room hears what the log kept,
	// he too (his other tabs would else miss it), and by his name (#87).
	ben.post("/api/workspaces/"+shared+"/log", obj{"after": 0, "entries": []obj{{"id": "b1", "type": "change"}, {"id": "b2", "type": "change"}}}).is(http.StatusOK)
	for _, socket := range sockets {
		hears(t, socket, `{"type":"kept","head":2,"entries":[{"seq":1,"by":"`+benID+`","name":"ben","entry":{"id":"b1","type":"change"}},{"seq":2,"by":"`+benID+`","name":"ben","entry":{"id":"b2","type":"change"}}]}`)
	}
	// Sent again, nothing new is kept: nothing to hear. Then a clear, which everybody hears.
	ben.post("/api/workspaces/"+shared+"/log", obj{"after": 0, "entries": []obj{{"id": "b1", "type": "change"}, {"id": "b2", "type": "change"}}}).is(http.StatusOK)
	ada.delete("/api/workspaces/" + shared + "/log").is(http.StatusOK)
	for _, socket := range sockets {
		hears(t, socket, `{"type":"kept","head":3,"entries":[{"seq":3,"entry":{"type":"cleared"}}]}`)
	}
}

func TestARoleChangedIsSaidInTheRoomAndAMemberRemovedLeavesIt(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada, cleo := s.user("ada@example.org"), s.user("cleo@example.org")
	cleoID := idOf(t, cleo)
	shared := workspaces(ada)[0].ID
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "cleo@example.org", "role": "viewer"}).is(http.StatusCreated)
	adaSocket := ada.enter(t, address, shared)
	hears(t, adaSocket, `{"type":"welcome"}`)
	cleoSocket := cleo.enter(t, address, shared)
	cleoSeat := hears(t, cleoSocket, `{"type":"welcome"}`)["you"].(string)
	hears(t, adaSocket, `{"type":"joined"}`)

	ada.put("/api/workspaces/"+shared+"/members/"+cleoID, obj{"role": "editor"}).is(http.StatusOK)
	for _, socket := range []*websocket.Conn{adaSocket, cleoSocket} {
		hears(t, socket, `{"type":"role","seat":"`+cleoSeat+`","role":"editor"}`)
	}

	// Taken out of the workspace, Cleo is out of its room at once.
	ada.delete("/api/workspaces/" + shared + "/members/" + cleoID).is(http.StatusNoContent)
	closedWith(t, cleoSocket, 4404, "You are no member of this workspace any more.")
	hears(t, adaSocket, `{"type":"left","seat":"`+cleoSeat+`"}`)
}

// "Share" with a server is the members of a workspace (J134): its owner finds a user by a part
// of their name or address. Somebody signed in learns no more of a user than an e-mail would
// tell, and nothing of a disabled one.
func TestASignedInUserFindsPeopleByNameOrAddress(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")
	s.user("benjamin@example.org")
	s.user("ben.lee@example.org")
	var gone userView
	s.user("bengt@example.org").get("/api/me").into(&gone)
	s.admin().patch("/api/users/"+gone.ID, obj{"disabled": true}).is(http.StatusOK)

	var found []map[string]any
	ada.get("/api/people?q=BEN").is(http.StatusOK).into(&found)
	emails := []any{}
	for _, one := range found {
		emails = append(emails, one["email"])
	}
	if len(found) != 2 || !slices.Contains(emails, "ben.lee@example.org") || !slices.Contains(emails, "benjamin@example.org") {
		t.Fatalf("found %+v", found)
	}
	for _, one := range found {
		if len(one) != 3 || one["id"] == nil || one["name"] == nil {
			t.Fatalf("a user found says %+v", one)
		}
	}
	// A wildcard is a letter like any other; one letter finds nobody yet.
	ada.get("/api/people?q=%25").is(http.StatusOK).into(&found)
	if len(found) != 0 {
		t.Fatalf("found %+v", found)
	}
	ada.get("/api/people?q=b").is(http.StatusOK).into(&found)
	if len(found) != 0 {
		t.Fatalf("found %+v", found)
	}
	s.client().get("/api/people?q=ben").is(http.StatusUnauthorized)
}
