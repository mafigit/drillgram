package api_test

import (
	"net/http"
	"testing"

	"github.com/fasthttp/websocket"
)

// J133 (#85): spaces. A space has a name and members of its own, each owner, editor or viewer;
// who makes it is its owner. A workspace is in one space or in none. A member of a space may
// open each workspace in it with their role in the space, unless the workspace gives them more
// as a member of its own: the space never lowers a role. For somebody who is neither, a
// workspace and a space are not there (404).

type spaceView struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Role string `json:"role"`
}

// A workspace as the list says it, with its space.
type inSpaceView struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Role  string `json:"role"`
	Space *struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	} `json:"space"`
}

func newSpace(t *testing.T, c *client, name string) spaceView {
	t.Helper()
	var made spaceView
	c.post("/api/spaces", obj{"name": name}).is(http.StatusCreated).into(&made)
	return made
}

func spaces(c *client) []spaceView {
	var all []spaceView
	c.get("/api/spaces").is(http.StatusOK).into(&all)
	return all
}

// newIn makes a workspace in a space.
func newIn(t *testing.T, c *client, space, name string) inSpaceView {
	t.Helper()
	var made inSpaceView
	c.post("/api/workspaces", obj{"name": name, "space": space}).is(http.StatusCreated).into(&made)
	return made
}

// seen gives the workspace of that id as the user's list says it; nil when it is not there.
func seen(c *client, id string) *inSpaceView {
	var all []inSpaceView
	c.get("/api/workspaces").is(http.StatusOK).into(&all)
	for _, one := range all {
		if one.ID == id {
			return &one
		}
	}
	return nil
}

// roleOf is the role the user has in a workspace on its own address; "" when it is not there for them.
func roleOf(t *testing.T, c *client, id string) string {
	t.Helper()
	got := c.get("/api/workspaces/" + id)
	if got.status == http.StatusNotFound {
		return ""
	}
	var one inSpaceView
	got.is(http.StatusOK).into(&one)
	if listed := seen(c, id); listed == nil || listed.Role != one.Role {
		t.Fatalf("the list says %+v, the workspace's address %s", listed, one.Role)
	}
	return one.Role
}

func spaceMembers(c *client, space string) []memberView {
	var all []memberView
	c.get("/api/spaces/" + space + "/members").is(http.StatusOK).into(&all)
	return all
}

func TestASpaceIsItsMakersAndNotThereForAnybodyElse(t *testing.T) {
	s := start(t)
	ada, eve := s.user("ada@example.org"), s.user("eve@example.org")
	platform := newSpace(t, ada, "  Platform ")
	if platform.Name != "Platform" || platform.Role != "owner" || platform.ID == "" {
		t.Fatalf("the space made is %+v", platform)
	}
	newSpace(t, ada, "Apps")
	if all := spaces(ada); len(all) != 2 || all[0].Name != "Apps" || all[1].Name != "Platform" {
		t.Fatalf("Ada's spaces are %+v", all)
	}
	var one spaceView
	ada.get("/api/spaces/" + platform.ID).is(http.StatusOK).into(&one)
	if one != platform {
		t.Fatalf("on its address the space is %+v", one)
	}
	if members := spaceMembers(ada, platform.ID); len(members) != 1 || members[0].Email != "ada@example.org" || members[0].Role != "owner" {
		t.Fatalf("its members are %+v", members)
	}

	// For anybody else it is not there, whatever they ask of it.
	if all := spaces(eve); len(all) != 0 {
		t.Fatalf("Eve sees %+v", all)
	}
	eve.get("/api/spaces/" + platform.ID).is(http.StatusNotFound)
	eve.get("/api/spaces/" + platform.ID + "/members").is(http.StatusNotFound)
	eve.patch("/api/spaces/"+platform.ID, obj{"name": "Mine"}).is(http.StatusNotFound)
	eve.delete("/api/spaces/" + platform.ID).is(http.StatusNotFound)
	eve.post("/api/spaces/"+platform.ID+"/members", obj{"email": "eve@example.org", "role": "owner"}).is(http.StatusNotFound)
	eve.post("/api/workspaces", obj{"name": "Sneaky", "space": platform.ID}).is(http.StatusNotFound)
	ada.get("/api/spaces/not-an-id").is(http.StatusNotFound)
	s.client().get("/api/spaces").is(http.StatusUnauthorized)

	// A name of 1 to 200 characters.
	ada.post("/api/spaces", obj{"name": "  "}).is(http.StatusBadRequest)
	ada.patch("/api/spaces/"+platform.ID, obj{"name": ""}).is(http.StatusBadRequest)
}

func TestAMemberOfASpaceOpensItsWorkspacesWithTheirRoleInIt(t *testing.T) {
	s := start(t)
	ada, ben, eve := s.user("ada@example.org"), s.user("ben@example.org"), s.user("eve@example.org")
	platform := newSpace(t, ada, "Platform")
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	checkout := newIn(t, ada, platform.ID, "Checkout")
	if checkout.Role != "owner" || checkout.Space == nil || checkout.Space.ID != platform.ID || checkout.Space.Name != "Platform" {
		t.Fatalf("the workspace made in the space is %+v", checkout)
	}

	// Ben is no member of the workspace, but of its space: a viewer there, a viewer here.
	if got := seen(ben, checkout.ID); got == nil || got.Role != "viewer" || got.Space == nil || got.Space.Name != "Platform" {
		t.Fatalf("Ben's list has %+v", got)
	}
	if role := roleOf(t, ben, checkout.ID); role != "viewer" {
		t.Fatalf("Ben is %q", role)
	}
	ben.get("/api/workspaces/" + checkout.ID + "/log").is(http.StatusOK)
	ben.post("/api/workspaces/"+checkout.ID+"/log", obj{"after": 0, "entries": []obj{{"id": "b1"}}}).is(http.StatusForbidden)
	// He marks it for himself as any member does (Home, J132).
	ben.post("/api/workspaces/"+checkout.ID+"/opened", obj{}).is(http.StatusOK)
	ben.put("/api/workspaces/"+checkout.ID+"/starred", obj{"starred": true}).is(http.StatusOK)

	// Made an editor of the space, he changes it.
	benID := idOf(t, ben)
	ada.put("/api/spaces/"+platform.ID+"/members/"+benID, obj{"role": "editor"}).is(http.StatusOK)
	if role := roleOf(t, ben, checkout.ID); role != "editor" {
		t.Fatalf("Ben is %q", role)
	}
	ben.post("/api/workspaces/"+checkout.ID+"/log", obj{"after": 0, "entries": []obj{{"id": "b1"}}}).is(http.StatusOK)
	// An editor of the space makes workspaces in it; a viewer does not.
	newIn(t, ben, platform.ID, "Payments")

	// Eve is neither: the workspace is not there for her.
	if role := roleOf(t, eve, checkout.ID); role != "" {
		t.Fatalf("Eve is %q", role)
	}
	eve.get("/api/workspaces/" + checkout.ID + "/log").is(http.StatusNotFound)
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "eve@example.org", "role": "viewer"}).is(http.StatusCreated)
	eve.post("/api/workspaces", obj{"name": "Mine", "space": platform.ID}).is(http.StatusForbidden)
}

func TestASpaceNeverLowersARoleTheWorkspaceGives(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	benID := idOf(t, ben)
	platform := newSpace(t, ada, "Platform")
	checkout := newIn(t, ada, platform.ID, "Checkout")
	ada.post("/api/workspaces/"+checkout.ID+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)

	// An editor of the workspace who is a viewer of its space stays an editor.
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	if role := roleOf(t, ben, checkout.ID); role != "editor" {
		t.Fatalf("Ben is %q", role)
	}
	// The higher of the two counts, whichever gives it.
	ada.put("/api/spaces/"+platform.ID+"/members/"+benID, obj{"role": "owner"}).is(http.StatusOK)
	if role := roleOf(t, ben, checkout.ID); role != "owner" {
		t.Fatalf("Ben is %q", role)
	}
	ada.put("/api/spaces/"+platform.ID+"/members/"+benID, obj{"role": "viewer"}).is(http.StatusOK)
	ada.put("/api/workspaces/"+checkout.ID+"/members/"+benID, obj{"role": "viewer"}).is(http.StatusOK)
	if role := roleOf(t, ben, checkout.ID); role != "viewer" {
		t.Fatalf("Ben is %q", role)
	}
	// Out of the workspace's own members, the space still lets him in; the workspace's list of
	// members is its own.
	ada.delete("/api/workspaces/" + checkout.ID + "/members/" + benID).is(http.StatusNoContent)
	if role := roleOf(t, ben, checkout.ID); role != "viewer" {
		t.Fatalf("Ben is %q", role)
	}
	var members []memberView
	ada.get("/api/workspaces/" + checkout.ID + "/members").is(http.StatusOK).into(&members)
	if len(members) != 1 {
		t.Fatalf("the workspace's members are %+v", members)
	}
	// Out of the space, his own membership is what is left.
	ada.post("/api/workspaces/"+checkout.ID+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	ada.delete("/api/spaces/" + platform.ID + "/members/" + benID).is(http.StatusNoContent)
	if role := roleOf(t, ben, checkout.ID); role != "editor" {
		t.Fatalf("Ben is %q", role)
	}
}

func TestLeavingASpaceTakesItsWorkspacesAwayAtOnce(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	benID := idOf(t, ben)
	platform := newSpace(t, ada, "Platform")
	checkout := newIn(t, ada, platform.ID, "Checkout")
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	ben.post("/api/workspaces/"+checkout.ID+"/opened", obj{}).is(http.StatusOK)
	ben.put("/api/workspaces/"+checkout.ID+"/starred", obj{"starred": true}).is(http.StatusOK)
	if len(spaces(ben)) != 1 {
		t.Fatalf("Ben's spaces are %+v", spaces(ben))
	}

	ada.delete("/api/spaces/" + platform.ID + "/members/" + benID).is(http.StatusNoContent)
	if role := roleOf(t, ben, checkout.ID); role != "" {
		t.Fatalf("Ben is %q", role)
	}
	ben.get("/api/spaces/" + platform.ID).is(http.StatusNotFound)
	if len(spaces(ben)) != 0 {
		t.Fatalf("Ben's spaces are %+v", spaces(ben))
	}
	// His marks went with his access, as they go with a membership of the workspace (J132).
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	var back []homeView
	ben.get("/api/workspaces").is(http.StatusOK).into(&back)
	for _, view := range back {
		if view.ID == checkout.ID && (view.OpenedAt != nil || view.Starred) {
			t.Fatalf("Ben's marks outlived his leaving: %+v", view)
		}
	}
}

func TestOnlyTheOwnerOfASpaceChangesIt(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	adaID, benID := idOf(t, ada), idOf(t, ben)
	platform := newSpace(t, ada, "Platform")
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusConflict)
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "nobody@example.org", "role": "viewer"}).is(http.StatusNotFound)
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "king"}).is(http.StatusBadRequest)

	// An editor of the space sees it and its members, and changes none of it.
	if members := spaceMembers(ben, platform.ID); len(members) != 2 || members[1].Role != "editor" {
		t.Fatalf("Ben sees the members %+v", members)
	}
	ben.patch("/api/spaces/"+platform.ID, obj{"name": "Bens"}).is(http.StatusForbidden)
	ben.delete("/api/spaces/" + platform.ID).is(http.StatusForbidden)
	ben.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ada@example.org", "role": "viewer"}).is(http.StatusForbidden)
	ben.put("/api/spaces/"+platform.ID+"/members/"+benID, obj{"role": "owner"}).is(http.StatusForbidden)
	ben.delete("/api/spaces/" + platform.ID + "/members/" + adaID).is(http.StatusForbidden)

	// Its owner renames it; a space keeps an owner.
	var renamed spaceView
	ada.patch("/api/spaces/"+platform.ID, obj{"name": "Platform team"}).is(http.StatusOK).into(&renamed)
	if renamed.Name != "Platform team" || spaces(ben)[0].Name != "Platform team" {
		t.Fatalf("renamed: %+v", renamed)
	}
	ada.put("/api/spaces/"+platform.ID+"/members/"+adaID, obj{"role": "editor"}).is(http.StatusConflict)
	ada.delete("/api/spaces/" + platform.ID + "/members/" + adaID).is(http.StatusConflict)
	ada.put("/api/spaces/"+platform.ID+"/members/not-a-user", obj{"role": "editor"}).is(http.StatusNotFound)
	// Another owner, and the first may go.
	ada.put("/api/spaces/"+platform.ID+"/members/"+benID, obj{"role": "owner"}).is(http.StatusOK)
	ada.delete("/api/spaces/" + platform.ID + "/members/" + adaID).is(http.StatusNoContent)
	ada.get("/api/spaces/" + platform.ID).is(http.StatusNotFound)
}

func TestDeletingASpaceKeepsItsWorkspacesInNoSpace(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	platform := newSpace(t, ada, "Platform")
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	checkout := newIn(t, ada, platform.ID, "Checkout")
	payments := newIn(t, ben, platform.ID, "Payments")
	ada.post("/api/workspaces/"+checkout.ID+"/log", obj{"after": 0, "entries": []obj{{"id": "a1"}}}).is(http.StatusOK)

	ada.delete("/api/spaces/" + platform.ID).is(http.StatusNoContent)
	ada.get("/api/spaces/" + platform.ID).is(http.StatusNotFound)
	if len(spaces(ada)) != 0 || len(spaces(ben)) != 0 {
		t.Fatalf("the space is still there: %+v %+v", spaces(ada), spaces(ben))
	}
	// Each workspace stays with its own members and its log, in no space.
	if got := seen(ada, checkout.ID); got == nil || got.Space != nil || got.Role != "owner" {
		t.Fatalf("Ada's Checkout is %+v", got)
	}
	if got := seen(ben, payments.ID); got == nil || got.Space != nil || got.Role != "owner" {
		t.Fatalf("Ben's Payments is %+v", got)
	}
	if head := ada.get("/api/workspaces/" + checkout.ID + "/log").field("head"); head != float64(1) {
		t.Fatalf("the log's head is %v", head)
	}
	// What the space gave is gone with it.
	if role := roleOf(t, ben, checkout.ID); role != "" {
		t.Fatalf("Ben is %q in Ada's workspace", role)
	}
	if role := roleOf(t, ada, payments.ID); role != "" {
		t.Fatalf("Ada is %q in Ben's workspace", role)
	}
}

func TestTheOwnerOfAWorkspaceMovesItIntoASpaceAndOut(t *testing.T) {
	s := start(t)
	ada, ben, cleo := s.user("ada@example.org"), s.user("ben@example.org"), s.user("cleo@example.org")
	mine := workspaces(ada)[0]
	platform := newSpace(t, ada, "Platform")
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	bens := newSpace(t, ben, "Ben's")
	if role := roleOf(t, ben, mine.ID); role != "" {
		t.Fatalf("Ben is %q", role)
	}

	var moved inSpaceView
	ada.put("/api/workspaces/"+mine.ID+"/space", obj{"space": platform.ID}).is(http.StatusOK).into(&moved)
	if moved.Space == nil || moved.Space.ID != platform.ID || moved.Space.Name != "Platform" {
		t.Fatalf("moved: %+v", moved)
	}
	if role := roleOf(t, ben, mine.ID); role != "viewer" {
		t.Fatalf("Ben is %q", role)
	}

	// Only the workspace's owner moves it, and only into a space they may add to.
	ada.post("/api/workspaces/"+mine.ID+"/members", obj{"email": "cleo@example.org", "role": "editor"}).is(http.StatusCreated)
	cleo.put("/api/workspaces/"+mine.ID+"/space", obj{"space": nil}).is(http.StatusForbidden)
	ben.put("/api/workspaces/"+mine.ID+"/space", obj{"space": nil}).is(http.StatusForbidden)
	ada.put("/api/workspaces/"+mine.ID+"/space", obj{"space": bens.ID}).is(http.StatusNotFound)
	ben.post("/api/spaces/"+bens.ID+"/members", obj{"email": "ada@example.org", "role": "viewer"}).is(http.StatusCreated)
	ada.put("/api/workspaces/"+mine.ID+"/space", obj{"space": bens.ID}).is(http.StatusForbidden)
	ada.put("/api/workspaces/"+mine.ID+"/space", obj{"space": "not-an-id"}).is(http.StatusNotFound)
	ada.put("/api/workspaces/"+mine.ID+"/space", obj{}).is(http.StatusBadRequest)

	// Out of the space: no space, and Ben's access is gone with it.
	ada.put("/api/workspaces/"+mine.ID+"/space", obj{"space": nil}).is(http.StatusOK).into(&moved)
	if moved.Space != nil {
		t.Fatalf("moved: %+v", moved)
	}
	if role := roleOf(t, ben, mine.ID); role != "" {
		t.Fatalf("Ben is %q", role)
	}
	s.client().put("/api/workspaces/"+mine.ID+"/space", obj{"space": nil}).is(http.StatusUnauthorized)
}

func TestTheRoomLetsInAMemberOfTheSpaceWithItsRoleAndPutsThemOutWhenTheyLeave(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada, ben, eve := s.user("ada@example.org"), s.user("ben@example.org"), s.user("eve@example.org")
	benID := idOf(t, ben)
	platform := newSpace(t, ada, "Platform")
	checkout := newIn(t, ada, platform.ID, "Checkout")
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)

	adaSocket := ada.enter(t, address, checkout.ID)
	hears(t, adaSocket, `{"type":"welcome"}`)
	// Eve is in neither: told at the door, and the next Ada hears of is Ben.
	closedWith(t, eve.enter(t, address, checkout.ID), 4404, atTheDoor)
	benSocket := ben.enter(t, address, checkout.ID)
	benSeat := hears(t, benSocket, `{"type":"welcome","seats":[{"role":"owner"},{"user":"`+benID+`","role":"viewer"}]}`)["you"].(string)
	hears(t, adaSocket, `{"type":"joined","seat":{"user":"`+benID+`","role":"viewer"}}`)

	// His role in the space changes: the room says so.
	ada.put("/api/spaces/"+platform.ID+"/members/"+benID, obj{"role": "editor"}).is(http.StatusOK)
	for _, socket := range []*websocket.Conn{adaSocket, benSocket} {
		hears(t, socket, `{"type":"role","seat":"`+benSeat+`","role":"editor"}`)
	}
	// Out of the space, he is out of the room at once.
	ada.delete("/api/spaces/" + platform.ID + "/members/" + benID).is(http.StatusNoContent)
	closedWith(t, benSocket, 4404, "You are no member of this workspace any more.")
	hears(t, adaSocket, `{"type":"left","seat":"`+benSeat+`"}`)
}

func TestTheRoomPutsOutWhomAMoveOrADeletedSpaceTakesItFrom(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada, ben, cleo := s.user("ada@example.org"), s.user("ben@example.org"), s.user("cleo@example.org")
	cleoID := idOf(t, cleo)
	platform := newSpace(t, ada, "Platform")
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	ada.post("/api/spaces/"+platform.ID+"/members", obj{"email": "cleo@example.org", "role": "viewer"}).is(http.StatusCreated)
	checkout := newIn(t, ada, platform.ID, "Checkout")
	// Cleo is an editor of the workspace itself as well: she stays, as its editor.
	ada.post("/api/workspaces/"+checkout.ID+"/members", obj{"email": "cleo@example.org", "role": "editor"}).is(http.StatusCreated)

	adaSocket := ada.enter(t, address, checkout.ID)
	hears(t, adaSocket, `{"type":"welcome"}`)
	benSocket := ben.enter(t, address, checkout.ID)
	benSeat := hears(t, benSocket, `{"type":"welcome"}`)["you"].(string)
	hears(t, adaSocket, `{"type":"joined"}`)
	cleoSocket := cleo.enter(t, address, checkout.ID)
	hears(t, cleoSocket, `{"type":"welcome","seats":[{},{},{"user":"`+cleoID+`","role":"editor"}]}`)
	hears(t, adaSocket, `{"type":"joined"}`)
	hears(t, benSocket, `{"type":"joined"}`)

	ada.put("/api/workspaces/"+checkout.ID+"/space", obj{"space": nil}).is(http.StatusOK)
	closedWith(t, benSocket, 4404, "You are no member of this workspace any more.")
	for _, socket := range []*websocket.Conn{adaSocket, cleoSocket} {
		hears(t, socket, `{"type":"left","seat":"`+benSeat+`"}`)
	}

	// Back in the space, Ben comes in again; the space deleted, he is out again, Cleo stays.
	ada.put("/api/workspaces/"+checkout.ID+"/space", obj{"space": platform.ID}).is(http.StatusOK)
	benSocket = ben.enter(t, address, checkout.ID)
	benSeat = hears(t, benSocket, `{"type":"welcome"}`)["you"].(string)
	hears(t, adaSocket, `{"type":"joined"}`)
	hears(t, cleoSocket, `{"type":"joined"}`)
	ada.delete("/api/spaces/" + platform.ID).is(http.StatusNoContent)
	closedWith(t, benSocket, 4404, "You are no member of this workspace any more.")
	for _, socket := range []*websocket.Conn{adaSocket, cleoSocket} {
		hears(t, socket, `{"type":"left","seat":"`+benSeat+`"}`)
	}
}
