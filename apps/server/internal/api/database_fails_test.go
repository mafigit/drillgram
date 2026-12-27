package api_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
)

// The two ways a database fails in the middle of a request, as PL/pgSQL that runs when a row is
// written. Each is what the server's own statement then meets.
var databaseFailures = map[string]string{
	"it refuses a row": `RAISE EXCEPTION 'could not extend file "base/16384/2613": No space left on device' USING ERRCODE = 'disk_full'`,
	"it goes away":     `PERFORM pg_terminate_backend(pg_backend_pid())`,
}

// failOn has the database fail as a row is written to a table that meets a condition; the
// function it gives makes it well again.
func (s *server) failOn(table, condition, failure string) (mend func()) {
	s.t.Helper()
	db := s.database()
	do := func(statement string) {
		s.t.Helper()
		if _, err := db.Exec(context.Background(), statement); err != nil {
			s.t.Fatal(err)
		}
	}
	do("CREATE FUNCTION fails() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN " + failure + "; RETURN NEW; END $$")
	do("CREATE TRIGGER fails BEFORE INSERT ON " + table + " FOR EACH ROW WHEN (" + condition + ") EXECUTE FUNCTION fails()")
	return func() {
		s.t.Helper()
		do("DROP FUNCTION fails() CASCADE")
	}
}

// saysNothingOfTheDatabase: a person is told in a sentence that it did not work. What the
// database said is for whoever runs the server: it names tables, files and statements.
func (r *reply) saysNothingOfTheDatabase() {
	r.t.Helper()
	var answer map[string]any
	r.into(&answer)
	said, _ := answer["error"].(string)
	if len(answer) != 1 || !strings.Contains(said, " ") || !strings.HasSuffix(said, ".") {
		r.t.Errorf("the answer is no sentence under \"error\" alone: %s", r.body)
	}
	for _, own := range []string{"SQLSTATE", "ERROR", "FATAL", "53100", "57P01", "disk", "space", "device", "base/", "terminat", "administrator", "conn", "EOF", "pgx", "workspace", "users", "INSERT", "trigger", "fails"} {
		if strings.Contains(r.body, own) {
			r.t.Errorf("the answer has the database's word %q: %s", own, r.body)
		}
	}
}

func TestAnAppendTheDatabaseFailsInTheMiddleOfIsAnErrorInPlainWordsAndWritesNothing(t *testing.T) {
	for how, failure := range databaseFailures {
		t.Run(how, func(t *testing.T) {
			s := start(t)
			ada := s.user("ada@example.org")
			at := "/api/workspaces/" + workspaces(ada)[0].ID
			ada.post(at+"/log", obj{"after": 0, "entries": []obj{{"id": "a", "type": "change"}}}).is(http.StatusOK)

			// The log's head is moved and the second entry written when the third one fails.
			mend := s.failOn("workspace_log", "NEW.entry->>'id' = 'c'", failure)
			batch := obj{"after": 1, "entries": []obj{{"id": "b", "type": "change"}, {"id": "c", "type": "change"}, {"id": "d", "type": "change"}}}
			ada.post(at+"/log", batch).is(http.StatusInternalServerError).saysNothingOfTheDatabase()

			log := func() (head int64, ids string) {
				t.Helper()
				var read struct {
					Head    int64 `json:"head"`
					Entries []struct {
						Entry struct {
							ID string `json:"id"`
						} `json:"entry"`
					} `json:"entries"`
				}
				ada.get(at + "/log").is(http.StatusOK).into(&read)
				for _, one := range read.Entries {
					ids += one.Entry.ID
				}
				return read.Head, ids
			}
			if head, ids := log(); head != 1 || ids != "a" {
				t.Fatalf("after the failure the log's head is %d and its entries are %q", head, ids)
			}
			// So the browser sends them again, and they are taken as if nothing had been.
			mend()
			ada.post(at+"/log", batch).is(http.StatusOK)
			if head, ids := log(); head != 4 || ids != "abcd" {
				t.Fatalf("sent again, the log's head is %d and its entries are %q", head, ids)
			}
		})
	}
}

func TestAUserTheDatabaseFailsInTheMiddleOfMakingIsNotThere(t *testing.T) {
	for how, failure := range databaseFailures {
		t.Run(how, func(t *testing.T) {
			s := start(t)
			admin := s.admin()
			// The user is written when their first workspace fails.
			mend := s.failOn("workspaces", "true", failure)
			ada := obj{"email": "ada@example.org", "name": "Ada", "password": "a long enough password"}
			admin.post("/api/users", ada).is(http.StatusInternalServerError).saysNothingOfTheDatabase()

			var all []userView
			admin.get("/api/users").is(http.StatusOK).into(&all)
			if len(all) != 1 || all[0].Email != adminEmail {
				t.Fatalf("after the failure the users are %+v", all)
			}
			mend()
			admin.post("/api/users", ada).is(http.StatusCreated)
		})
	}
}

// Whoever watches the server asks this: 503, so that it gets no requests while its database is
// away, and no more than that is said.
func TestTheServerSaysThatItsDatabaseIsAway(t *testing.T) {
	s := start(t)
	c := s.client()
	c.get("/api/health").is(http.StatusOK)
	s.store.Close()
	c.get("/api/health").is(http.StatusServiceUnavailable).saysNothingOfTheDatabase()
}
