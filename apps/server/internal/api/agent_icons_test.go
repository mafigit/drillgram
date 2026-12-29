package api_test

import (
	"encoding/base64"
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
