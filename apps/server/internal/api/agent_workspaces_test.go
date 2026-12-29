package api_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/mafigit/drillgram/apps/server/internal/config"
)

// J201: how an agent without a tab finds the diagram a person means: by the workspace's name, its id
// or a pasted link. Of two that fit it opens none.

// agentOf is an agent with an access token of a person's.
type agentOf struct {
	t       *testing.T
	address string
	token   string
}

// call runs a tool and gives its text, and whether it is an error.
func (a agentOf) call(tool string, args obj) (string, bool) {
	a.t.Helper()
	return toolText(a.t, postMCP(a.t, a.address, a.token, nil, callTool(tool, encode(a.t, args))))
}

// does runs a tool that works, and reads its answer.
func (a agentOf) does(tool string, args obj, into any) {
	a.t.Helper()
	text, failed := a.call(tool, args)
	if failed || json.Unmarshal([]byte(text), into) != nil {
		a.t.Fatalf("%s %v: %s", tool, args, text)
	}
}

// refused runs a tool that is refused, and gives the words.
func (a agentOf) refused(tool string, args obj) string {
	a.t.Helper()
	text, failed := a.call(tool, args)
	if !failed {
		a.t.Fatalf("%s %v was not refused: %s", tool, args, text)
	}
	return text
}

type foundWorkspace struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Space     string `json:"space"`
	Role      string `json:"role"`
	Owner     string `json:"owner"`
	ChangedAt string `json:"changed_at"`
	Diagram   string `json:"diagram"`
}

type openedWorkspace struct {
	Diagram   string         `json:"diagram"`
	Workspace foundWorkspace `json:"workspace"`
	ViewID    string         `json:"view_id"`
}

func (a agentOf) finds(args obj) []foundWorkspace {
	a.t.Helper()
	var found struct {
		Workspaces []foundWorkspace `json:"workspaces"`
	}
	a.does("list_workspaces", args, &found)
	return found.Workspaces
}

func namesOf(found []foundWorkspace) string {
	names := []string{}
	for _, one := range found {
		names = append(names, one.Name)
	}
	return strings.Join(names, ", ")
}

func newWorkspace(c *client, name, space string) string {
	c.s.t.Helper()
	return c.post("/api/workspaces", obj{"name": name, "space": space}).is(http.StatusCreated).field("id").(string)
}

func TestAnAgentWithATokenIsOfferedWhatTheServerDoes(t *testing.T) {
	s := start(t)
	address := s.listen()
	made := makeToken(s.user("ada@example.org"), "Laptop")
	var listed struct {
		Result struct {
			Tools []struct {
				Name        string `json:"name"`
				Description string `json:"description"`
				Annotations struct {
					ReadOnlyHint bool `json:"readOnlyHint"`
				} `json:"annotations"`
			} `json:"tools"`
		} `json:"result"`
	}
	got := postMCP(t, address, made.Token, nil, `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`)
	if err := json.Unmarshal([]byte(got.body), &listed); err != nil {
		t.Fatal(err)
	}
	names := map[string]bool{}
	for _, tool := range listed.Result.Tools {
		names[tool.Name] = true
		if !tool.Annotations.ReadOnlyHint || tool.Description == "" {
			t.Errorf("%+v", tool)
		}
	}
	if !names["list_workspaces"] || !names["open_workspace"] || names["add_box"] {
		t.Fatalf("the tools are %v", names)
	}
	// One that is not offered is refused in words; one that there is nowhere is not there.
	got = postMCP(t, address, made.Token, nil, callTool("add_box", `{"name":"Shop"}`))
	if !strings.Contains(got.body, "This access token only reads.") || !strings.Contains(got.body, `"isError":true`) {
		t.Fatalf("%s", got.body)
	}
	got = postMCP(t, address, made.Token, nil, callTool("add_boat", `{"name":"Shop"}`))
	if !strings.Contains(got.body, "Tool add_boat not found") {
		t.Fatalf("%s", got.body)
	}
	// And a tab has no such tools.
	tab := share(t, s.user("ben@example.org"), address)
	got = postMCP(t, address, tab.token, nil, callTool("list_workspaces", `{}`))
	if !strings.Contains(got.body, "Tool list_workspaces not found") {
		t.Fatalf("%s", got.body)
	}
}

func TestAnAgentListsTheWorkspacesOfItsPersonAlone(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	a := agentOf{t, address, makeToken(ada, "Laptop").Token}

	space := ben.post("/api/spaces", obj{"name": "Team"}).is(http.StatusCreated).field("id").(string)
	newWorkspace(ben, "Ben's own", "")
	shop := newWorkspace(ben, "Shop", space)
	if got := namesOf(a.finds(obj{})); got != "My workspace" {
		t.Fatalf("Ada's agent sees %q", got)
	}
	ben.post("/api/spaces/"+space+"/members", obj{"email": "ada@example.org", "role": "viewer"}).is(http.StatusCreated)
	newWorkspace(ada, "50% off_er", "")

	// The one that changed last comes first.
	ben.post("/api/workspaces/"+shop+"/log", obj{"after": 0, "entries": []obj{{"id": "one", "type": "change"}}}).is(http.StatusOK)
	found := a.finds(obj{})
	if got := namesOf(found); got != "Shop, 50% off_er, My workspace" {
		t.Fatalf("Ada's agent sees %q", got)
	}
	if one := found[0]; one.ID != shop || one.Space != "Team" || one.Role != "viewer" || one.Owner != "ben" || one.ChangedAt == "" || one.Diagram != "/w/"+shop {
		t.Fatalf("Shop is %+v", one)
	}
	// Part of a name, in any case, each sign as it is.
	for query, want := range map[string]string{"SHO": "Shop", "%": "50% off_er", "_": "50% off_er", "nothing": "", " my work ": "My workspace"} {
		if got := namesOf(a.finds(obj{"query": query})); got != want {
			t.Errorf("%q finds %q, want %q", query, got, want)
		}
	}
	if got := a.finds(obj{"limit": 1}); len(got) != 1 {
		t.Fatalf("one asked for, %d there", len(got))
	}
	a.refused("list_workspaces", obj{"limit": 0})
	a.refused("list_workspaces", obj{"query": 7})

	// Out of the space, it is not there.
	var me struct {
		ID string `json:"id"`
	}
	ada.get("/api/me").into(&me)
	ben.delete("/api/spaces/" + space + "/members/" + me.ID).is(http.StatusNoContent)
	if got := namesOf(a.finds(obj{})); got != "50% off_er, My workspace" {
		t.Fatalf("Ada's agent still sees %q", got)
	}
	a.refused("open_workspace", obj{"workspace": shop})
}

func TestAnAgentOpensTheWorkspaceThatIsMeant(t *testing.T) {
	s := start(t, func(cfg *config.Config) { cfg.PublicURL = "https://drillgram.example.org" })
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	a := agentOf{t, address, makeToken(ada, "Laptop").Token}
	space := ada.post("/api/spaces", obj{"name": "Team"}).is(http.StatusCreated).field("id").(string)
	shop := newWorkspace(ada, "Shop", "")
	newWorkspace(ada, "Shop of last year", "")
	first, second := newWorkspace(ada, "Payments", ""), newWorkspace(ada, "payments", space)
	bens := newWorkspace(ben, "Secret plans", "")

	for said, want := range map[string]string{
		shop:                  "/w/" + shop,
		strings.ToUpper(shop): "/w/" + shop,
		"Shop":                "/w/" + shop, // Its whole name, before one that only begins so.
		" shop ":              "/w/" + shop,
		"https://drillgram.example.org/w/" + shop:                              "/w/" + shop,
		"https://drillgram.example.org/w/" + shop + "/view/view%201?x=1#there": "/w/" + shop + "/view/view%201",
		"/w/" + shop + "/view/landscape":                                       "/w/" + shop + "/view/landscape",
		"https://drillgram.example.org/w/" + shop + "/view/a%2Fb":              "/w/" + shop + "/view/a%2Fb",
	} {
		var opened openedWorkspace
		a.does("open_workspace", obj{"workspace": said}, &opened)
		if opened.Diagram != want || opened.Workspace.ID != shop || opened.Workspace.Name != "Shop" {
			t.Errorf("%q opened %+v, want %s", said, opened, want)
		}
	}
	var opened openedWorkspace
	a.does("open_workspace", obj{"workspace": "last YEAR"}, &opened)
	if opened.Workspace.Name != "Shop of last year" || opened.ViewID != "landscape" {
		t.Fatalf("%+v", opened)
	}

	// Two fit: none is opened, and both are named with what tells them apart.
	words := a.refused("open_workspace", obj{"workspace": "Payments"})
	for _, part := range []string{first, second, "Team"} {
		if !strings.Contains(words, part) {
			t.Errorf("%q does not name %s", words, part)
		}
	}

	// Somebody else's is as one that is not there, by its id and by its link.
	nowhere := "00000000-0000-4000-8000-000000000000"
	for _, form := range []string{"%s", "/w/%s", "https://drillgram.example.org/w/%s"} {
		theirs := a.refused("open_workspace", obj{"workspace": strings.Replace(form, "%s", bens, 1)})
		none := a.refused("open_workspace", obj{"workspace": strings.Replace(form, "%s", nowhere, 1)})
		if theirs != none {
			t.Errorf("somebody else's: %q, none: %q", theirs, none)
		}
	}
	a.refused("open_workspace", obj{"workspace": "Secret plans"})

	// A link of another server, or of another page, leads to no workspace here.
	if words := a.refused("open_workspace", obj{"workspace": "https://elsewhere.example.org/w/" + shop}); !strings.Contains(words, "another") {
		t.Errorf("%q", words)
	}
	a.refused("open_workspace", obj{"workspace": "https://drillgram.example.org/s/room"})
	a.refused("open_workspace", obj{"workspace": "  "})
	a.refused("open_workspace", obj{})
}

// The protocol is the same whichever way an agent comes in: the cases a tab's agent is held to, but for
// those that call the tab or list its tools.
func TestAnAgentWithATokenIsAnsweredInTheSameProtocol(t *testing.T) {
	s := start(t)
	address := s.listen()
	made := makeToken(s.user("ada@example.org"), "Laptop")
	var cases struct {
		Cases []mcpCase `json:"cases"`
	}
	fixture(t, "mcp.json", &cases)
	played := 0
	for _, c := range cases.Cases {
		if len(c.Calls) > 0 || strings.Contains(string(c.Response.Body), "$catalogue") {
			continue
		}
		played++
		t.Run(c.Name, func(t *testing.T) {
			body := string(c.Request.Body)
			if c.Request.Text != nil {
				body = *c.Request.Text
			}
			got := must(t)(tryMCP(address, c.Request.Method, made.Token, c.Request.Headers, body, c.Response.Stream, c.Response.First != nil))
			if got.status != c.Response.Status {
				t.Fatalf("status %d, want %d: %s", got.status, c.Response.Status, got.body)
			}
			for name, value := range c.Response.Headers {
				if got.header.Get(name) != value {
					t.Errorf("%s is %q, want %q", name, got.header.Get(name), value)
				}
			}
			switch {
			case c.Response.First != nil:
				if got.body != *c.Response.First {
					t.Errorf("the first event is %q, want %q", got.body, *c.Response.First)
				}
			case c.Response.Text != nil:
				if got.body != *c.Response.Text {
					t.Errorf("the answer is %q, want %q", got.body, *c.Response.Text)
				}
			case c.Response.Body != nil:
				if !sameJSON(decode(t, string(c.Response.Body)), decode(t, got.body), c.Response.Partial) {
					t.Errorf("the answer is %s, want %s", got.body, c.Response.Body)
				}
			}
		})
	}
	if played < 30 {
		t.Fatalf("only %d cases are for both", played)
	}
}
