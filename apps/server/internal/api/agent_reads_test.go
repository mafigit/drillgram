package api_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/core"
)

// J201: an agent without a tab reads the diagrams of its person. The tools are run by the core on the
// log as it is stored.

// startWithCore starts a server whose first call does not wait for the core to be compiled: that takes
// seconds, and half a minute with -race, which is longer than a test's client waits.
func startWithCore(t *testing.T, change ...func(*config.Config)) *server {
	t.Helper()
	if err := core.Prepare(); err != nil {
		t.Fatal(err)
	}
	return start(t, change...)
}

// writes appends changes to the end of a workspace's log, as the app does.
func writes(c *client, workspace string, events ...obj) {
	c.s.t.Helper()
	var log struct {
		Head int64 `json:"head"`
	}
	c.get("/api/workspaces/" + workspace + "/log").is(http.StatusOK).into(&log)
	entries := []obj{}
	for i, event := range events {
		entries = append(entries, obj{"id": fmt.Sprintf("%s-%d", workspace, log.Head+int64(i)), "type": "change", "at": "2026-12-29T10:00:00.000Z", "event": event})
	}
	c.post("/api/workspaces/"+workspace+"/log", obj{"after": log.Head, "entries": entries}).is(http.StatusOK)
}

func drawnBox(name string, x int) obj {
	return obj{"type": "objectAdded", "view": "landscape", "kind": "softwareSystem", "name": name, "at": obj{"x": x, "y": 0}}
}

// The core knows how large a diagram may be for that (lines_laid.rs); that the lines are the app's is the journey's (J201).
func TestAPictureSaysWhenItsLinesAreNotLaidAroundTheBoxes(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}
	picture := func(boxes int) (string, string) {
		id := newWorkspace(ada, "Lines", "")
		var events []obj
		for i := range boxes {
			events = append(events, drawnBox(fmt.Sprintf("Box%d", i), i%4*400))
			events[i]["at"] = obj{"x": i % 4 * 400, "y": i / 4 * 300}
		}
		for i := range boxes {
			for k := range boxes {
				if i != k {
					events = append(events, obj{"type": "connected", "view": "landscape", "from": fmt.Sprintf("Box%d", i), "to": fmt.Sprintf("Box%d", k)})
				}
			}
		}
		writes(ada, id, events...)
		var exported struct {
			Text string `json:"text"`
			Note string `json:"note"`
		}
		a.does("export_diagram", obj{"diagram": "/w/" + id, "format": "svg"}, &exported)
		return exported.Text, exported.Note
	}
	if svg, note := picture(3); note != "" || !strings.Contains(svg, "Box2") {
		t.Errorf("a small one: %q %s", note, svg)
	}
	if svg, note := picture(12); !strings.Contains(note, "too large to lay its lines") || !strings.Contains(note, "12 boxes and names of frames, 132 lines") || !strings.Contains(svg, "Box11") {
		t.Errorf("a large one: %q", note)
	}
}

// shop is a workspace with the boxes Shop and Billing and a line from one to the other.
func shop(c *client) string {
	id := newWorkspace(c, "Shop", "")
	writes(c, id, drawnBox("Shop", 0), drawnBox("Billing", 400),
		obj{"type": "connected", "view": "landscape", "from": "Shop", "to": "Billing", "label": "Bills with"})
	return id
}

func headOf(c *client, workspace string) float64 {
	return c.get("/api/workspaces/" + workspace).is(http.StatusOK).field("head").(float64)
}

func TestAnAgentReadsTheDiagramWithoutATab(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	id := shop(ada)
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}
	var opened openedWorkspace
	a.does("open_workspace", obj{"workspace": "Shop"}, &opened)

	var read struct {
		Title    string `json:"title"`
		Elements []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"elements"`
		Relationships []struct {
			Label string `json:"label"`
		} `json:"relationships"`
	}
	a.does("read_diagram", obj{"diagram": opened.Diagram}, &read)
	if read.Title != "Overview" || len(read.Elements) != 2 || read.Elements[0].Name != "Shop" || read.Elements[1].Name != "Billing" {
		t.Fatalf("%+v", read)
	}

	// Drilled into a box, the next call is told where that is.
	var inside struct {
		View struct {
			ID    string `json:"id"`
			Scope string `json:"scope"`
		} `json:"view"`
		Diagram string `json:"diagram"`
	}
	a.does("open_view", obj{"diagram": opened.Diagram, "inside_box_id": "Shop"}, &inside)
	if inside.View.Scope != "Shop" || !strings.HasPrefix(inside.Diagram, "/w/"+id+"/view/") {
		t.Fatalf("%+v", inside)
	}
	var there struct {
		View struct {
			ID string `json:"id"`
		} `json:"view"`
	}
	a.does("read_diagram", obj{"diagram": inside.Diagram}, &there)
	if there.View.ID != inside.View.ID {
		t.Fatalf("reads %q, opened %q", there.View.ID, inside.View.ID)
	}

	// Who changed something is the server's word, not what the entry says of itself.
	var history struct {
		Entries []struct {
			By   string `json:"by"`
			Text string `json:"text"`
		} `json:"entries"`
	}
	a.does("read_history", obj{"diagram": opened.Diagram}, &history)
	if len(history.Entries) != 3 || history.Entries[0].By != "ada" {
		t.Fatalf("%+v", history)
	}

	// What somebody changes meanwhile is there at the next call.
	writes(ada, id, drawnBox("Mailer", 800))
	a.does("read_diagram", obj{"diagram": opened.Diagram}, &read)
	if len(read.Elements) != 3 {
		t.Fatalf("%+v", read)
	}
}

func TestEveryReadingToolRunsOnTheServer(t *testing.T) {
	s := startWithCore(t, withIcons(t))
	ada := s.user("ada@example.org")
	id := shop(ada)
	address := s.listen()
	a := agentOf{t, address, makeToken(ada, "Laptop").Token}
	before := headOf(ada, id)
	calls := map[string]obj{
		"read_diagram": {}, "read_workspace": {}, "read_model_graph": {}, "find_usages": {"box_id": "Shop"},
		"read_dependency_matrix": {}, "read_requirements": {}, "open_view": {"view_id": "landscape"},
		"where_box_lands": {"box_id": "Shop", "x": 10, "y": 300}, "export_diagram": {"format": "svg"},
		"read_comments": {}, "list_decisions": {}, "check_diagram": {}, "read_history": {}, "check_constraints": {},
		"search_icons": {"query": "red"},
	}
	for tool, args := range calls {
		args["diagram"] = "/w/" + id
		if text, failed := a.call(tool, args); failed {
			t.Errorf("%s: %s", tool, text)
		}
	}
	// These two are asked for what is not there, which they say in the core's words.
	for tool, args := range map[string]obj{"read_decision": {"number": 1}, "compare_with_compose": {"box_id": "Shop", "text": "no: compose"}} {
		args["diagram"] = "/w/" + id
		if text := a.refused(tool, args); strings.Contains(text, "could not run") {
			t.Errorf("%s: %s", tool, text)
		}
		calls[tool] = args
	}
	for _, format := range []string{"mermaid", "d2", "markdown", "sysml", "xmi"} {
		if text, failed := a.call("export_diagram", obj{"diagram": "/w/" + id, "format": format}); failed || !strings.Contains(text, "Billing") {
			t.Errorf("%s: %s", format, text)
		}
	}
	if after := headOf(ada, id); after != before {
		t.Fatalf("reading wrote to the log: %v, before %v", after, before)
	}

	// All that is offered was asked, and says that it needs the diagram.
	got := postMCP(t, address, a.token, nil, `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`)
	if strings.Contains(got.body, "PNG") || strings.Contains(got.body, `"png"`) {
		t.Error("a picture is offered that the server cannot make")
	}
	var listed struct {
		Result struct {
			Tools []struct {
				Name        string `json:"name"`
				InputSchema struct {
					Properties map[string]json.RawMessage `json:"properties"`
					Required   []string                   `json:"required"`
				} `json:"inputSchema"`
			} `json:"tools"`
		} `json:"result"`
	}
	if err := json.Unmarshal([]byte(got.body), &listed); err != nil {
		t.Fatal(err)
	}
	if len(listed.Result.Tools) != len(calls)+2 {
		t.Errorf("%d tools are offered, %d were asked", len(listed.Result.Tools), len(calls)+2)
	}
	for _, tool := range listed.Result.Tools {
		if tool.Name == "list_workspaces" || tool.Name == "open_workspace" {
			continue
		}
		if _, asked := calls[tool.Name]; !asked {
			t.Errorf("%s is offered and was not asked", tool.Name)
		}
		if tool.InputSchema.Properties["diagram"] == nil || !strings.Contains(strings.Join(tool.InputSchema.Required, " "), "diagram") {
			t.Errorf("%s does not say that it needs the diagram", tool.Name)
		}
	}
}

func TestAToolIsToldWhichDiagramAndHeldToWhatItsPersonMaySee(t *testing.T) {
	s := startWithCore(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	id, bens := shop(ada), shop(ben)
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}

	for _, args := range []obj{{}, {"diagram": 7}, {"diagram": ""}, {"diagram": "Shop"}} {
		if words := a.refused("read_diagram", args); !strings.Contains(words, "open_workspace") {
			t.Errorf("%v: %q", args, words)
		}
	}
	if words := a.refused("read_diagram", obj{"diagram": "/w/" + id + "/view/gone"}); !strings.Contains(words, "not in this workspace") {
		t.Errorf("a view that is not there: %q", words)
	}
	none := a.refused("read_diagram", obj{"diagram": "/w/00000000-0000-4000-8000-000000000000"})
	if words := a.refused("read_diagram", obj{"diagram": "/w/" + bens}); words != none {
		t.Errorf("somebody else's: %q, none: %q", words, none)
	}

	// Let in, then out again: the next call counts.
	ben.post("/api/workspaces/"+bens+"/members", obj{"email": "ada@example.org", "role": "viewer"}).is(http.StatusCreated)
	if text, failed := a.call("read_diagram", obj{"diagram": "/w/" + bens}); failed {
		t.Fatal(text)
	}
	var me struct {
		ID string `json:"id"`
	}
	ada.get("/api/me").into(&me)
	ben.delete("/api/workspaces/" + bens + "/members/" + me.ID).is(http.StatusNoContent)
	if words := a.refused("read_diagram", obj{"diagram": "/w/" + bens}); words != none {
		t.Errorf("out again: %q", words)
	}
}

// Opening a node of an interaction overview makes its sequence diagram the first time: a change, which
// an agent that only reads does not make.
func TestAnAgentThatOnlyReadsChangesNothingByOpening(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	id := newWorkspace(ada, "Overview of interactions", "")
	writes(ada, id, obj{"type": "objectAdded", "view": "landscape", "kind": "box", "name": "Checkout",
		"details": obj{"uml": obj{"metaclass": "InteractionUse"}}, "at": obj{"x": 0, "y": 0}})
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}
	before := headOf(ada, id)
	if words := a.refused("open_view", obj{"diagram": "/w/" + id, "inside_box_id": "Checkout"}); !strings.Contains(words, "only reads") {
		t.Fatalf("%q", words)
	}
	if after := headOf(ada, id); after != before {
		t.Fatalf("the log went from %v to %v", before, after)
	}
}

func TestWhatTheServerCannotDoIsSaidInWords(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	id := newWorkspace(ada, "Names", "")
	writes(ada, id, drawnBox("支払い", 0))
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}
	if text, failed := a.call("read_diagram", obj{"diagram": "/w/" + id}); failed || !strings.Contains(text, "支払い") {
		t.Fatalf("%s", text)
	}
	for _, format := range []string{"svg", "png"} {
		if words := a.refused("export_diagram", obj{"diagram": "/w/" + id, "format": format}); !strings.Contains(words, "browser") {
			t.Errorf("%s: %q", format, words)
		}
	}

	// As in the app: a kind of change that this version does not know is passed over, and a log with a
	// change it knows and cannot take is not read in part.
	writes(ada, id, obj{"type": "somethingOfALaterVersion"})
	if text, failed := a.call("read_diagram", obj{"diagram": "/w/" + id}); failed || !strings.Contains(text, "支払い") {
		t.Fatalf("%s", text)
	}
	writes(ada, id, obj{"type": "diagramImported", "view": "landscape", "diagram": obj{"title": 7}})
	if words := a.refused("read_diagram", obj{"diagram": "/w/" + id}); !strings.Contains(words, "later version") {
		t.Errorf("%q", words)
	}
}

func TestACallOfAnAgentIsHeldToItsTimeAndSize(t *testing.T) {
	limits := config.Default().AgentWork
	s := startWithCore(t, func(cfg *config.Config) { cfg.AgentWork.LogBytes = 2000 })
	ada := s.user("ada@example.org")
	id := shop(ada)
	address := s.listen()
	a := agentOf{t, address, makeToken(ada, "Laptop").Token}
	if text, failed := a.call("read_diagram", obj{"diagram": "/w/" + id}); failed {
		t.Fatal(text)
	}
	writes(ada, id, obj{"type": "objectAdded", "view": "landscape", "kind": "box", "name": "Big", "details": obj{"description": strings.Repeat("words ", 400)}, "at": obj{"x": 0, "y": 400}})
	if words := a.refused("read_diagram", obj{"diagram": "/w/" + id}); !strings.Contains(words, "too large") {
		t.Errorf("%q", words)
	}

	cfg := s.cfg
	cfg.AgentWork = limits
	cfg.AgentWork.Timeout = time.Millisecond
	short := startWith(t, cfg)
	a.address = short.listen()
	if words := a.refused("read_diagram", obj{"diagram": "/w/" + id}); !strings.Contains(words, "too long") {
		t.Errorf("%q", words)
	}
	// It is there for everybody else, and for the next call.
	short.client().get("/api/health").is(http.StatusOK)
	a.does("list_workspaces", obj{}, &struct{}{})
}
