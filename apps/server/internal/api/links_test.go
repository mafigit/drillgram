package api_test

import (
	"net/http"
	"testing"
)

// J137: a workspace shared by a link, to look at it or to join it, instead of by a name.

type linkView struct {
	Kind  string `json:"kind"`
	Token string `json:"token"`
	Role  string `json:"role"`
}

func links(c *client, workspace string) map[string]linkView {
	var all []linkView
	c.get("/api/workspaces/" + workspace + "/links").is(http.StatusOK).into(&all)
	byKind := map[string]linkView{}
	for _, link := range all {
		byKind[link.Kind] = link
	}
	return byKind
}

func TestAViewLinkLetsWhoeverOpensItLookUntilItIsOff(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	shared := workspaces(ada)[0].ID

	if got := links(ada, shared); len(got) != 0 {
		t.Fatalf("a new workspace has the links %+v", got)
	}
	var view linkView
	ada.post("/api/workspaces/"+shared+"/links", obj{"kind": "view"}).is(http.StatusCreated).into(&view)
	if view.Kind != "view" || view.Role != "viewer" || len(view.Token) < 40 {
		t.Fatalf("the view link is %+v", view)
	}
	if got := links(ada, shared)["view"]; got != view {
		t.Fatalf("the owner sees the view link as %+v, made as %+v", got, view)
	}

	// Ben opens it: he may look, not change, and is no member.
	var joined struct {
		Workspace workspaceView `json:"workspace"`
	}
	ben.post("/api/links/"+view.Token, nil).is(http.StatusOK).into(&joined)
	if joined.Workspace.ID != shared || joined.Workspace.Role != "viewer" {
		t.Fatalf("the link led Ben to %+v", joined.Workspace)
	}
	ben.get("/api/workspaces/" + shared).is(http.StatusOK)
	ben.get("/api/workspaces/" + shared + "/log").is(http.StatusOK)
	ben.post("/api/workspaces/"+shared+"/log", obj{"after": 0, "entries": []obj{{"type": "change"}}}).is(http.StatusForbidden)
	if len(workspaces(ben)) != 2 {
		t.Fatalf("Ben's workspaces are %+v", workspaces(ben))
	}
	var members []memberView
	ada.get("/api/workspaces/" + shared + "/members").into(&members)
	if len(members) != 1 {
		t.Fatalf("the members are %+v", members)
	}
	// Twice is once.
	ben.post("/api/links/"+view.Token, nil).is(http.StatusOK)

	// Off: Ben may no longer look, and the link leads nowhere.
	ada.delete("/api/workspaces/" + shared + "/links/view").is(http.StatusNoContent)
	ben.get("/api/workspaces/" + shared).is(http.StatusNotFound)
	ben.post("/api/links/"+view.Token, nil).is(http.StatusNotFound)
	ada.delete("/api/workspaces/" + shared + "/links/view").is(http.StatusNotFound)
	if got := links(ada, shared); len(got) != 0 {
		t.Fatalf("after turning it off the links are %+v", got)
	}
}

func TestANewViewLinkShutsOutWhoOpenedTheOldOne(t *testing.T) {
	s := start(t)
	ada, ben, cleo := s.user("ada@example.org"), s.user("ben@example.org"), s.user("cleo@example.org")
	shared := workspaces(ada)[0].ID

	var old, made linkView
	ada.post("/api/workspaces/"+shared+"/links", obj{"kind": "view"}).is(http.StatusCreated).into(&old)
	ben.post("/api/links/"+old.Token, nil).is(http.StatusOK)
	ada.post("/api/workspaces/"+shared+"/links", obj{"kind": "view"}).is(http.StatusCreated).into(&made)
	if made.Token == old.Token {
		t.Fatal("a new link has the old token")
	}
	ben.get("/api/workspaces/" + shared).is(http.StatusNotFound)
	cleo.post("/api/links/"+old.Token, nil).is(http.StatusNotFound)
	cleo.post("/api/links/"+made.Token, nil).is(http.StatusOK)
	cleo.get("/api/workspaces/" + shared).is(http.StatusOK)
}

func TestAnInviteLinkMakesWhoeverOpensItAMember(t *testing.T) {
	s := start(t)
	ada, ben, cleo, dan := s.user("ada@example.org"), s.user("ben@example.org"), s.user("cleo@example.org"), s.user("dan@example.org")
	shared := workspaces(ada)[0].ID

	ada.post("/api/workspaces/"+shared+"/links", obj{"kind": "invite", "role": "owner"}).is(http.StatusBadRequest)
	ada.post("/api/workspaces/"+shared+"/links", obj{"kind": "invite"}).is(http.StatusBadRequest)
	ada.post("/api/workspaces/"+shared+"/links", obj{"kind": "door", "role": "viewer"}).is(http.StatusBadRequest)
	var invite linkView
	ada.post("/api/workspaces/"+shared+"/links", obj{"kind": "invite", "role": "editor"}).is(http.StatusCreated).into(&invite)
	if invite.Kind != "invite" || invite.Role != "editor" {
		t.Fatalf("the invite link is %+v", invite)
	}

	// Ben opens it: a member, an editor.
	ben.post("/api/links/"+invite.Token, nil).is(http.StatusOK)
	ben.post("/api/workspaces/"+shared+"/log", obj{"after": 0, "entries": []obj{{"type": "change"}}}).is(http.StatusOK)

	// The role is for who opens it from now on; who joined keeps theirs.
	ada.patch("/api/workspaces/"+shared+"/links/invite", obj{"role": "viewer"}).is(http.StatusOK)
	ada.patch("/api/workspaces/"+shared+"/links/invite", obj{"role": "owner"}).is(http.StatusBadRequest)
	ada.patch("/api/workspaces/"+shared+"/links/view", obj{"role": "editor"}).is(http.StatusBadRequest)
	cleo.post("/api/links/"+invite.Token, nil).is(http.StatusOK)
	var members []memberView
	ada.get("/api/workspaces/" + shared + "/members").into(&members)
	if len(members) != 3 || members[1].Email != "ben@example.org" || members[1].Role != "editor" || members[2].Role != "viewer" {
		t.Fatalf("the members are %+v", members)
	}

	// The owner opening their own link stays an owner; a viewer is never lowered by a link
	// either, and one with less is raised to the link's role.
	ada.post("/api/links/"+invite.Token, nil).is(http.StatusOK)
	ada.patch("/api/workspaces/"+shared+"/links/invite", obj{"role": "editor"}).is(http.StatusOK)
	cleo.post("/api/links/"+invite.Token, nil).is(http.StatusOK)
	ada.get("/api/workspaces/" + shared + "/members").into(&members)
	if members[0].Role != "owner" || members[2].Role != "editor" {
		t.Fatalf("the members are %+v", members)
	}

	// Off: members stay members, the link leads nowhere.
	ada.delete("/api/workspaces/" + shared + "/links/invite").is(http.StatusNoContent)
	ben.get("/api/workspaces/" + shared).is(http.StatusOK)
	dan.post("/api/links/"+invite.Token, nil).is(http.StatusNotFound)
	ada.patch("/api/workspaces/"+shared+"/links/invite", obj{"role": "viewer"}).is(http.StatusNotFound)
}

func TestOnlyTheOwnerGivesOutLinks(t *testing.T) {
	s := start(t)
	ada, ben, cleo := s.user("ada@example.org"), s.user("ben@example.org"), s.user("cleo@example.org")
	shared := workspaces(ada)[0].ID
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)

	ben.get("/api/workspaces/" + shared + "/links").is(http.StatusForbidden)
	ben.post("/api/workspaces/"+shared+"/links", obj{"kind": "view"}).is(http.StatusForbidden)
	ben.delete("/api/workspaces/" + shared + "/links/view").is(http.StatusForbidden)
	cleo.get("/api/workspaces/" + shared + "/links").is(http.StatusNotFound)
	cleo.post("/api/workspaces/"+shared+"/links", obj{"kind": "view"}).is(http.StatusNotFound)

	// A link is followed by somebody signed in; a token nobody gave out leads nowhere.
	var view linkView
	ada.post("/api/workspaces/"+shared+"/links", obj{"kind": "view"}).is(http.StatusCreated).into(&view)
	s.client().post("/api/links/"+view.Token, nil).is(http.StatusUnauthorized)
	cleo.post("/api/links/not-a-token", nil).is(http.StatusNotFound)

	// A deleted workspace takes its links along.
	ada.delete("/api/workspaces/" + shared).is(http.StatusNoContent)
	cleo.post("/api/links/"+view.Token, nil).is(http.StatusNotFound)
}
