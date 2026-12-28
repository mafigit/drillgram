package api_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
)

type workspaceView struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Role string `json:"role"`
	Head int64  `json:"head"`
}

type memberView struct {
	UserID string `json:"userId"`
	Email  string `json:"email"`
	Name   string `json:"name"`
	Role   string `json:"role"`
}

func workspaces(c *client) []workspaceView {
	var all []workspaceView
	c.get("/api/workspaces").is(http.StatusOK).into(&all)
	return all
}

func TestANewUserStartsWithOneWorkspace(t *testing.T) {
	s := start(t)
	all := workspaces(s.user("ada@example.org"))
	if len(all) != 1 || all[0].Name != "My workspace" || all[0].Role != "owner" || all[0].Head != 0 {
		t.Fatalf("the workspaces are %+v", all)
	}
}

func TestAUserHasSeveralWorkspaces(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")

	var made workspaceView
	ada.post("/api/workspaces", obj{"name": "Bookshop"}).is(http.StatusCreated).into(&made)
	if made.ID == "" || made.Name != "Bookshop" || made.Role != "owner" {
		t.Fatalf("the new workspace is %+v", made)
	}
	ada.post("/api/workspaces", obj{"name": "  "}).is(http.StatusBadRequest)
	ada.post("/api/workspaces", obj{"name": strings.Repeat("x", 201)}).is(http.StatusBadRequest)

	// In the order they were made.
	if all := workspaces(ada); len(all) != 2 || all[1].ID != made.ID {
		t.Fatalf("the workspaces are %+v", all)
	}

	var one workspaceView
	ada.get("/api/workspaces/" + made.ID).is(http.StatusOK).into(&one)
	if one != made {
		t.Fatalf("the workspace is %+v, made as %+v", one, made)
	}

	ada.patch("/api/workspaces/"+made.ID, obj{"name": "Book shop"}).is(http.StatusOK)
	if got := ada.get("/api/workspaces/" + made.ID).field("name"); got != "Book shop" {
		t.Fatalf("the name is %v", got)
	}

	ada.delete("/api/workspaces/" + made.ID).is(http.StatusNoContent)
	ada.get("/api/workspaces/" + made.ID).is(http.StatusNotFound)
	if all := workspaces(ada); len(all) != 1 {
		t.Fatalf("the workspaces are %+v", all)
	}
}

func TestAWorkspaceIsNotThereForSomebodyElse(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	hers := workspaces(ada)[0].ID

	// Not found, not forbidden: whether it exists is nobody else's to know. An admin of the
	// server is nobody else here too.
	for _, other := range []*client{ben, s.admin()} {
		other.get("/api/workspaces/" + hers).is(http.StatusNotFound)
		other.patch("/api/workspaces/"+hers, obj{"name": "Mine now"}).is(http.StatusNotFound)
		other.delete("/api/workspaces/" + hers).is(http.StatusNotFound)
		other.get("/api/workspaces/" + hers + "/log").is(http.StatusNotFound)
		other.post("/api/workspaces/"+hers+"/log", obj{"after": 0, "entries": []obj{{"type": "x"}}}).is(http.StatusNotFound)
		other.get("/api/workspaces/" + hers + "/members").is(http.StatusNotFound)
	}
	s.client().get("/api/workspaces/" + hers).is(http.StatusUnauthorized)
	ada.get("/api/workspaces/not-an-id").is(http.StatusNotFound)
}

func TestAnOwnerSharesAWorkspace(t *testing.T) {
	s := start(t)
	ada, ben, cleo := s.user("ada@example.org"), s.user("ben@example.org"), s.user("cleo@example.org")
	shared := workspaces(ada)[0].ID
	var benIs, cleoIs userView
	ben.get("/api/me").into(&benIs)
	cleo.get("/api/me").into(&cleoIs)

	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "Ben@example.org", "role": "editor"}).is(http.StatusCreated)
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "cleo@example.org", "role": "viewer"}).is(http.StatusCreated)
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusConflict)
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "nobody@example.org", "role": "viewer"}).is(http.StatusNotFound)
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "cleo@example.org", "role": "king"}).is(http.StatusBadRequest)

	var members []memberView
	cleo.get("/api/workspaces/" + shared + "/members").is(http.StatusOK).into(&members)
	if len(members) != 3 || members[0].Email != "ada@example.org" || members[0].Role != "owner" || members[1].Role != "editor" || members[2].Role != "viewer" {
		t.Fatalf("the members are %+v", members)
	}

	// It is among the workspaces of each member, with their role.
	var benSees workspaceView
	ben.get("/api/workspaces/" + shared).is(http.StatusOK).into(&benSees)
	if benSees.Role != "editor" || len(workspaces(ben)) != 2 {
		t.Fatalf("Ben sees %+v among %+v", benSees, workspaces(ben))
	}

	// An editor changes the diagrams, a viewer reads them; only an owner changes the workspace.
	entry := obj{"after": 0, "entries": []obj{{"type": "change"}}}
	cleo.post("/api/workspaces/"+shared+"/log", entry).is(http.StatusForbidden)
	ben.post("/api/workspaces/"+shared+"/log", entry).is(http.StatusOK)
	cleo.get("/api/workspaces/" + shared + "/log").is(http.StatusOK)
	for _, notOwner := range []*client{ben, cleo} {
		notOwner.patch("/api/workspaces/"+shared, obj{"name": "Ours"}).is(http.StatusForbidden)
		notOwner.delete("/api/workspaces/" + shared).is(http.StatusForbidden)
		notOwner.post("/api/workspaces/"+shared+"/members", obj{"email": "cleo@example.org", "role": "owner"}).is(http.StatusForbidden)
		notOwner.put("/api/workspaces/"+shared+"/members/"+cleoIs.ID, obj{"role": "owner"}).is(http.StatusForbidden)
		notOwner.delete("/api/workspaces/" + shared + "/members/" + benIs.ID).is(http.StatusForbidden)
	}

	ada.put("/api/workspaces/"+shared+"/members/"+cleoIs.ID, obj{"role": "editor"}).is(http.StatusOK)
	cleo.post("/api/workspaces/"+shared+"/log", obj{"after": 1, "entries": []obj{{"type": "change"}}}).is(http.StatusOK)

	ada.delete("/api/workspaces/" + shared + "/members/" + benIs.ID).is(http.StatusNoContent)
	ben.get("/api/workspaces/" + shared).is(http.StatusNotFound)
	ada.delete("/api/workspaces/" + shared + "/members/" + benIs.ID).is(http.StatusNotFound)
}

func TestAWorkspaceKeepsAnOwner(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	shared := workspaces(ada)[0].ID
	var adaIs, benIs userView
	ada.get("/api/me").into(&adaIs)
	ben.get("/api/me").into(&benIs)

	ada.put("/api/workspaces/"+shared+"/members/"+adaIs.ID, obj{"role": "editor"}).is(http.StatusConflict)
	ada.delete("/api/workspaces/" + shared + "/members/" + adaIs.ID).is(http.StatusConflict)

	// With a second owner the first one may go.
	ada.post("/api/workspaces/"+shared+"/members", obj{"email": "ben@example.org", "role": "owner"}).is(http.StatusCreated)
	ada.delete("/api/workspaces/" + shared + "/members/" + adaIs.ID).is(http.StatusNoContent)
	ada.get("/api/workspaces/" + shared).is(http.StatusNotFound)
	ben.patch("/api/workspaces/"+shared, obj{"name": "Ben's"}).is(http.StatusOK)
}

type logView struct {
	Head    int64 `json:"head"`
	Entries []struct {
		Seq   int64           `json:"seq"`
		At    string          `json:"at"`
		By    string          `json:"by"`
		Name  string          `json:"name"`
		Entry json.RawMessage `json:"entry"`
	} `json:"entries"`
}

// The history says who made each change (#87): the server names the user who wrote an entry,
// as they are called now, whatever the entry says of itself.
func TestTheLogNamesWhoWroteEachEntry(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	id := workspaces(ada)[0].ID
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)

	ada.post("/api/workspaces/"+id+"/log", obj{"after": 0, "entries": []obj{{"type": "change", "who": "Ben"}}}).is(http.StatusOK)
	ben.post("/api/workspaces/"+id+"/log", obj{"after": 1, "entries": []obj{{"type": "change"}, {"type": "wentTo", "position": 1}}}).is(http.StatusOK)
	names := func(reader *client, after string) []string {
		var log logView
		reader.get("/api/workspaces/" + id + "/log?after=" + after).is(http.StatusOK).into(&log)
		var names []string
		for _, entry := range log.Entries {
			names = append(names, entry.Name)
		}
		return names
	}
	if got := names(ben, "0"); fmt.Sprint(got) != "[ada ben ben]" {
		t.Fatalf("the log names %q", got)
	}

	// A new name is the name of every entry; without one, the address says who.
	ben.patch("/api/me", obj{"name": "Benjamin"}).is(http.StatusOK)
	ada.patch("/api/me", obj{"name": ""}).is(http.StatusOK)
	if got := names(ada, "0"); fmt.Sprint(got) != "[ada@example.org Benjamin Benjamin]" {
		t.Fatalf("after the renames the log names %q", got)
	}
	if got := names(ada, "2"); fmt.Sprint(got) != "[Benjamin]" {
		t.Fatalf("the log after 2 names %q", got)
	}
}

func TestTheLogOfAWorkspaceIsAppendedToAndReadInOrder(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")
	var adaIs userView
	ada.get("/api/me").into(&adaIs)
	id := workspaces(ada)[0].ID

	var empty logView
	ada.get("/api/workspaces/" + id + "/log").is(http.StatusOK).into(&empty)
	if empty.Head != 0 || empty.Entries == nil || len(empty.Entries) != 0 {
		t.Fatalf("the log of a new workspace is %+v", empty)
	}

	first := `{"type":"change","at":"2026-01-01T09:00:00.000Z","event":{"type":"objectAdded","view":"overview","kind":"person","name":"Zoë \"Z\" <b>"}}`
	got := ada.post("/api/workspaces/"+id+"/log", obj{"after": 0, "entries": []json.RawMessage{json.RawMessage(first), json.RawMessage(`{"type":"wentTo","position":0}`)}}).is(http.StatusOK)
	if got.field("head") != float64(2) {
		t.Fatalf("the head after two entries is %s", got.body)
	}
	// What says that an entry was left out where two logs were brought together is one as any other.
	ada.post("/api/workspaces/"+id+"/log", obj{"after": 2, "entries": []obj{{"type": "wentTo", "position": 1}, {"id": "left x", "type": "leftOut", "entry": "x"}}}).is(http.StatusOK)

	var log logView
	ada.get("/api/workspaces/" + id + "/log").is(http.StatusOK).into(&log)
	if log.Head != 4 || len(log.Entries) != 4 {
		t.Fatalf("the log is %+v", log)
	}
	for i, entry := range log.Entries {
		if entry.Seq != int64(i+1) || entry.By != adaIs.ID || entry.At == "" {
			t.Fatalf("entry %d is %+v", i, entry)
		}
	}
	// What was sent comes back as it was: the server does not read an entry.
	var sent, kept any
	_ = json.Unmarshal([]byte(first), &sent)
	_ = json.Unmarshal(log.Entries[0].Entry, &kept)
	if fmt.Sprint(sent) != fmt.Sprint(kept) {
		t.Fatalf("sent %v, kept %v", sent, kept)
	}

	var rest logView
	ada.get("/api/workspaces/" + id + "/log?after=2").is(http.StatusOK).into(&rest)
	if rest.Head != 4 || len(rest.Entries) != 2 || rest.Entries[0].Seq != 3 {
		t.Fatalf("the log after 2 is %+v", rest)
	}
	if got := ada.get("/api/workspaces/" + id).field("head"); got != float64(4) {
		t.Fatalf("the workspace's head is %v", got)
	}
}

func TestAnAppendThatMissedEntriesIsRefused(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	one := []obj{{"type": "change"}}

	ada.post("/api/workspaces/"+id+"/log", obj{"after": 0, "entries": one}).is(http.StatusOK)
	// Another tab still thinks the log is empty. Entries without an id are never taken for
	// ones sent again (testdata/log.json): nobody can tell they are the same.
	stale := ada.post("/api/workspaces/"+id+"/log", obj{"after": 0, "entries": one}).is(http.StatusConflict)
	if stale.field("head") != float64(1) {
		t.Fatalf("the refusal says %s", stale.body)
	}
	ada.post("/api/workspaces/"+id+"/log", obj{"after": 5, "entries": one}).is(http.StatusConflict)

	var log logView
	ada.get("/api/workspaces/" + id + "/log").into(&log)
	if log.Head != 1 || len(log.Entries) != 1 {
		t.Fatalf("the log is %+v", log)
	}
}

func TestWhatAnAppendMustBe(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")
	path := "/api/workspaces/" + workspaces(ada)[0].ID + "/log"

	ada.post(path, obj{"after": 0, "entries": []obj{}}).is(http.StatusBadRequest)
	ada.post(path, obj{"after": 0}).is(http.StatusBadRequest)
	ada.post(path, obj{"after": 0, "entries": []any{"no object"}}).is(http.StatusBadRequest)
	ada.post(path, obj{"after": -1, "entries": []obj{{"type": "change"}}}).is(http.StatusBadRequest)
	many := make([]obj, 501)
	for i := range many {
		many[i] = obj{"type": "change"}
	}
	ada.post(path, obj{"after": 0, "entries": many}).is(http.StatusBadRequest)
	ada.get(path + "?after=x").is(http.StatusBadRequest)
}

func TestClearingTheLogStartsTheWorkspaceAgain(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	id := workspaces(ada)[0].ID
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	ada.post("/api/workspaces/"+id+"/log", obj{"after": 0, "entries": []obj{{"type": "change"}, {"type": "change"}}}).is(http.StatusOK)

	ben.delete("/api/workspaces/" + id + "/log").is(http.StatusForbidden)
	cleared := ada.delete("/api/workspaces/" + id + "/log").is(http.StatusOK)
	if cleared.field("head") != float64(3) {
		t.Fatalf("clearing answers %s", cleared.body)
	}

	// The entries are gone for good; one entry says so, and the count goes on, so a browser
	// that still has the old ones cannot append after them.
	var log logView
	ada.get("/api/workspaces/" + id + "/log").into(&log)
	if log.Head != 3 || len(log.Entries) != 1 || log.Entries[0].Seq != 3 || !strings.Contains(string(log.Entries[0].Entry), `"cleared"`) {
		t.Fatalf("the log is %+v", log)
	}
	ben.post("/api/workspaces/"+id+"/log", obj{"after": 2, "entries": []obj{{"type": "change"}}}).is(http.StatusConflict)
	ben.post("/api/workspaces/"+id+"/log", obj{"after": 3, "entries": []obj{{"type": "change"}}}).is(http.StatusOK)
}

// One step of a scenario of testdata/log.json.
type logStep struct {
	Append  []string `json:"append"`
	Letters int      `json:"letters"`
	After   int64    `json:"after"`
	Status  int      `json:"status"`
	Head    int64    `json:"head"`
	Clear   *struct {
		Head int64 `json:"head"`
	} `json:"clear"`
	Read *struct {
		Head int64     `json:"head"`
		IDs  []*string `json:"ids"`
	} `json:"read"`
}

// The scenarios the browser's database and a folder play too, in the app without a server
// (testdata/log.json).
func TestTheLogIsTheLogOfTheAppWithoutAServer(t *testing.T) {
	var file struct {
		Scenarios []struct {
			Name  string    `json:"name"`
			Steps []logStep `json:"steps"`
		} `json:"scenarios"`
	}
	fixture(t, "log.json", &file)

	for _, scenario := range file.Scenarios {
		t.Run(scenario.Name, func(t *testing.T) {
			s := start(t)
			ada := s.user("ada@example.org")
			path := "/api/workspaces/" + workspaces(ada)[0].ID + "/log"
			for at, step := range scenario.Steps {
				switch {
				case step.Append != nil:
					entries := make([]obj, len(step.Append))
					for i, id := range step.Append {
						entries[i] = obj{"id": id, "type": "change", "at": "2026-01-01T09:00:00.000Z", "event": obj{"type": "objectAdded", "name": id + strings.Repeat("é", step.Letters)}}
					}
					got := ada.post(path, obj{"after": step.After, "entries": entries})
					if got.status != step.Status || got.field("head") != float64(step.Head) {
						t.Fatalf("step %d: %d %s, want %d with head %d", at, got.status, got.body, step.Status, step.Head)
					}
				case step.Clear != nil:
					if got := ada.delete(path).is(http.StatusOK); got.field("head") != float64(step.Clear.Head) {
						t.Fatalf("step %d: clearing answers %s", at, got.body)
					}
				default:
					var log logView
					ada.get(path).is(http.StatusOK).into(&log)
					ids := make([]*string, len(log.Entries))
					for i, kept := range log.Entries {
						var entry struct {
							ID *string `json:"id"`
						}
						if err := json.Unmarshal(kept.Entry, &entry); err != nil {
							t.Fatal(err)
						}
						ids[i] = entry.ID
					}
					if log.Head != step.Read.Head || fmt.Sprint(deref(ids)) != fmt.Sprint(deref(step.Read.IDs)) {
						t.Fatalf("step %d: the log is %d %v, want %d %v", at, log.Head, deref(ids), step.Read.Head, deref(step.Read.IDs))
					}
				}
			}
		})
	}
}

// deref: the ids as words, null as "null".
func deref(ids []*string) []string {
	words := make([]string, len(ids))
	for i, id := range ids {
		words[i] = "null"
		if id != nil {
			words[i] = *id
		}
	}
	return words
}

// Entries sent again with more behind them are an append as any other: of two that go on from
// the same entry at once, one tab's sent again and another tab's new one, one is taken and
// the other refused, and the log holds each entry once.
func TestEntriesSentAgainWithMoreBehindThemRaceAsAnyAppend(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")
	other := s.signedIn("ada@example.org", "a long enough password")
	path := "/api/workspaces/" + workspaces(ada)[0].ID + "/log"
	entry := func(id string) obj { return obj{"id": id, "type": "change"} }

	head := 0
	for round := range 40 {
		lost, behind, theirs := entry(fmt.Sprintf("a%d", round)), entry(fmt.Sprintf("b%d", round)), entry(fmt.Sprintf("x%d", round))
		// The answer to `lost` got lost: the tab sends it again with `behind`, while the other
		// tab, which read the log since, goes on after `lost`.
		ada.post(path, obj{"after": head, "entries": []obj{lost}}).is(http.StatusOK)
		var again, next *reply
		var both sync.WaitGroup
		set := make(chan struct{})
		both.Add(2)
		go func() {
			defer both.Done()
			<-set
			again = ada.post(path, obj{"after": head, "entries": []obj{lost, behind}})
		}()
		go func() {
			defer both.Done()
			<-set
			next = other.post(path, obj{"after": head + 1, "entries": []obj{theirs}})
		}()
		close(set)
		both.Wait()

		head += 2
		won := behind["id"]
		switch {
		case again.status == http.StatusOK && next.status == http.StatusConflict:
		case again.status == http.StatusConflict && next.status == http.StatusOK:
			won = theirs["id"]
		default:
			t.Fatalf("round %d: sent again %d %s, the other tab %d %s", round, again.status, again.body, next.status, next.body)
		}
		for _, answer := range []*reply{again, next} {
			if answer.field("head") != float64(head) {
				t.Fatalf("round %d: %d %s, want head %d", round, answer.status, answer.body, head)
			}
		}
		var log logView
		ada.get(path).is(http.StatusOK).into(&log)
		var last struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(log.Entries[len(log.Entries)-1].Entry, &last); err != nil {
			t.Fatal(err)
		}
		if log.Head != int64(head) || len(log.Entries) != head || last.ID != won {
			t.Fatalf("round %d: the log is %d with %d entries, the last %s; want %d, %s", round, log.Head, len(log.Entries), last.ID, head, won)
		}
	}
}

// Entries without an id are never taken for ones sent again: nobody can tell they are the same.
// A folder of the app without a server keeps no entry without one, so this is not a scenario of
// testdata/log.json; the browser's database says the same (browserServer.spec.ts).
func TestEntriesWithoutAnIDAreNeverTakenForOnesSentAgain(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")
	path := "/api/workspaces/" + workspaces(ada)[0].ID + "/log"
	plain, named := obj{"type": "change"}, obj{"id": "a", "type": "change"}

	ada.post(path, obj{"after": 0, "entries": []obj{plain}}).is(http.StatusOK)
	if got := ada.post(path, obj{"after": 0, "entries": []obj{plain, named}}).is(http.StatusConflict); got.field("head") != float64(1) {
		t.Fatalf("the refusal says %s", got.body)
	}
	ada.post(path, obj{"after": 1, "entries": []obj{named}}).is(http.StatusOK)
	// Behind entries sent again, new ones are appended as any are, with an id or without.
	if got := ada.post(path, obj{"after": 1, "entries": []obj{named, plain}}).is(http.StatusOK); got.field("head") != float64(3) {
		t.Fatalf("the answer is %s", got.body)
	}
	var log logView
	ada.get(path).is(http.StatusOK).into(&log)
	if log.Head != 3 || len(log.Entries) != 3 {
		t.Fatalf("the log is %+v", log)
	}
}
