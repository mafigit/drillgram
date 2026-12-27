package api_test

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
)

// How much a request may carry: a change of a log as much as the app makes of one, everything
// else 4 MB, and nobody who may not write has the server read a large body.

const (
	// What the app sends at most (LARGEST_CHANGE, apps/web/src/lib/largeChange.ts).
	largestChange = 16_000_000
	// What Fiber takes of a request when it is told nothing.
	usual = 4 << 20
)

// heavy is a change of a log that weighs about so many bytes, in letters of two bytes each.
func heavy(id string, bytes int) obj {
	return obj{"id": id, "type": "change", "at": "2026-01-01T09:00:00.000Z", "event": obj{"type": "objectAdded", "name": strings.Repeat("é", bytes/2)}}
}

func TestALogTakesAChangeAsLargeAsTheAppMakesOne(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	id := workspaces(ada)[0].ID
	path := "/api/workspaces/" + id + "/log"

	ada.post(path, obj{"after": 0, "entries": []obj{heavy("a", largestChange)}}).is(http.StatusOK)
	// An editor who does not own the workspace too.
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	ben.post(path, obj{"after": 1, "entries": []obj{heavy("b", 5_000_000), heavy("c", 5_000_000)}}).is(http.StatusOK)

	var log struct {
		Head    int64 `json:"head"`
		Entries []struct {
			Entry struct {
				ID    string `json:"id"`
				Event struct {
					Name string `json:"name"`
				} `json:"event"`
			} `json:"entry"`
		} `json:"entries"`
	}
	ada.get(path).is(http.StatusOK).into(&log)
	if log.Head != 3 || len(log.Entries) != 3 {
		t.Fatalf("the log has %d entries up to %d", len(log.Entries), log.Head)
	}
	for i, want := range []int{largestChange, 5_000_000, 5_000_000} {
		if got := log.Entries[i].Entry.Event.Name; got != strings.Repeat("é", want/2) {
			t.Fatalf("entry %d came back otherwise: %d bytes, want %d", i, len(got), want)
		}
	}
}

func TestALogRefusesAChangeThatIsLargerInWords(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")
	path := "/api/workspaces/" + workspaces(ada)[0].ID + "/log"
	got := ada.post(path, obj{"after": 0, "entries": []obj{heavy("a", 20_000_000)}}).is(http.StatusRequestEntityTooLarge)
	if got.field("error") != "This request is larger than the server takes." {
		t.Fatalf("the refusal says %s", got.body)
	}
	// Nothing of it was kept, and the log goes on.
	ada.post(path, obj{"after": 0, "entries": []obj{heavy("b", 10)}}).is(http.StatusOK)
}

// flood is a request's body that counts what is read of it.
type flood struct {
	left int64
	read atomic.Int64
}

func (f *flood) Read(into []byte) (int, error) {
	n := min(int64(len(into)), f.left-f.read.Load())
	if n <= 0 {
		return 0, io.EOF
	}
	for i := range into[:n] {
		into[i] = ' '
	}
	f.read.Add(n)
	return int(n), nil
}

// sendFlood sends a body of size bytes over a connection of its own, its length said or not. It gives the
// status, 0 when the connection was closed on it first, and how much of the body went out.
func (c *client) sendFlood(address, method, path string, size int64, said bool) (int, int64) {
	c.s.t.Helper()
	body := &flood{left: size}
	request, err := http.NewRequest(method, address+path, io.NopCloser(body))
	if err != nil {
		c.s.t.Fatal(err)
	}
	if said {
		request.ContentLength = size
	}
	request.Header.Set("Content-Type", "application/json")
	for name, value := range c.cookies {
		request.AddCookie(&http.Cookie{Name: name, Value: value})
	}
	transport := &http.Transport{}
	defer transport.CloseIdleConnections()
	answer, err := (&http.Client{Transport: transport, Timeout: 30 * time.Second}).Do(request)
	if err != nil {
		return 0, body.read.Load()
	}
	defer answer.Body.Close()
	return answer.StatusCode, body.read.Load()
}

func TestNobodyElseHasTheServerReadALargeBody(t *testing.T) {
	s := start(t)
	ada, ben, cleo := s.user("ada@example.org"), s.user("ben@example.org"), s.user("cleo@example.org")
	id := workspaces(ada)[0].ID
	log := "/api/workspaces/" + id + "/log"
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	address := s.listen()

	const size = 512 << 20
	// What lies on its way in buffers, at most: far less than was sent, and than a large change.
	const onItsWay = 12 << 20
	for _, one := range []struct {
		name   string
		who    *client
		method string
		path   string
		status int
	}{
		{"a log, not signed in", s.client(), http.MethodPost, log, http.StatusUnauthorized},
		{"a log, who may only look", ben, http.MethodPost, log, http.StatusForbidden},
		{"a log of somebody else", cleo, http.MethodPost, log, http.StatusNotFound},
		{"the sign-in", s.client(), http.MethodPost, "/api/auth/login", http.StatusRequestEntityTooLarge},
		{"a new workspace", ada, http.MethodPost, "/api/workspaces", http.StatusRequestEntityTooLarge},
		{"the name of a workspace", ada, http.MethodPatch, "/api/workspaces/" + id, http.StatusRequestEntityTooLarge},
		{"the agents' address", ada, http.MethodPost, "/mcp", http.StatusRequestEntityTooLarge},
		{"no address", ada, http.MethodPost, "/api/nothing", http.StatusRequestEntityTooLarge},
	} {
		for _, said := range []bool{true, false} {
			status, read := one.who.sendFlood(address, one.method, one.path, size, said)
			// Without its length a body is known to be too large as it is read, if anybody reads it.
			if said && status != 0 && status != one.status || status >= 200 && status < 300 {
				t.Errorf("%s, its length said %v: %d, want %d", one.name, said, status, one.status)
			}
			if read > onItsWay {
				t.Errorf("%s, its length said %v: the server read on for %d MB", one.name, said, read>>20)
			}
		}
	}
}

func TestEveryOtherRouteTakesWhatItTook(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")
	// Under the limit a request is read and answered for what it says.
	ada.post("/api/workspaces", obj{"name": strings.Repeat("x", usual-1000)}).is(http.StatusBadRequest)
	got := ada.post("/api/workspaces", obj{"name": strings.Repeat("x", usual)}).is(http.StatusRequestEntityTooLarge)
	if got.field("error") != "This request is larger than the server takes." {
		t.Fatalf("the refusal says %s", got.body)
	}
	// In pieces, without its length: held to the same as it is read.
	request := httptest.NewRequest(http.MethodPost, "/api/auth/login", &flood{left: usual + 1000})
	request.ContentLength = -1
	request.Header.Set("Content-Type", "application/json")
	answer, err := s.app.Test(request, fiber.TestConfig{Timeout: 20 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	defer answer.Body.Close()
	if answer.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("in pieces: %d", answer.StatusCode)
	}
}
