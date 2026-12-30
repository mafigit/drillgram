package api

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
)

// The app's own icons, for the tools of an agent without a tab (J201): files of the web app's build, with a
// list of what each is called, its set and its licence (apps/web/tech-icons.vite.ts). They are given out as
// they are and never changed (docs/icon-licences.md), and nothing is asked of another site.

type techIcons struct {
	// dir is their folder; "" where the server gives out no web app.
	dir   string
	known func() iconList
}

// iconList is the list, read once: a build does not change while its server runs.
type iconList struct {
	// list is what the build says of them, as the core takes it; nil without a list.
	list json.RawMessage
	// titles are the icons' titles by their names, in JSON; nil without a list.
	titles json.RawMessage
	names  map[string]bool
}

func newTechIcons(webDir string) *techIcons {
	icons := &techIcons{}
	if webDir != "" {
		icons.dir = filepath.Join(webDir, "tech-icons")
	}
	icons.known = sync.OnceValue(icons.read)
	return icons
}

func (t *techIcons) read() iconList {
	if t.dir == "" {
		return iconList{}
	}
	list, err := os.ReadFile(filepath.Join(t.dir, "icons.json"))
	var icons []struct {
		Name  string `json:"name"`
		Title string `json:"title"`
	}
	if err == nil {
		err = json.Unmarshal(list, &icons)
	}
	if err != nil {
		slog.Warn("the web app has no list of its icons, so agents without a tab go without them", "error", err)
		return iconList{}
	}
	known, titles := iconList{list: list, names: make(map[string]bool, len(icons))}, make(map[string]string, len(icons))
	for _, icon := range icons {
		known.names[icon.Name] = true
		titles[icon.Name] = icon.Title
	}
	known.titles, _ = json.Marshal(titles) // Texts by texts.
	return known
}

// urls are the pictures of the icons named, as `data:` URLs. What is none of the app's, or has no file, is
// left out: a name comes from a log, and only one of the list is looked for in the folder.
func (t *techIcons) urls(names []string) map[string]string {
	urls := map[string]string{}
	for _, name := range names {
		if !t.known().names[name] {
			continue
		}
		picture, err := os.ReadFile(filepath.Join(t.dir, name+".svg"))
		if err != nil {
			if !errors.Is(err, fs.ErrNotExist) {
				slog.Warn("an icon could not be read", "icon", name, "error", err)
			}
			continue
		}
		urls[name] = "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString(picture)
	}
	return urls
}
