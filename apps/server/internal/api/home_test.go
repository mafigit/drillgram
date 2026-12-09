package api_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"testing"
	"time"
)

// A workspace in the list of Home (J131): what the user marked on it, and who owns it.
type homeView struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Role      string  `json:"role"`
	CreatedAt string  `json:"createdAt"`
	OpenedAt  *string `json:"openedAt"`
	Starred   bool    `json:"starred"`
	Owner     string  `json:"owner"`
}

func homeList(c *client) []homeView {
	var all []homeView
	c.get("/api/workspaces").is(http.StatusOK).into(&all)
	return all
}

// One step of a scenario of testdata/home.json.
type homeStep struct {
	Make    string          `json:"make"`
	Open    string          `json:"open"`
	Star    string          `json:"star"`
	Starred json.RawMessage `json:"starred"`
	Rename  string          `json:"rename"`
	To      string          `json:"to"`
	Delete  string          `json:"delete"`
	Status  int             `json:"status"`
	List    *struct {
		Opened  []string `json:"opened"`
		Starred []string `json:"starred"`
	} `json:"list"`
}

// A workspace that is nobody's.
const missingWorkspace = "00000000-0000-0000-0000-000000000000"

// The scenarios the browser's database and a folder play too, in the app without a server.
func TestTheMarksOfHomeAreTheMarksOfTheAppWithoutAServer(t *testing.T) {
	var file struct {
		Scenarios []struct {
			Name  string     `json:"name"`
			Steps []homeStep `json:"steps"`
		} `json:"scenarios"`
	}
	fixture(t, "home.json", &file)

	for _, scenario := range file.Scenarios {
		t.Run(scenario.Name, func(t *testing.T) {
			s := start(t)
			ada := s.user("ada@example.org")
			ids := map[string]string{"missing": missingWorkspace}
			made := map[string]bool{}
			for at, step := range scenario.Steps {
				want := step.Status
				if want == 0 {
					want = http.StatusOK
				}
				switch {
				case step.Make != "":
					var view homeView
					ada.post("/api/workspaces", obj{"name": step.Make}).is(http.StatusCreated).into(&view)
					if view.OpenedAt != nil || view.Starred || view.CreatedAt == "" || view.Owner == "" {
						t.Fatalf("step %d: the new workspace is %+v", at, view)
					}
					ids[step.Make], made[view.ID] = view.ID, true
				case step.Open != "":
					got := ada.post("/api/workspaces/"+ids[step.Open]+"/opened", obj{}).is(want)
					if want == http.StatusOK {
						if when, ok := got.field("openedAt").(string); !ok || when == "" {
							t.Fatalf("step %d: opening answers %s", at, got.body)
						}
					}
				case step.Star != "":
					var sent any = obj{}
					if step.Starred != nil {
						var starred any
						if err := json.Unmarshal(step.Starred, &starred); err != nil {
							t.Fatal(err)
						}
						sent = obj{"starred": starred}
					}
					got := ada.put("/api/workspaces/"+ids[step.Star]+"/starred", sent).is(want)
					if want == http.StatusOK && fmt.Sprint(got.field("starred")) != string(step.Starred) {
						t.Fatalf("step %d: starring answers %s", at, got.body)
					}
				case step.Rename != "":
					ada.patch("/api/workspaces/"+ids[step.Rename], obj{"name": step.To}).is(http.StatusOK)
					ids[step.To] = ids[step.Rename]
				case step.Delete != "":
					ada.delete("/api/workspaces/" + ids[step.Delete]).is(http.StatusNoContent)
				default:
					var opened, starred []homeView
					for _, view := range homeList(ada) {
						if !made[view.ID] {
							continue
						}
						if view.CreatedAt == "" {
							t.Fatalf("step %d: %s has no time it was made", at, view.Name)
						}
						if view.OpenedAt != nil {
							opened = append(opened, view)
						}
						if view.Starred {
							starred = append(starred, view)
						}
					}
					sort.SliceStable(starred, func(i, j int) bool { return starred[i].Name < starred[j].Name })
					sort.SliceStable(opened, func(i, j int) bool { return openedLater(t, *opened[i].OpenedAt, *opened[j].OpenedAt) })
					if names(opened) != fmt.Sprint(step.List.Opened) || names(starred) != fmt.Sprint(step.List.Starred) {
						t.Fatalf("step %d: opened %s, starred %s; want %v, %v", at, names(opened), names(starred), step.List.Opened, step.List.Starred)
					}
				}
			}
		})
	}
}

func openedLater(t *testing.T, a, b string) bool {
	t.Helper()
	first, err := time.Parse(time.RFC3339Nano, a)
	if err != nil {
		t.Fatal(err)
	}
	second, err := time.Parse(time.RFC3339Nano, b)
	if err != nil {
		t.Fatal(err)
	}
	return first.After(second)
}

func names(views []homeView) string {
	words := make([]string, len(views))
	for i, view := range views {
		words[i] = view.Name
	}
	return fmt.Sprint(words)
}

func TestTheMarksOfAWorkspaceAreEachMembersOwn(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	hers := homeList(ada)[0]
	if hers.Owner != "ada" || hers.Role != "owner" {
		t.Fatalf("her workspace is %+v", hers)
	}

	// Nobody else opens or stars it: for them it is not there.
	ben.post("/api/workspaces/"+hers.ID+"/opened", obj{}).is(http.StatusNotFound)
	ben.put("/api/workspaces/"+hers.ID+"/starred", obj{"starred": true}).is(http.StatusNotFound)
	s.client().post("/api/workspaces/"+hers.ID+"/opened", obj{}).is(http.StatusUnauthorized)
	ada.post("/api/workspaces/not-an-id/opened", obj{}).is(http.StatusNotFound)

	// Shared with him, it is his to open and star too, and what he does is his alone.
	ada.post("/api/workspaces/"+hers.ID+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	ben.post("/api/workspaces/"+hers.ID+"/opened", obj{}).is(http.StatusOK)
	ben.put("/api/workspaces/"+hers.ID+"/starred", obj{"starred": true}).is(http.StatusOK)
	if mine := homeList(ada)[0]; mine.OpenedAt != nil || mine.Starred {
		t.Fatalf("Ada's marks changed with Ben's: %+v", mine)
	}
	var shared homeView
	for _, view := range homeList(ben) {
		if view.ID == hers.ID {
			shared = view
		}
	}
	if shared.OpenedAt == nil || !shared.Starred || shared.Owner != "ada" || shared.Role != "viewer" {
		t.Fatalf("Ben sees %+v", shared)
	}
	// One workspace, starred by him: the same on its own address.
	var one homeView
	ben.get("/api/workspaces/" + hers.ID).is(http.StatusOK).into(&one)
	if !one.Starred || one.Owner != "ada" {
		t.Fatalf("on its own address Ben sees %+v", one)
	}

	// Out of the workspace, his marks go with him: shared again, it starts unmarked.
	var benIs userView
	ben.get("/api/me").into(&benIs)
	ada.delete("/api/workspaces/" + hers.ID + "/members/" + benIs.ID).is(http.StatusNoContent)
	ada.post("/api/workspaces/"+hers.ID+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	for _, view := range homeList(ben) {
		if view.ID == hers.ID && (view.OpenedAt != nil || view.Starred) {
			t.Fatalf("Ben's marks outlived his leaving: %+v", view)
		}
	}
}
