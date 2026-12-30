package api_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/mafigit/drillgram/apps/server/internal/config"
)

// J201, J99: an agent without a tab gathers a landscape. It reads what its person may open at that moment, each
// workspace by itself, and names no other.

// newest is the workspace of that name that was made last.
func newest(c *client, name string) string {
	c.s.t.Helper()
	var listed []struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	c.get("/api/workspaces").is(http.StatusOK).into(&listed)
	for _, one := range slices.Backward(listed) {
		if one.Name == name {
			return one.ID
		}
	}
	c.s.t.Fatalf("no workspace %s", name)
	return ""
}

type gathered struct {
	Changed *bool `json:"changed"`
	Sources []struct {
		Workspace string `json:"workspace"`
		Name      string `json:"name"`
	} `json:"sources"`
	Boxes []struct {
		Name string `json:"name"`
	} `json:"boxes"`
}

func (g gathered) names() string {
	names := []string{}
	for _, one := range g.Boxes {
		names = append(names, one.Name)
	}
	slices.Sort(names)
	return strings.Join(names, ", ")
}

// sourceNamed is a workspace with one software system.
func sourceNamed(c *client, name, box string) string {
	id := newWorkspace(c, name, "")
	writes(c, id, drawnBox(box, 0))
	return id
}

func TestAnAgentGathersALandscapeAndBringsItUpToDate(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	pay, ship := shop(ada), sourceNamed(ada, "Shipping", "Parcels")
	ada.patch("/api/workspaces/"+pay, obj{"name": "Payments"}).is(http.StatusOK)
	id := newWorkspace(ada, "Landscape", "")
	at := "/w/" + id
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}

	if words := a.refused("update_from_sources", obj{"diagram": at}); !strings.Contains(words, "gather_workspaces") {
		t.Errorf("before anything was gathered: %q", words)
	}
	// By the name of one and the id of the other; one named twice is one.
	var got gathered
	a.does("gather_workspaces", obj{"diagram": at, "workspaces": []string{"Payments", ship, "Payments"}}, &got)
	if got.names() != "Billing, Parcels, Shop" || len(got.Sources) != 2 || got.Sources[0].Name != "Payments" || got.Sources[1].Workspace != ship {
		t.Fatalf("%+v", got)
	}
	if log := logOf(ada, id); len(log) != 1 || log[0].Entry.By != "agent" || log[0].By != idOf(t, ada) {
		t.Fatalf("%+v", log)
	}

	writes(ada, ship, drawnBox("Labels", 400))
	got = gathered{}
	a.does("update_from_sources", obj{"diagram": at}, &got)
	if got.names() != "Billing, Labels, Parcels, Shop" {
		t.Fatalf("%+v", got)
	}
	a.does("move_history", obj{"diagram": at, "action": "undo"}, &struct{}{})
	a.shows(at, "Shop", "Billing", "Parcels")
	a.does("move_history", obj{"diagram": at, "action": "undo"}, &struct{}{})
	a.shows(at)
	// The sources were only read.
	if headOf(ada, pay) != 3 || headOf(ada, ship) != 2 {
		t.Error("a source was written to")
	}
}

func TestAnAgentGathersOnlyWhatItsPersonMayOpenNow(t *testing.T) {
	s := startWithCore(t)
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	secret, shared := sourceNamed(ada, "Acquisition", "Target"), sourceNamed(ada, "Shipping", "Parcels")
	bensID := idOf(t, ben)
	share := func() {
		ada.post("/api/workspaces/"+shared+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	}
	unshare := func() {
		ada.delete("/api/workspaces/" + shared + "/members/" + bensID).is(http.StatusNoContent)
	}
	share()
	id := newWorkspace(ben, "Landscape", "")
	at := "/w/" + id
	a := agentOf{t, address, makeChangingToken(ben, "Laptop").Token}

	// Ada's own is answered as one that is not there, by its name and by its id, and no answer names it.
	for asked, none := range map[string]string{"Acquisition": "Nonsense", secret: "00000000-0000-4000-8000-000000000000"} {
		words := a.refused("gather_workspaces", obj{"diagram": at, "workspaces": []string{asked}})
		ofNone := a.refused("gather_workspaces", obj{"diagram": at, "workspaces": []string{none}})
		if strings.Replace(words, asked, "", 1) != strings.Replace(ofNone, none, "", 1) || !strings.Contains(words, "The others are: My workspace, Shipping.") {
			t.Errorf("%q, and for one that is not there %q", words, ofNone)
		}
		if asked == secret && strings.Contains(words, "Acquisition") {
			t.Errorf("it is named: %q", words)
		}
	}
	// Nor through what a diagram says it was gathered from, which anybody who edits it can write.
	forged := newWorkspace(ben, "Forged", "")
	box := obj{"kind": "softwareSystem", "name": "Target", "id": "Target"}
	writes(ben, forged, obj{"type": "workspacesGathered", "view": "landscape", "sources": []obj{{"workspace": secret, "name": "Guess", "boxes": []obj{box}, "relationships": []obj{}}}})
	if words := a.refused("update_from_sources", obj{"diagram": "/w/" + forged}); !strings.Contains(words, "Guess: it is gone, or no longer shared") || strings.Contains(words, "Acquisition") {
		t.Errorf("%q", words)
	}

	// He views it: that is enough to gather from it, until it is taken from him.
	a.does("gather_workspaces", obj{"diagram": at, "workspaces": []string{"Shipping"}}, &struct{}{})
	unshare()
	words := a.refused("update_from_sources", obj{"diagram": at})
	if !strings.Contains(words, "Could not read Shipping") {
		t.Errorf("%q", words)
	}
	a.shows(at, "Parcels")

	// Taken from him between two runs of one call: somebody else wrote to the landscape, so it runs again,
	// and reads neither with the right it had nor what it read before.
	share()
	writes(ada, shared, drawnBox("Labels", 400))
	head := headOf(ben, id)
	entry := encode(t, obj{"id": "meanwhile", "type": "change", "at": "2026-12-29T10:00:00.000Z", "event": drawnBox("Meanwhile", 3000)})
	s.held(id, func() {
		if words := a.refused("update_from_sources", obj{"diagram": at}); !strings.Contains(words, "Could not read Shipping") {
			t.Errorf("%q", words)
		}
	}, func(tx pgx.Tx) {
		for _, sql := range []string{
			"UPDATE workspaces SET head = head + 1 WHERE id = $1",
			"INSERT INTO workspace_log (workspace_id, seq, user_id, entry) SELECT id, head, NULL, '" + entry + "' FROM workspaces WHERE id = $1",
		} {
			if _, err := tx.Exec(context.Background(), sql, id); err != nil {
				t.Error(err)
			}
		}
		unshare()
	})
	if now := headOf(ben, id); now != head+1 {
		t.Errorf("the log went from %v to %v", head, now)
	}
	a.shows(at, "Parcels", "Meanwhile")
}

func TestWhoOnlyReadsGathersNothing(t *testing.T) {
	s := startWithCore(t)
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	sourceNamed(ben, "Shipping", "Parcels")
	id := newWorkspace(ada, "Landscape", "")
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	args := obj{"diagram": "/w/" + id, "workspaces": []string{"Shipping"}}
	if words := (agentOf{t, address, makeChangingToken(ben, "Laptop").Token}).refused("gather_workspaces", args); !strings.Contains(words, "may only view") {
		t.Errorf("%q", words)
	}
	ada.put("/api/workspaces/"+id+"/members/"+idOf(t, ben), obj{"role": "editor"}).is(http.StatusOK)
	if words := (agentOf{t, address, makeToken(ben, "Laptop").Token}).refused("gather_workspaces", args); !strings.Contains(words, "only reads") {
		t.Errorf("%q", words)
	}
	if headOf(ada, id) != 0 {
		t.Error("the log has something")
	}
}

// A source that cannot be read is named, and nothing is gathered from the others either.
func TestASourceThatCannotBeReadStopsTheWholeOfIt(t *testing.T) {
	s := startWithCore(t, func(cfg *config.Config) { cfg.AgentWork.SourceBytes = 6000 })
	ada := s.user("ada@example.org")
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	sourceNamed(ada, "Shipping", "Parcels")
	later := sourceNamed(ada, "Later", "Robots")
	writes(ada, later, obj{"type": "diagramImported", "view": "landscape", "diagram": obj{"title": 7}})
	for _, name := range []string{"Large", "Larger"} {
		id := sourceNamed(ada, name, name)
		box := drawnBox("Much", 400)
		box["details"] = obj{"description": strings.Repeat("words ", 600)}
		writes(ada, id, box)
	}
	newWorkspace(ada, "Empty", "")
	id := newWorkspace(ada, "Landscape", "")
	at := "/w/" + id
	for said, workspaces := range map[string][]string{
		"Could not read Later: it holds a change that this version": {"Shipping", "Later"},
		"too large together": {"Large", "Larger"},
	} {
		if words := a.refused("gather_workspaces", obj{"diagram": at, "workspaces": workspaces}); !strings.Contains(words, said) {
			t.Errorf("%v: %q", workspaces, words)
		}
		if headOf(ada, id) != 0 {
			t.Fatalf("%v: the log has something", workspaces)
		}
	}
	// One of the two is within what they may be together, and one with nothing in it is no fault.
	var got gathered
	a.does("gather_workspaces", obj{"diagram": at, "workspaces": []string{"Large", "Shipping", "Empty"}}, &got)
	if got.names() != "Large, Much, Parcels" {
		t.Fatalf("%+v", got)
	}
}

// Each source is within the size, and the core has no room for one: said of the sources, not of the landscape.
func TestASourceTheServerHasNoRoomForIsRefusedInWords(t *testing.T) {
	s := startWithCore(t, func(cfg *config.Config) { cfg.AgentWork.SourceBytes = 64 << 20 })
	ada := s.user("ada@example.org")
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	s.longHistory(sourceNamed(ada, "Long", "Archive"))
	sourceNamed(ada, "Shipping", "Parcels")
	id := newWorkspace(ada, "Landscape", "")
	at := "/w/" + id
	words := a.refused("gather_workspaces", obj{"diagram": at, "workspaces": []string{"Shipping", "Long"}})
	for _, said := range []string{"The workspaces to gather from are too large together", "Nothing was changed.", "Gather fewer of them at once.", "Connect agent"} {
		if !strings.Contains(words, said) {
			t.Errorf("it does not say %q: %q", said, words)
		}
	}
	if headOf(ada, id) != 0 {
		t.Error("the log has something")
	}
	a.does("gather_workspaces", obj{"diagram": at, "workspaces": []string{"Shipping"}}, &struct{}{})
	a.shows(at, "Parcels")
}
