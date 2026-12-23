package api_test

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/mafigit/drillgram/apps/server/internal/config"
)

// builtApp is a folder as the web app's build leaves it.
func builtApp(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	for name, text := range map[string]string{
		"index.html":           "<!doctype html><title>Drillgram</title>",
		"sw.js":                "// the service worker",
		"assets/index-abc.js":  "console.log('app')",
		"tech-icons/go.svg":    "<svg/>",
		"manifest.webmanifest": "{}",
	} {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func TestTheServerServesTheWebApp(t *testing.T) {
	dir := builtApp(t)
	s := start(t, func(cfg *config.Config) { cfg.WebDir = dir })
	c := s.client()

	page := c.get("/").is(http.StatusOK)
	if !strings.Contains(page.body, "<title>Drillgram</title>") || !strings.HasPrefix(page.header.Get("Content-Type"), "text/html") {
		t.Fatalf("the start page is %q (%s)", page.body, page.header.Get("Content-Type"))
	}
	if script := c.get("/assets/index-abc.js").is(http.StatusOK); script.body != "console.log('app')" {
		t.Fatalf("the script is %q", script.body)
	}

	// An address of the app itself (a diagram, the sign-in page) is the app: it reads the address.
	for _, path := range []string{"/view/inside-WebShop", "/login", "/login?error=No+account", "/w/1f0e/view/x.y"} {
		if got := c.get(path).is(http.StatusOK); !strings.Contains(got.body, "<title>Drillgram</title>") {
			t.Fatalf("%s gives %q", path, got.body)
		}
	}
	// A file that is not there is not the app: a script must not get a page.
	c.get("/assets/gone.js").is(http.StatusNotFound)
	c.get("/tech-icons/none.svg").is(http.StatusNotFound)
	// The API stays the API.
	if got := c.get("/api/nothing-here").is(http.StatusNotFound); got.field("error") == nil {
		t.Fatalf("the API answers %s", got.body)
	}
	c.get("/api/health").is(http.StatusOK)
	// Nothing above the folder.
	c.get("/../go.mod").is(http.StatusNotFound)
	c.get("/assets/..%2f..%2fgo.mod").is(http.StatusNotFound)
}

func TestWhatABrowserMayKeepOfTheWebApp(t *testing.T) {
	dir := builtApp(t)
	s := start(t, func(cfg *config.Config) { cfg.WebDir = dir })
	c := s.client()

	// The page and the service worker name the files of a build: a browser asks again each time.
	for _, path := range []string{"/", "/sw.js", "/view/inside-WebShop", "/manifest.webmanifest"} {
		if got := c.get(path).is(http.StatusOK).header.Get("Cache-Control"); got != "no-cache" {
			t.Errorf("%s: Cache-Control is %q", path, got)
		}
	}
	// A file of assets/ has its content in its name: it never changes.
	if got := c.get("/assets/index-abc.js").is(http.StatusOK).header.Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
		t.Errorf("an asset: Cache-Control is %q", got)
	}
}

// Which build is the current one is a matter of what the files are, never of when they were made:
// a server put back to an earlier image has older files, and a browser that holds the later ones
// must get them. Told "not changed", it would go on with a page whose assets are gone.
func TestABrowserGetsTheFilesOfAnEarlierBuildThatIsPutBack(t *testing.T) {
	later, earlier := builtApp(t), builtApp(t)
	made := time.Now().Add(-time.Hour).Truncate(time.Second)
	for path, text := range map[string]string{"index.html": "<!doctype html><title>Drillplan</title>", "sw.js": "// the earlier worker"} {
		name := filepath.Join(earlier, path)
		if err := os.WriteFile(name, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(name, made, made); err != nil {
			t.Fatal(err)
		}
	}
	now := start(t, func(cfg *config.Config) { cfg.WebDir = later })
	back := start(t, func(cfg *config.Config) { cfg.WebDir = earlier })

	for _, encoding := range []string{"", "gzip"} {
		for _, path := range []string{"/", "/sw.js", "/view/inside-WebShop"} {
			asking := func(s *server, headers map[string]string) *reply {
				c := s.client()
				c.headers["Accept-Encoding"] = encoding
				for name, value := range headers {
					c.headers[name] = value
				}
				return c.get(path)
			}
			first := asking(now, nil).is(http.StatusOK)
			tag := first.header.Get("ETag")
			if tag == "" {
				t.Fatalf("%s has no ETag", path)
			}
			// No date goes with it: an earlier server, put back, would answer by it that nothing changed.
			if date := first.header.Get("Last-Modified"); date != "" {
				t.Errorf("%s says when it was made: %s", path, date)
			}
			// The same build says "not changed", without the file.
			if again := asking(now, map[string]string{"If-None-Match": tag}).is(http.StatusNotModified); again.body != "" || again.header.Get("Cache-Control") != "no-cache" {
				t.Errorf("%s not changed: %q, Cache-Control %q", path, again.body, again.header.Get("Cache-Control"))
			}
			// The earlier build gives its own: to a browser with the tag, and to one that has only the
			// date, as an earlier server gave it.
			date := time.Now().UTC().Format(http.TimeFormat)
			for _, headers := range []map[string]string{{"If-None-Match": tag, "If-Modified-Since": date}, {"If-Modified-Since": date}} {
				if got := asking(back, headers).is(http.StatusOK); got.body == first.body || got.body == "" {
					t.Errorf("%s of the earlier build, asked with %v: %q", path, headers, got.body)
				}
			}
		}
	}
}

// A browser that says it reads gzip or Brotli gets the app's files so (the audit of 2026-12-13): the
// layout engine alone is 1 MB as it is and 326 kB in gzip, and nothing in front of the server
// need compress them. What it reads back is the file, byte for byte; the page, which no proxy keeps,
// varies by what the browser accepts.
func TestTheServerCompressesTheWebAppForABrowserThatReadsIt(t *testing.T) {
	dir := builtApp(t)
	script := strings.Repeat("export const kinds = ['person', 'softwareSystem', 'container'];\n", 400)
	engine := []byte(strings.Repeat("\x00asm\x01\x00\x00\x00 layout engine ", 2000))
	for name, body := range map[string][]byte{"assets/OpenWorkspace-abc.js": []byte(script), "assets/tidy_layout-abc.wasm": engine} {
		if err := os.WriteFile(filepath.Join(dir, name), body, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// The folder may be one the server cannot write to (a container's): nothing is written there.
	if err := os.Chmod(filepath.Join(dir, "assets"), 0o555); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(filepath.Join(dir, "assets"), 0o755) })
	s := start(t, func(cfg *config.Config) { cfg.WebDir = dir })

	for _, file := range []struct {
		path string
		body []byte
	}{{"/assets/OpenWorkspace-abc.js", []byte(script)}, {"/assets/tidy_layout-abc.wasm", engine}} {
		for encoding, read := range map[string]func(io.Reader) ([]byte, error){
			"gzip": func(r io.Reader) ([]byte, error) {
				z, err := gzip.NewReader(r)
				if err != nil {
					return nil, err
				}
				return io.ReadAll(z)
			},
			// Brotli's reader is no module of ours: the size and the header say it was compressed.
			"br": nil,
		} {
			c := s.client()
			c.headers["Accept-Encoding"] = encoding
			got := c.get(file.path).is(http.StatusOK)
			if got.header.Get("Content-Encoding") != encoding {
				t.Fatalf("%s for %s: Content-Encoding %q", file.path, encoding, got.header.Get("Content-Encoding"))
			}
			if len(got.body) >= len(file.body)/2 {
				t.Errorf("%s in %s: %d bytes of %d", file.path, encoding, len(got.body), len(file.body))
			}
			if read == nil {
				continue
			}
			if back, err := read(strings.NewReader(got.body)); err != nil || !bytes.Equal(back, file.body) {
				t.Errorf("%s in %s does not read back as the file (%v)", file.path, encoding, err)
			}
			if cache := got.header.Get("Cache-Control"); cache != "public, max-age=31536000, immutable" {
				t.Errorf("%s in %s: Cache-Control is %q", file.path, encoding, cache)
			}
		}
		// A browser that reads neither gets the file as it is.
		if plain := s.client().get(file.path).is(http.StatusOK); plain.header.Get("Content-Encoding") != "" || plain.body != string(file.body) {
			t.Errorf("%s without Accept-Encoding: %q, %d bytes", file.path, plain.header.Get("Content-Encoding"), len(plain.body))
		}
	}
	if got := s.client().get("/assets/tidy_layout-abc.wasm").header.Get("Content-Type"); got != "application/wasm" {
		t.Errorf("the engine is served as %q", got)
	}
	entries, err := os.ReadDir(filepath.Join(dir, "assets"))
	if err != nil || len(entries) != 3 {
		t.Errorf("the folder holds %d files after the requests (%v)", len(entries), err)
	}
}

func TestWithoutAWebAppTheServerIsTheAPIAlone(t *testing.T) {
	s := start(t)
	s.client().get("/").is(http.StatusNotFound)
	s.client().get("/api/health").is(http.StatusOK)
}
