package api_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/mafigit/drillgram/apps/server/internal/config"
)

// J201: an agent with a token that may change draws in its person's workspaces, with no tab open. What
// it does is in the log as what a person does, so everybody sees it at once and can undo it.

func makeChangingToken(c *client, name string) tokenView {
	c.s.t.Helper()
	var made tokenView
	c.post("/api/me/tokens", obj{"name": name, "days": 30, "mayChange": true}).is(http.StatusCreated).into(&made)
	if !made.MayChange {
		c.s.t.Fatalf("the token only reads: %+v", made)
	}
	return made
}

type loggedEntry struct {
	Seq   int64  `json:"seq"`
	By    string `json:"by"`
	Entry struct {
		ID    string `json:"id"`
		Type  string `json:"type"`
		By    string `json:"by"`
		Event struct {
			Type string `json:"type"`
			Name string `json:"name"`
		} `json:"event"`
	} `json:"entry"`
}

func logOf(c *client, workspace string) []loggedEntry {
	c.s.t.Helper()
	var log struct {
		Entries []loggedEntry `json:"entries"`
	}
	c.get("/api/workspaces/" + workspace + "/log").is(http.StatusOK).into(&log)
	return log.Entries
}

// boxNames is what a diagram shows, by an agent's own reading.
func (a agentOf) boxNames(diagram string) []string {
	a.t.Helper()
	var read struct {
		Boxes []struct {
			Name string `json:"name"`
		} `json:"boxes"`
	}
	a.does("read_diagram", obj{"diagram": diagram}, &read)
	names := []string{}
	for _, box := range read.Boxes {
		names = append(names, box.Name)
	}
	return names
}

func (a agentOf) shows(diagram string, want ...string) {
	a.t.Helper()
	if got := a.boxNames(diagram); !slices.Equal(got, want) {
		a.t.Fatalf("%s shows %v, want %v", diagram, got, want)
	}
}

func TestAnAgentsChangeIsInTheLogAsItsPersonsAndInOpenTabsAtOnce(t *testing.T) {
	s := startWithCore(t)
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	id := shop(ada)
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	a := agentOf{t, address, makeChangingToken(ada, "Laptop").Token}
	tab := ben.enter(t, address, id)
	hears(t, tab, `{"type":"welcome"}`)

	var added struct {
		ID string `json:"id"`
	}
	a.does("add_box", obj{"diagram": "/w/" + id, "name": "Mailer", "kind": "softwareSystem"}, &added)
	if added.ID == "" {
		t.Fatal("no id")
	}
	hears(t, tab, `{"type":"kept","entries":[{"seq":4,"entry":{"type":"change","by":"agent","event":{"type":"objectAdded","name":"Mailer"}}}]}`)
	log := logOf(ada, id)
	if last := log[len(log)-1]; len(log) != 4 || last.By != idOf(t, ada) || last.Entry.By != "agent" || last.Entry.ID == "" || last.Entry.Event.Name != "Mailer" {
		t.Fatalf("%+v", log)
	}
	a.shows("/w/"+id, "Shop", "Billing", "Mailer")

	// Refused by the tool: in its words, with nothing written.
	a.refused("add_relationship", obj{"diagram": "/w/" + id, "from": "Shop", "to": "Nowhere"})
	a.refused("add_box", obj{"diagram": "/w/" + id, "name": " "})
	if got := headOf(ada, id); got != 4 {
		t.Fatalf("the log went to %v", got)
	}
}

func TestATokenIsOfferedWhatItMayDo(t *testing.T) {
	s := startWithCore(t)
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	id := shop(ada)
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	reads, changes := agentOf{t, address, makeToken(ada, "Reads").Token}, agentOf{t, address, makeChangingToken(ada, "Changes").Token}
	viewer := agentOf{t, address, makeChangingToken(ben, "Looks").Token}
	if slices.Contains(reads.offered(), "add_box") || !slices.Contains(changes.offered(), "add_box") {
		t.Fatalf("reads: %v, changes: %v", reads.offered(), changes.offered())
	}
	box := obj{"diagram": "/w/" + id, "name": "Mailer"}
	if words := reads.refused("add_box", box); !strings.Contains(words, "only reads") || !strings.Contains(words, "Account") {
		t.Errorf("a token that reads: %q", words)
	}
	if words := viewer.refused("add_box", box); !strings.Contains(words, "only view") {
		t.Errorf("a person who may view: %q", words)
	}
	// That comes before what else is wrong with the call: it would be mended for nothing.
	if words := viewer.refused("edit_box", obj{"diagram": "/w/" + id, "box_id": "Nowhere", "name": "A"}); !strings.Contains(words, "only view") {
		t.Errorf("a person who may view: %q", words)
	}
	viewer.shows("/w/"+id, "Shop", "Billing")
	if got := headOf(ada, id); got != 3 {
		t.Fatalf("the log went to %v", got)
	}

	// The first opening of an overview's node is a change: who may, makes it.
	writes(ada, id, obj{"type": "objectAdded", "view": "landscape", "kind": "box", "name": "Checkout",
		"details": obj{"uml": obj{"metaclass": "InteractionUse"}}, "at": obj{"x": 0, "y": 400}})
	open := obj{"diagram": "/w/" + id, "inside_box_id": "Checkout"}
	if words := viewer.refused("open_view", open); !strings.Contains(words, "only view") {
		t.Errorf("a person who may view: %q", words)
	}
	var opened struct {
		Diagram string `json:"diagram"`
	}
	changes.does("open_view", open, &opened)
	if got := headOf(ada, id); got != 5 || opened.Diagram == "/w/"+id {
		t.Fatalf("opened %q, the log is at %v", opened.Diagram, got)
	}
	viewer.does("read_diagram", obj{"diagram": opened.Diagram}, &struct{}{})
}

// offered is the names of the tools of a token.
func (a agentOf) offered() []string {
	a.t.Helper()
	var listed struct {
		Result struct {
			Tools []struct {
				Name string `json:"name"`
			} `json:"tools"`
		} `json:"result"`
	}
	got := postMCP(a.t, a.address, a.token, nil, `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`)
	if err := json.Unmarshal([]byte(got.body), &listed); err != nil {
		a.t.Fatal(err)
	}
	names := []string{}
	for _, tool := range listed.Result.Tools {
		names = append(names, tool.Name)
	}
	return names
}

// What an agent undoes is its own: what somebody else changed is not taken back by a call that says "undo".
func TestAnAgentUndoesItsOwnChangesAndNobodyElses(t *testing.T) {
	s := startWithCore(t)
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	id := shop(ada)
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	a := agentOf{t, address, makeChangingToken(ada, "Laptop").Token}
	at := "/w/" + id
	move := func(action string) obj { return obj{"diagram": at, "action": action} }
	add := func(a agentOf, name string) {
		t.Helper()
		a.does("add_box", obj{"diagram": at, "name": name}, &struct{}{})
	}
	notYours := func(a agentOf, args obj) {
		t.Helper()
		before := headOf(ada, id)
		if words := a.refused("move_history", args); !strings.Contains(words, "did not make") {
			t.Fatalf("%v: %q", args, words)
		}
		if after := headOf(ada, id); after != before {
			t.Fatalf("%v wrote to the log", args)
		}
	}

	// Its person's last change is not its own.
	notYours(a, move("undo"))
	add(a, "One")
	add(a, "Two")
	a.does("move_history", move("undo"), &struct{}{})
	a.shows(at, "Shop", "Billing", "One")
	a.does("move_history", move("redo"), &struct{}{})
	a.shows(at, "Shop", "Billing", "One", "Two")
	a.does("move_history", obj{"diagram": at, "action": "go_to", "position": 3}, &struct{}{})
	a.shows(at, "Shop", "Billing")
	notYours(a, obj{"diagram": at, "action": "go_to", "position": 2})
	a.does("move_history", obj{"diagram": at, "action": "go_to", "position": 5}, &struct{}{})

	// Another token of the same person is another agent, and so is another person's.
	other, bens := agentOf{t, address, makeChangingToken(ada, "Desk").Token}, agentOf{t, address, makeChangingToken(ben, "Ben's").Token}
	notYours(other, move("undo"))
	notYours(bens, move("undo"))
	// Somebody changes something after it: that is in the way of its own.
	writes(ben, id, drawnBox("Ben's", 0))
	notYours(a, move("undo"))
	// A place before all of it is not its own either, though the newest is.
	add(a, "Three")
	notYours(a, obj{"diagram": at, "action": "go_to", "position": 5})
	a.does("move_history", move("undo"), &struct{}{})

	// A label typed right after a line is drawn belongs to the line's change. Typed by somebody else, it is
	// theirs, and goes with no undo of the agent's; typed by the agent, it does.
	var line struct {
		ID string `json:"id"`
	}
	a.does("add_relationship", obj{"diagram": at, "from": "Shop", "to": "Billing"}, &line)
	a.does("edit_relationship", obj{"diagram": at, "relationship_id": line.ID, "label": "Bills"}, &struct{}{})
	a.does("move_history", move("undo"), &struct{}{})
	a.does("add_relationship", obj{"diagram": at, "from": "Shop", "to": "Billing"}, &line)
	writes(ben, id, obj{"type": "connectionLabelled", "connection": line.ID, "label": "Ben's words"})
	notYours(a, move("undo"))
	ben.post("/api/workspaces/"+id+"/log", obj{"after": headOf(ben, id), "entries": []obj{{"id": "line", "type": "wentTo", "position": 6}}}).is(http.StatusOK)
	notYours(a, move("redo"))

	// A person undoes an agent's change as any other: the app writes where it went to.
	add(a, "Four")
	ben.post("/api/workspaces/"+id+"/log", obj{"after": headOf(ben, id), "entries": []obj{{"id": "undone", "type": "wentTo", "position": 6}}}).is(http.StatusOK)
	a.shows(at, "Shop", "Billing", "One", "Two", "Ben's")
}

// held runs an agent's call that finds the workspace held by somebody, who does something and lets go once
// the call waits to write.
func (s *server) held(workspace string, call func(), meanwhile func(pgx.Tx)) {
	s.t.Helper()
	ctx := context.Background()
	holds := s.database()
	tx, err := holds.Begin(ctx)
	if err != nil {
		s.t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "SELECT 1 FROM workspaces WHERE id = $1 FOR UPDATE", workspace); err != nil {
		s.t.Fatal(err)
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		call()
	}()
	s.waitsToWrite()
	meanwhile(tx)
	if err := tx.Commit(ctx); err != nil {
		s.t.Fatal(err)
	}
	<-done
}

func TestTwoChangesAtTheSameMomentAreBothThere(t *testing.T) {
	s := startWithCore(t)
	address := s.listen()
	ada := s.user("ada@example.org")
	id := shop(ada)
	a := agentOf{t, address, makeChangingToken(ada, "Laptop").Token}

	// A person's change is in just as the agent's, made on what was there before, is to be written: the
	// tool runs again on what is there now. Both draw a box of one name, so the ids tell.
	db := s.database()
	entry := encode(t, obj{"id": "meanwhile", "type": "change", "at": "2026-12-29T10:00:00.000Z", "event": drawnBox("Mailer", 800)})
	var added struct {
		ID string `json:"id"`
	}
	ctx := context.Background()
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, sql := range []string{
		"UPDATE workspaces SET head = head + 1 WHERE id = $1",
		"INSERT INTO workspace_log (workspace_id, seq, user_id, entry) SELECT id, head, NULL, '" + entry + "' FROM workspaces WHERE id = $1",
	} {
		if _, err := tx.Exec(ctx, sql, id); err != nil {
			t.Fatal(err)
		}
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		a.does("add_box", obj{"diagram": "/w/" + id, "name": "Mailer", "kind": "softwareSystem"}, &added)
	}()
	s.waitsToWrite()
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	<-done
	a.shows("/w/"+id, "Shop", "Billing", "Mailer", "Mailer")
	log := logOf(ada, id)
	if len(log) != 5 || log[3].Entry.ID != "meanwhile" || log[4].Entry.By != "agent" || added.ID == "Mailer" {
		t.Fatalf("added %q, the log is %+v", added.ID, log)
	}
	ran := make(chan bool)
	go func() {
		defer close(ran)
		// Many at once, from both sides: nothing that was answered as done is lost.
		for i := range 15 {
			a.does("add_box", obj{"diagram": "/w/" + id, "name": fmt.Sprintf("agent %d", i)}, &struct{}{})
		}
	}()
	wrote := 0
	for running := true; running; {
		select {
		case <-ran:
			running = false
		default:
			head := headOf(ada, id)
			got := ada.post("/api/workspaces/"+id+"/log", obj{"after": head, "entries": []obj{{"id": fmt.Sprintf("p%d", wrote), "type": "change", "at": "2026-12-29T10:00:00.000Z", "event": drawnBox(fmt.Sprintf("person %d", wrote), wrote*400)}}})
			if got.status == http.StatusOK {
				wrote++
			}
			time.Sleep(40 * time.Millisecond)
		}
	}
	names := strings.Join(a.boxNames("/w/"+id), ",") + ","
	if wrote == 0 {
		t.Fatal("the person came to nothing")
	}
	for i := range max(15, wrote) {
		if i < 15 && !strings.Contains(names, fmt.Sprintf("agent %d,", i)) || i < wrote && !strings.Contains(names, fmt.Sprintf("person %d,", i)) {
			t.Errorf("the change %d is lost: %s", i, names)
		}
	}
}

// waitsToWrite waits until a call stands at the row of a workspace that somebody holds.
func (s *server) waitsToWrite() {
	s.t.Helper()
	looks := s.database()
	deadline := time.Now().Add(15 * time.Second)
	for waiting := 0; waiting == 0; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			s.t.Fatal("no call came to write")
		}
		if err := looks.QueryRow(context.Background(), "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE 'UPDATE workspaces%'").Scan(&waiting); err != nil {
			s.t.Fatal(err)
		}
	}
}

// A call takes its time: what is taken from it meanwhile counts as it writes.
func TestARightTakenWhileACallRunsIsNotThereWhenItWrites(t *testing.T) {
	s := startWithCore(t)
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	id := shop(ada)
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	bensID := idOf(t, ben)
	makeChangingToken(ben, "Another, which is good all the time")
	for what, take := range map[string]func(pgx.Tx, tokenView){
		"the token is revoked": func(_ pgx.Tx, token tokenView) { ben.delete("/api/me/tokens/" + token.ID).is(http.StatusNoContent) },
		"the token ends": func(tx pgx.Tx, token tokenView) {
			if _, err := tx.Exec(context.Background(), "UPDATE access_tokens SET expires_at = now() WHERE id = $1", token.ID); err != nil {
				t.Error(err)
			}
		},
		"the person is disabled": func(tx pgx.Tx, _ tokenView) {
			if _, err := tx.Exec(context.Background(), "UPDATE users SET disabled_at = now() WHERE id = $1", bensID); err != nil {
				t.Error(err)
			}
		},
		// To set a role takes the same row, so who holds that does it.
		"the role is lowered": func(tx pgx.Tx, _ tokenView) {
			if _, err := tx.Exec(context.Background(), "UPDATE workspace_members SET role = 'viewer' WHERE workspace_id = $1 AND user_id = $2", id, bensID); err != nil {
				t.Error(err)
			}
		},
	} {
		token := makeChangingToken(ben, what)
		a := agentOf{t, address, token.Token}
		s.held(id, func() {
			if words := a.refused("add_box", obj{"diagram": "/w/" + id, "name": "Late"}); !strings.Contains(words, "Nothing was changed") {
				t.Errorf("%s: %q", what, words)
			}
		}, func(tx pgx.Tx) { take(tx, token) })
		if got := headOf(ada, id); got != 3 {
			t.Fatalf("%s: the log went to %v", what, got)
		}
		ada.put("/api/workspaces/"+id+"/members/"+bensID, obj{"role": "editor"}).is(http.StatusOK)
		if _, err := s.database().Exec(context.Background(), "UPDATE users SET disabled_at = NULL"); err != nil {
			t.Fatal(err)
		}
	}
}

func TestAChangeThatNeverComesFirstEndsInWords(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	id := shop(ada)
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	// Somebody is always first: the head is never the one the call saw.
	if _, err := s.database().Exec(context.Background(), `
		CREATE TABLE tries (n int);
		CREATE FUNCTION never() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN INSERT INTO tries VALUES (1); RETURN NULL; END';
		CREATE TRIGGER never BEFORE UPDATE OF head ON workspaces FOR EACH ROW EXECUTE FUNCTION never()`); err != nil {
		t.Fatal(err)
	}
	if words := a.refused("add_box", obj{"diagram": "/w/" + id, "name": "Late"}); !strings.Contains(words, "Nothing was changed") || !strings.Contains(words, "again") {
		t.Fatalf("%q", words)
	}
	if got := headOf(ada, id); got != 3 {
		t.Fatalf("the log went to %v", got)
	}
}

func TestAChangeIsNoLargerThanTheAppsOwn(t *testing.T) {
	s := startWithCore(t, func(cfg *config.Config) { cfg.AgentWork.ChangeBytes = 1000 })
	ada := s.user("ada@example.org")
	id := shop(ada)
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	if words := a.refused("add_box", obj{"diagram": "/w/" + id, "name": "Big", "description": strings.Repeat("words ", 300)}); !strings.Contains(words, "too large") {
		t.Fatalf("%q", words)
	}
	if got := headOf(ada, id); got != 3 {
		t.Fatalf("the log went to %v", got)
	}
}

// What needs a client's own things is refused before anything is changed, with the way that works.
func TestWhatAnAgentCannotChangeWithoutAClientIsSaidInWords(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	id := shop(ada)
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	offered := a.offered()
	for tool, args := range map[string]obj{
		"start_tutorial": {"tutorial_id": "c4"}, "list_tutorials": {}, "tutorial_status": {}, "check_tutorial_step": {},
		"solve_tutorial_step": {}, "load_tutorial_checkpoint": {"module": 1},
	} {
		if slices.Contains(offered, tool) {
			t.Errorf("%s is offered", tool)
		}
		args["diagram"] = "/w/" + id
		if words := a.refused(tool, args); !strings.Contains(words, "browser") {
			t.Errorf("%s: %q", tool, words)
		}
	}
	// Tools that work, asked for an icon of the app's where the server gives out no app.
	for tool, args := range map[string]obj{
		"set_box_icons":   {"box_id": "Shop", "icons": []string{"redis"}},
		"add_box":         {"name": "Cache", "icons": []string{"redis"}},
		"change_box_kind": {"box_id": "Shop", "kind": "container", "icon": "redis"},
	} {
		args["diagram"] = "/w/" + id
		if words := a.refused(tool, args); !strings.Contains(words, "no list of the app's icons") {
			t.Errorf("%s: %q", tool, words)
		}
	}
	if got := headOf(ada, id); got != 3 {
		t.Fatalf("the log went to %v", got)
	}
}

// Every tool that is offered and changes something runs on the server, and leaves the agent where it can go on.
func TestEveryChangingToolRunsOnTheServer(t *testing.T) {
	s := startWithCore(t, withIcons(t))
	ada := s.user("ada@example.org")
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	id := newWorkspace(ada, "All of it", "")
	kept := map[string]string{"overview": "/w/" + id}
	asked := map[string]bool{}
	// "$name" in an argument is what an earlier call kept.
	var fill func(any) any
	fill = func(value any) any {
		switch value := value.(type) {
		case string:
			if name, is := strings.CutPrefix(value, "$"); is {
				if kept[name] == "" {
					t.Fatalf("nothing was kept as %s", name)
				}
				return kept[name]
			}
		case []any:
			for i := range value {
				value[i] = fill(value[i])
			}
		case map[string]any:
			for name := range value {
				value[name] = fill(value[name])
			}
		}
		return value
	}
	// at: the diagram to work in. keep: name=field[.field], of the answer.
	do := func(at, tool, args string, keep ...string) {
		t.Helper()
		asked[tool] = true
		var sent obj
		if err := json.Unmarshal([]byte(args), &sent); err != nil {
			t.Fatalf("%s: %v", args, err)
		}
		fill(sent)
		sent["diagram"] = kept[at]
		before := headOf(ada, id)
		var said obj
		text, failed := a.call(tool, sent)
		if failed || json.Unmarshal([]byte(text), &said) != nil {
			t.Fatalf("%s %v: %s", tool, sent, text)
		}
		if headOf(ada, id) == before {
			t.Errorf("%s %v changed nothing: %s", tool, sent, text)
		}
		for _, one := range keep {
			name, path, _ := strings.Cut(one, "=")
			var value any = said
			for _, field := range strings.Split(path, ".") {
				if list, is := value.([]any); is && field == "0" && len(list) > 0 {
					value = list[0]
					continue
				}
				in, _ := value.(obj)
				value = in[field]
			}
			kept[name], _ = value.(string)
			if kept[name] == "" {
				t.Fatalf("%s did not say %s: %s", tool, path, text)
			}
		}
		if where, moved := said["diagram"].(string); moved {
			a.does("read_diagram", obj{"diagram": where}, &struct{}{})
		}
	}
	const o = "overview"
	do(o, "add_box", `{"name":"Shop","kind":"softwareSystem"}`, "shop=id")
	do(o, "add_box", `{"name":"Billing","kind":"softwareSystem"}`, "billing=id")
	do(o, "add_box", `{"name":"Note","shape":"stickyNote"}`, "note=id")
	do(o, "edit_box", `{"box_id":"$shop","description":"Sells"}`)
	do(o, "set_box_color", `{"box_id":"$shop","color":"blue"}`)
	do(o, "resize_box", `{"box_id":"$shop","width":300,"height":200}`)
	do(o, "attach_note", `{"note_id":"$note","box_id":"$shop"}`)
	do(o, "detach_note", `{"note_id":"$note"}`)
	do(o, "tag_box", `{"box_id":"$shop","group":"Team","tag":"A"}`, "tag=tags.0.tag_id", "group=tags.0.group_id")
	do(o, "rename_tag", `{"tag_id":"$tag","name":"B"}`)
	do(o, "rename_tag_group", `{"group_id":"$group","name":"Teams"}`)
	do(o, "untag_box", `{"box_id":"$shop","tag_id":"$tag"}`)
	do(o, "delete_tag", `{"tag_id":"$tag"}`)
	do(o, "delete_tag_group", `{"group_id":"$group"}`)
	do(o, "duplicate_boxes", `{"box_ids":["$note"]}`)
	do(o, "move_boxes", `{"moves":[{"box_id":"$shop","x":4000,"y":4000}]}`)
	do(o, "drag_boxes", `{"moves":[{"box_id":"$shop","x":4400,"y":4000}]}`)
	do(o, "pull_box", `{"box_id":"$shop","x":4400,"y":4000,"width":400,"height":300}`)
	do(o, "import_icons", `{"set":{"prefix":"acme","name":"Acme","licence":"Own work"},"icons":[{"name":"vault","svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 8 8\"><path d=\"M0 0h8v8z\"/></svg>"}]}`)
	do(o, "remove_icon_set", `{"prefix":"acme"}`)
	do(o, "set_box_icons", `{"box_id":"$shop","icons":["redis"]}`)
	do(o, "add_relationship", `{"from":"$shop","to":"$billing","label":"Bills"}`, "line=id")
	do(o, "edit_relationship", `{"relationship_id":"$line","label":"Bills with"}`)
	do(o, "set_relationship_color", `{"relationship_id":"$line","color":"red"}`)
	do(o, "set_relationship_line", `{"relationship_id":"$line","line":"dashed"}`)
	do(o, "group_boxes", `{"box_ids":["$shop"],"name":"Ours"}`, "frame=id")
	do(o, "edit_group", `{"group_id":"$frame","name":"Mine"}`)
	do(o, "ungroup_boxes", `{"box_ids":["$shop"]}`)
	do(o, "group_boxes", `{"box_ids":["$billing"],"name":"Theirs"}`, "frame=id")
	do(o, "delete_group", `{"group_id":"$frame"}`)
	do(o, "set_key_meaning", `{"entry_id":"line:dashed","meaning":"Now and then"}`)
	do(o, "arrange_diagram", `{}`)
	do(o, "add_comment", `{"text":"Why?","box_id":"$shop"}`, "thread=id")
	do(o, "reply_to_comment", `{"thread_id":"$thread","text":"Because."}`)
	do(o, "resolve_comment", `{"thread_id":"$thread","resolved":true}`)
	do(o, "delete_comment", `{"thread_id":"$thread"}`)
	do(o, "add_decision", `{"title":"One","box_ids":["$shop"]}`)
	do(o, "add_decision", `{"title":"Two"}`)
	do(o, "edit_decision", `{"number":1,"context":"So it is"}`)
	do(o, "link_decision", `{"number":1,"box_ids":["$billing"]}`)
	do(o, "unlink_decision", `{"number":1,"box_ids":["$billing"]}`)
	do(o, "supersede_decision", `{"number":1,"by":2}`)
	do(o, "delete_decision", `{"number":1}`)
	do(o, "import_diagram", `{"format":"mermaid","text":"flowchart LR\n a[Alpha] --> b[Beta]"}`)
	do(o, "import_sysml", `{"text":"package Robots { part def Arm; }"}`)
	do(o, "load_example", `{"example":"aws-serverless"}`)

	// Views of its own: each answers where the next call is to work.
	do(o, "create_view", `{"name":"Second"}`, "second=diagram", "secondID=id")
	do("second", "place_box", `{"box_id":"$shop"}`)
	do("second", "remove_boxes_from_view", `{"box_ids":["$shop"]}`)
	do("second", "rename_view", `{"view_id":"$secondID","name":"Other"}`)
	do("second", "set_view_notation", `{"notation":"umlClass"}`)
	do("second", "delete_view", `{"view_id":"$secondID"}`)
	do(o, "create_flow", `{"name":"Order"}`, "flow=diagram")
	do("flow", "add_flow_step", `{"relationship_id":"$line","text":"One"}`, "step=id")
	do("flow", "add_flow_step", `{"relationship_id":"$line","text":"Two"}`)
	do("flow", "edit_flow_step", `{"step_id":"$step","text":"First"}`)
	do("flow", "move_flow_step", `{"step_id":"$step","position":2}`)
	do("flow", "delete_flow_step", `{"step_id":"$step"}`)
	do("flow", "set_flow_style", `{"style":"sequence"}`)

	// Inside a box.
	var inside struct {
		Diagram string `json:"diagram"`
	}
	a.does("open_view", obj{"diagram": kept[o], "inside_box_id": kept["shop"]}, &inside)
	kept["inside"] = inside.Diagram
	do("inside", "add_box", `{"name":"API","kind":"container"}`, "api=id")
	do("inside", "leave_off_view", `{"box_ids":["$billing"]}`)
	do("inside", "show_on_view_again", `{"box_id":"$billing"}`)
	a.does("open_view", obj{"diagram": inside.Diagram, "inside_box_id": kept["api"]}, &inside)
	kept["deeper"] = inside.Diagram
	do("deeper", "set_enclosing_boundary", `{"shown":false}`)
	do(o, "move_box_into", `{"box_id":"$note","into_box_id":"$billing"}`)
	do(o, "change_box_kind", `{"box_id":"$billing","kind":"box"}`)
	shop(ada)
	do(o, "gather_workspaces", `{"workspaces":["Shop"]}`)
	writes(ada, newest(ada, "Shop"), drawnBox("Warehouse", 800))
	do(o, "update_from_sources", `{}`)

	// UML.
	do(o, "create_interaction", `{"name":"Pay","lifeline_box_ids":["$shop","$billing"]}`, "pay=diagram", "interaction=interaction_id")
	do("pay", "add_message", `{"from":"$shop","to":"$billing","kind":"sync","text":"pay"}`, "message=id")
	do("pay", "add_message", `{"from":"$billing","to":"$shop","kind":"reply","text":"paid"}`)
	do("pay", "edit_message", `{"message_id":"$message","text":"pay()"}`)
	do("pay", "add_fragment", `{"operator":"opt","operands":[{"guard":"rich","message_ids":["$message"]}]}`, "fragment=id")
	do("pay", "edit_fragment", `{"fragment_id":"$fragment","operator":"loop"}`)
	do("pay", "delete_fragment", `{"fragment_id":"$fragment"}`)
	do("pay", "move_message", `{"message_id":"$message","position":2}`)
	do("pay", "delete_message", `{"message_id":"$message"}`)
	do("pay", "create_view", `{"name":"Times","interaction_id":"$interaction","notation":"umlTiming"}`, "times=diagram")
	do("times", "add_state_change", `{"lifeline_id":"$shop","at":5,"state":"busy"}`, "state=id")
	do("times", "edit_state_change", `{"state_change_id":"$state","state":"idle"}`)
	do("times", "add_time_constraint", `{"lifeline_id":"$shop","from":0,"to":5,"text":"5 s"}`, "constraint=id")
	do("times", "delete_time_constraint", `{"constraint_id":"$constraint"}`)
	do("times", "set_timeline", `{"lifeline_id":"$shop","style":"value"}`)
	do("times", "delete_state_change", `{"state_change_id":"$state"}`)
	do(o, "add_box", `{"name":"Order","uml":{"metaclass":"Class"}}`, "class=id")
	do(o, "define_stereotype", `{"profile":"Data","name":"table","extends":["Class"]}`)
	do(o, "apply_stereotype", `{"box_id":"$class","stereotype":"table"}`)
	do(o, "add_constraint", `{"box_id":"$class","specification":"inv: true"}`, "ocl=id")
	do(o, "edit_constraint", `{"constraint_id":"$ocl","name":"always"}`)
	do(o, "delete_constraint", `{"constraint_id":"$ocl"}`)
	do(o, "add_box", `{"name":"Clerk","uml":{"metaclass":"Actor"}}`, "clerk=id")
	do(o, "ignore_hint", `{"rule":"uml.actor-association","box_id":"$clerk"}`)
	do(o, "switch_hints", `{"rule_set":"uml","on":false}`)
	do(o, "add_box", `{"name":"Engine","uml":{"metaclass":"Component"}}`, "engine=id")
	do(o, "add_port", `{"box_id":"$engine","name":"p"}`)
	do(o, "add_box", `{"name":"Running","uml":{"metaclass":"State"}}`, "running=id")
	a.does("open_view", obj{"diagram": kept[o], "inside_box_id": kept["running"]}, &inside)
	kept["states"] = inside.Diagram
	do("states", "add_box", `{"name":"Fetching","uml":{"metaclass":"State"}}`, "fetching=id")
	do(o, "add_region", `{"box_id":"$running","name":"Net","box_ids":["$fetching"]}`)
	do(o, "delete_relationships", `{"relationship_ids":["$line"]}`)
	do(o, "delete_boxes", `{"box_ids":["$class"]}`)
	do(o, "move_history", `{"action":"undo"}`)

	reading := agentOf{t, a.address, makeToken(ada, "Reads").Token}.offered()
	for _, tool := range []string{"ignore_hint", "switch_hints"} {
		if slices.Contains(reading, tool) {
			t.Errorf("%s changes the workspace and is offered to a token that only reads", tool)
		}
	}
	for _, tool := range a.offered() {
		if !asked[tool] && !slices.Contains(reading, tool) {
			t.Errorf("%s is offered and was not asked", tool)
		}
	}
	// All of it is the person's, by an agent.
	for _, one := range logOf(ada, id) {
		if one.By != idOf(t, ada) || one.Entry.Type == "change" && one.Entry.By != "agent" {
			t.Fatalf("%+v", one)
		}
	}
}
