package api_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/testdb"
)

// The server starts on the database of any release before it (testdb.Before), and people find there
// what they had: they are still signed in and sign in with the same password, their logs are the same
// entry for entry, the links they were given open, and they go on.
func TestPeopleGoOnAfterAJumpFromAnyRelease(t *testing.T) {
	for count := 1; count <= len(testdb.Migrations(t)); count++ {
		t.Run(fmt.Sprintf("%d migrations", count), func(t *testing.T) {
			s := start(t, func(cfg *config.Config) { cfg.DatabaseURL = testdb.Before(t, count) })
			database := s.database()
			query := func(sql string, args ...any) []string {
				t.Helper()
				rows, err := database.Query(t.Context(), sql, args...)
				if err != nil {
					t.Fatal(err)
				}
				all, err := pgx.CollectRows(rows, pgx.RowTo[string])
				if err != nil {
					t.Fatal(err)
				}
				return all
			}

			stayed := s.client()
			stayed.cookies["drillgram_session"] = "a session from before"
			stayed.get("/api/me").is(http.StatusOK)
			ada := s.signedIn("ada@example.org", "ada-old-versions")

			workspaces := query("SELECT id::text FROM workspaces ORDER BY id")
			if listed := homeList(ada); len(listed) != len(workspaces) {
				t.Fatalf("Ada sees %+v, want %v", listed, workspaces)
			}
			for _, id := range workspaces {
				log := "/api/workspaces/" + id + "/log"
				var got struct {
					Head    int64 `json:"head"`
					Entries []struct {
						Seq   int64           `json:"seq"`
						Entry json.RawMessage `json:"entry"`
					} `json:"entries"`
				}
				ada.get(log).is(http.StatusOK).into(&got)
				kept := query("SELECT seq || ' ' || entry::text FROM workspace_log WHERE workspace_id = $1::text::uuid ORDER BY seq", id)
				if len(got.Entries) != len(kept) {
					t.Fatalf("%s has %d entries, want %d", id, len(got.Entries), len(kept))
				}
				for i, one := range got.Entries {
					if said, want := fmt.Sprintf("%d %s", one.Seq, one.Entry), compact(t, kept[i]); said != want {
						t.Fatalf("the entry is %s, want %s", said, want)
					}
				}
				ada.post(log, obj{"after": got.Head, "entries": []obj{{"id": "after the upgrade", "type": "wentTo", "position": 0}}}).is(http.StatusOK)
			}

			for _, link := range query("SELECT token FROM workspace_links ORDER BY token") {
				somebody := obj{"email": link + "@example.org", "name": "Somebody new", "role": "user", "password": "a long enough password"}
				ada.post("/api/users", somebody).is(http.StatusCreated)
				s.signedIn(link+"@example.org", "a long enough password").post("/api/links/"+link, obj{}).is(http.StatusOK)
			}
		})
	}
}

// compact writes the JSON after a number as an answer has it: without spaces, and with signs of HTML escaped.
func compact(t *testing.T, text string) string {
	t.Helper()
	number, entry, _ := strings.Cut(text, "{")
	var small, escaped bytes.Buffer
	if err := json.Compact(&small, []byte("{"+entry)); err != nil {
		t.Fatal(err)
	}
	json.HTMLEscape(&escaped, small.Bytes())
	return number + escaped.String()
}
