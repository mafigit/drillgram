package api_test

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/mafigit/drillgram/apps/server/internal/config"
)

// J201: icons for an agent without a tab. The app's own are files of the web app's build, beside a list of
// them; custom ones are the workspace's or its space's.

const (
	goPicture    = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><path d="M0 0h2"/></svg>`
	redisPicture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M1 1h1"/></svg>`
)

// withIcons is a web app with two icons and the list of them, one of them without its picture, and beside the
// folder of the icons a picture that is none of them.
func withIcons(t *testing.T) func(*config.Config) {
	t.Helper()
	dir := builtApp(t)
	for name, text := range map[string]string{
		"tech-icons/icons.json": `[{"name":"go","title":"Go & friends","set":"brands","licence":"CC0-1.0","ratio":2},` +
			`{"name":"redis","title":"Redis","set":"brands","licence":"MIT"},{"name":"gone","title":"Gone","set":"aws","licence":"MIT"}]`,
		"tech-icons/go.svg":       goPicture,
		"tech-icons/redis.svg":    redisPicture,
		"tech-icons/unlisted.svg": redisPicture,
		"secret.svg":              redisPicture,
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return func(cfg *config.Config) { cfg.WebDir = dir }
}

func iconBox(name string, x int, icon string) obj {
	box := drawnBox(name, x)
	box["details"] = obj{"icons": []string{icon}}
	return box
}

func importedIcons(icons obj) obj {
	return obj{"type": "iconsImported", "set": obj{"prefix": "acme", "name": "Acme symbols", "licence": "Own work"}, "icons": icons}
}

func hrefOf(picture string) string {
	return `href="data:image/svg+xml;base64,` + base64.StdEncoding.EncodeToString([]byte(picture)) + `"`
}

func (a agentOf) svgOf(diagram string) string {
	a.t.Helper()
	var exported struct {
		Text string `json:"text"`
	}
	a.does("export_diagram", obj{"diagram": diagram, "format": "svg"}, &exported)
	return exported.Text
}

func TestAPictureHasTheIconsOfItsDiagramAndTheirTitles(t *testing.T) {
	s := startWithCore(t, withIcons(t))
	ada := s.user("ada@example.org")
	id := newWorkspace(ada, "Shop", "")
	writes(ada, id, importedIcons(obj{"bill": billing, "unused": shipping}), iconBox("Shop", 0, "go"), iconBox("Billing", 400, "acme:bill"), iconBox("Ledger", 800, "go"))
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}

	svg := a.svgOf("/w/" + id)
	// On the cards, and once each in the key.
	if on := strings.Count(svg, hrefOf(goPicture)); on != 3 {
		t.Errorf("the app's icon is there %d times, not on two cards and in the key: %s", on, svg)
	}
	if on := strings.Count(svg, hrefOf(billing)); on != 2 {
		t.Errorf("the workspace's icon is there %d times, not on its card and in the key", on)
	}
	if !strings.Contains(svg, "Go &amp; friends") {
		t.Error("the key does not say what the icon is called")
	}
	if strings.Count(svg, "Acme symbols") == 0 {
		t.Error("nothing says whose the custom icon is")
	}
	if strings.Contains(svg, "Redis") || strings.Contains(svg, hrefOf(redisPicture)) || strings.Contains(svg, hrefOf(shipping)) {
		t.Error("an icon that is not on the diagram is in its picture")
	}
	if said, failed := a.call("read_diagram", obj{"diagram": "/w/" + id}); failed || !strings.Contains(said, `"label":"Go \u0026 friends"`) && !strings.Contains(said, `"label":"Go & friends"`) {
		t.Errorf("the key the agent reads: %s", said)
	}
}

// Whoever writes to a log by hand can name what they like as an icon.
func TestNoFileIsReadThatIsNoIconOfTheApps(t *testing.T) {
	s := startWithCore(t, withIcons(t))
	ada := s.user("ada@example.org")
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}
	for _, name := range []string{"../secret", "unlisted", "gone", "tech-icons/redis", "/etc/passwd", "acme:bill"} {
		id := newWorkspace(ada, "Shop", "")
		writes(ada, id, iconBox("Shop", 0, name))
		if said, failed := a.call("export_diagram", obj{"diagram": "/w/" + id, "format": "svg"}); failed || strings.Contains(said, "<image") {
			t.Errorf("%s: %s", name, said)
		}
	}
}

func TestAPictureWithoutTheAppsIconsIsStillOne(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	id := newWorkspace(ada, "Shop", "")
	writes(ada, id, importedIcons(obj{"bill": billing}), iconBox("Shop", 0, "go"), iconBox("Billing", 400, "acme:bill"))
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}
	if svg := a.svgOf("/w/" + id); !strings.Contains(svg, hrefOf(billing)) || strings.Contains(svg, `href=""`) {
		t.Errorf("%s", svg)
	}
}

// A picture is in the file once for every card that shows it.
func TestAPictureThatItsIconsMakeTooLargeIsRefusedInWords(t *testing.T) {
	s := startWithCore(t, withIcons(t))
	ada := s.user("ada@example.org")
	id := newWorkspace(ada, "Shop", "")
	large := iconSVG("M0 0h1" + strings.Repeat("h1", 15_000))
	events := []obj{importedIcons(obj{"large": large})}
	for i := range 450 {
		events = append(events, iconBox("Box "+string(rune('A'+i%26))+strings.Repeat("i", i/26), i*400, "acme:large"))
	}
	writes(ada, id, events...)
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}
	words := a.refused("export_diagram", obj{"diagram": "/w/" + id, "format": "svg"})
	for _, said := range []string{"icons", "Mermaid", "D2"} {
		if !strings.Contains(words, said) {
			t.Errorf("nothing of %s: %q", said, words)
		}
	}
}

type foundIcon struct {
	Name    string `json:"name"`
	Title   string `json:"title"`
	Where   string `json:"where"`
	Set     string `json:"set"`
	Licence string `json:"licence"`
	Author  string `json:"author"`
}

func (a agentOf) icons(diagram, query string) []foundIcon {
	a.t.Helper()
	var found struct {
		Icons []foundIcon `json:"icons"`
	}
	a.does("search_icons", obj{"diagram": diagram, "query": query}, &found)
	return found.Icons
}

func (a agentOf) iconsOn(diagram, box string) []string {
	a.t.Helper()
	var read struct {
		Boxes []struct {
			ID    string   `json:"id"`
			Icons []string `json:"icons"`
		} `json:"boxes"`
	}
	a.does("read_diagram", obj{"diagram": diagram}, &read)
	for _, one := range read.Boxes {
		if one.ID == box {
			return one.Icons
		}
	}
	a.t.Fatalf("no box %s", box)
	return nil
}

func TestAnAgentPutsAnIconOfTheAppsOnABox(t *testing.T) {
	s := startWithCore(t, withIcons(t))
	ada := s.user("ada@example.org")
	id := shop(ada)
	at := "/w/" + id
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	// By its title too, with its set and licence.
	if found := a.icons(at, "friends"); len(found) != 1 || found[0] != (foundIcon{Name: "go", Title: "Go & friends", Where: "app", Set: "brands", Licence: "CC0-1.0"}) {
		t.Fatalf("%+v", found)
	}
	a.does("set_box_icons", obj{"diagram": at, "box_id": "Shop", "icons": []string{"go"}}, &struct{}{})
	if icons := a.iconsOn(at, "Shop"); len(icons) != 1 || icons[0] != "go" {
		t.Fatalf("%v", icons)
	}
	// One it made up, in whichever tool: told what is near, and nothing is changed.
	for made, near := range map[string]string{"golang": "", "radis": "The nearest are: redis.", "redis-cache": "The nearest are: redis.", "unlisted": ""} {
		for tool, args := range map[string]obj{
			"set_box_icons":   {"box_id": "Shop", "icons": []string{made}},
			"add_box":         {"name": "Cache", "icons": []string{made}},
			"change_box_kind": {"box_id": "Shop", "kind": "container", "icon": made},
		} {
			args["diagram"] = at
			words := a.refused(tool, args)
			if !strings.Contains(words, "Unknown icon") || !strings.HasSuffix(words, near) || near == "" && strings.Contains(words, "nearest") {
				t.Errorf("%s with %s: %q", tool, made, words)
			}
		}
	}
	if got := headOf(ada, id); got != 4 {
		t.Fatalf("the log went to %v", got)
	}
	a.does("move_history", obj{"diagram": at, "action": "undo"}, &struct{}{})
	if icons := a.iconsOn(at, "Shop"); len(icons) != 0 {
		t.Fatalf("not undone: %v", icons)
	}
	// Two more tools take one.
	var added struct {
		ID string `json:"id"`
	}
	a.does("add_box", obj{"diagram": at, "name": "Cache", "icons": []string{"redis"}}, &added)
	a.does("change_box_kind", obj{"diagram": at, "box_id": "Billing", "kind": "container", "icon": "redis"}, &struct{}{})
	for _, box := range []string{added.ID, "Billing"} {
		if icons := a.iconsOn(at, box); len(icons) != 1 || icons[0] != "redis" {
			t.Errorf("%s: %v", box, icons)
		}
	}
	if svg := a.svgOf(at); !strings.Contains(svg, hrefOf(redisPicture)) {
		t.Error("the picture does not show it")
	}
}

func TestAnAgentTakesAnIconFromTheLibraryOfTheSpace(t *testing.T) {
	s := startWithCore(t, withIcons(t))
	address := s.listen()
	ada, ben, _, eve, space := spaceWith(t, s)
	library := "/api/spaces/" + space + "/icons"
	ada.put(library+"/acme", acme(obj{"bill": billing, "ship": shipping})).is(http.StatusOK)
	id := newWorkspace(ada, "Shop", space)
	at := "/w/" + id
	writes(ada, id, drawnBox("Shop", 0))
	// Eve edits the workspace and is no member of its space.
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "eve@example.org", "role": "editor"}).is(http.StatusCreated)
	a, eves := agentOf{t, address, makeChangingToken(ada, "Laptop").Token}, agentOf{t, address, makeChangingToken(eve, "Laptop").Token}

	ofTheSpace := foundIcon{Name: "acme:bill", Title: "bill", Where: "space", Set: "Acme symbols", Licence: "Own work", Author: "Acme Ltd"}
	if found := a.icons(at, "acme:b"); len(found) != 1 || found[0] != ofTheSpace {
		t.Fatalf("%+v", found)
	}
	if found := (agentOf{t, address, makeToken(ben, "Laptop").Token}).icons(at, "acme:b"); len(found) != 1 {
		t.Errorf("Ben only views the space, and finds %+v", found)
	}
	if found := eves.icons(at, "acme"); len(found) != 0 {
		t.Errorf("a person who is no member of the space finds %+v", found)
	}
	none := eves.refused("set_box_icons", obj{"diagram": at, "box_id": "Shop", "icons": []string{"acme:none"}})
	if words := eves.refused("set_box_icons", obj{"diagram": at, "box_id": "Shop", "icons": []string{"acme:bill"}}); words != none || !strings.Contains(words, "Unknown icon") {
		t.Errorf("an icon she may not see is answered as %q, one that is not there as %q", words, none)
	}

	// A name of the space's that is a little wrong is told right to who may see it.
	if words := a.refused("set_box_icons", obj{"diagram": at, "box_id": "Shop", "icons": []string{"acme:bil"}}); !strings.HasSuffix(words, "The nearest are: acme:bill.") {
		t.Errorf("%q", words)
	}

	// The picture comes in with the change that shows it: one entry, one undo.
	a.does("set_box_icons", obj{"diagram": at, "box_id": "Shop", "icons": []string{"acme:bill"}}, &struct{}{})
	if got := headOf(ada, id); got != 2 {
		t.Fatalf("the log went to %v", got)
	}
	if svg := a.svgOf(at); !strings.Contains(svg, hrefOf(billing)) {
		t.Error("the picture does not show it")
	}
	// Now it is the workspace's, so Eve sees it there, and that one alone.
	ofTheWorkspace := ofTheSpace
	ofTheWorkspace.Where = "workspace"
	if found := eves.icons(at, "acme"); len(found) != 1 || found[0] != ofTheWorkspace {
		t.Errorf("%+v", found)
	}
	a.does("move_history", obj{"diagram": at, "action": "undo"}, &struct{}{})
	if icons, found := a.iconsOn(at, "Shop"), eves.icons(at, "acme"); len(icons) != 0 || len(found) != 0 {
		t.Errorf("after the undo: %v, %+v", icons, found)
	}

	// Out of the space there is no library, whoever asks.
	ada.put("/api/workspaces/"+id+"/space", obj{"space": nil}).is(http.StatusOK)
	if found := a.icons(at, "acme"); len(found) != 0 {
		t.Errorf("in no space: %+v", found)
	}
}

// What the server says of a tool that is told differently in a tab.
func TestTheIconsOfABrowserAreNotPromised(t *testing.T) {
	s := start(t)
	got := postMCP(t, s.listen(), makeToken(s.user("ada@example.org"), "Laptop").Token, nil, `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`)
	var listed struct {
		Result struct {
			Tools []struct {
				Name        string `json:"name"`
				Description string `json:"description"`
			} `json:"tools"`
		} `json:"result"`
	}
	if err := json.Unmarshal([]byte(got.body), &listed); err != nil {
		t.Fatal(err)
	}
	for _, tool := range listed.Result.Tools {
		if tool.Name == "search_icons" {
			if strings.Contains(tool.Description, "this browser's") || !strings.Contains(tool.Description, "is not among them") {
				t.Errorf("%q", tool.Description)
			}
			return
		}
	}
	t.Fatal("search_icons is not offered")
}

// An older build of the web app has no list, and a server may give out no app at all: it starts, says so, and
// what needs no icon of the app's works.
func TestAServerWithoutTheListOfIconsSaysSo(t *testing.T) {
	garbled := builtApp(t)
	if err := os.WriteFile(filepath.Join(garbled, "tech-icons/icons.json"), []byte("<!doctype html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	for what, dir := range map[string]string{"no web app": "", "a build without a list": builtApp(t), "a list that is none": garbled} {
		t.Run(what, func(t *testing.T) {
			s := startWithCore(t, func(cfg *config.Config) { cfg.WebDir = dir })
			ada := s.user("ada@example.org")
			id := shop(ada)
			at := "/w/" + id
			a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
			for tool, args := range map[string]obj{
				"search_icons": {"query": "red"}, "set_box_icons": {"box_id": "Shop", "icons": []string{"redis"}},
				"add_box": {"name": "Cache", "icons": []string{"redis"}},
			} {
				args["diagram"] = at
				if words := a.refused(tool, args); !strings.Contains(words, "no list of the app's icons") || !strings.Contains(words, "import_icons") {
					t.Errorf("%s: %q", tool, words)
				}
			}
			if got := headOf(ada, id); got != 3 {
				t.Errorf("the log went to %v", got)
			}
			a.does("import_icons", obj{"diagram": at, "set": obj{"prefix": "acme", "name": "Acme", "licence": "Own work"}, "icons": []obj{{"name": "bill", "svg": billing}}}, &struct{}{})
			a.does("set_box_icons", obj{"diagram": at, "box_id": "Shop", "icons": []string{"acme:bill"}}, &struct{}{})
			if svg := a.svgOf(at); !strings.Contains(svg, "<image") {
				t.Error("the workspace's own icon is not in the picture")
			}
		})
	}
}

// docs/icon-licences.md: an icon is passed on as it is, to a browser and in a picture.
func TestTheAppsIconsAreGivenOutUnchanged(t *testing.T) {
	s := startWithCore(t, withIcons(t))
	ada := s.user("ada@example.org")
	if got := ada.get("/tech-icons/go.svg").is(http.StatusOK); got.body != goPicture {
		t.Errorf("a browser gets %q", got.body)
	}
	id := newWorkspace(ada, "Shop", "")
	writes(ada, id, iconBox("Shop", 0, "go"))
	svg := (agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}).svgOf("/w/" + id)
	_, after, _ := strings.Cut(svg, "data:image/svg+xml;base64,")
	coded, _, _ := strings.Cut(after, `"`)
	if picture, err := base64.StdEncoding.DecodeString(coded); err != nil || string(picture) != goPicture {
		t.Errorf("the drawing holds %q, %v", picture, err)
	}
}
