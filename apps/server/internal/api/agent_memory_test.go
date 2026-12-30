package api_test

import (
	"context"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/mafigit/drillgram/apps/server/internal/config"
)

// J201: what the calls of agents without a tab take of the server, all of them together.

// longHistory adds what makes a history of 46 MB that the core has no room for: numbers are small in a text and
// large in a memory.
func (s *server) longHistory(workspace string) {
	s.t.Helper()
	if _, err := s.database().Exec(context.Background(), `
		WITH added AS (UPDATE workspaces SET head = head + 4 WHERE id = $1 RETURNING id, head)
		INSERT INTO workspace_log (workspace_id, seq, user_id, entry)
		SELECT id, head - 4 + n, NULL, jsonb_build_object('id', 'long' || n, 'type', 'change', 'at', '2026-12-30T10:00:00.000Z', 'event',
			jsonb_build_object('type', 'somethingOfALaterVersion', 'numbers', (SELECT jsonb_agg(0) FROM generate_series(1, 4000000))))
		FROM added, generate_series(1, 4) AS n`, workspace); err != nil {
		s.t.Fatal(err)
	}
}

// An agent is told what is too large, by how much, and what is left to do.
func TestAHistoryTheServerHasNoRoomForIsRefusedWithItsSize(t *testing.T) {
	s := startWithCore(t, func(cfg *config.Config) { cfg.AgentWork.LogBytes = 64 << 20 })
	ada := s.user("ada@example.org")
	id := shop(ada)
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	s.longHistory(id)
	head := headOf(ada, id)
	for tool, args := range map[string]obj{"read_diagram": {}, "add_box": {"name": "Mailer", "kind": "softwareSystem"}} {
		args["diagram"] = "/w/" + id
		words := a.refused(tool, args)
		for _, said := range []string{"too large for the server", "does not fit into the memory", "Nothing was changed.", "Trying again does not help.", "Open the workspace in a browser", "Connect agent"} {
			if !strings.Contains(words, said) {
				t.Errorf("%s does not say %q: %q", tool, said, words)
			}
		}
		if !regexp.MustCompile(`made in it, has 4\d\.\d MB`).MatchString(words) {
			t.Errorf("%s does not say how large it is: %q", tool, words)
		}
	}
	if now := headOf(ada, id); now != head {
		t.Errorf("the log went from %v to %v", head, now)
	}
	// The next call has all of the memory again.
	a.shows("/w/"+shop(ada), "Shop", "Billing")
}

// Two calls work at a time, whoever asks, so the server's memory has an end. The third waits, and not for ever.
func TestTwoCallsWorkAtATimeAndTheOthersWait(t *testing.T) {
	s := startWithCore(t, func(cfg *config.Config) { cfg.AgentWork.Wait = 2 * time.Second })
	address := s.listen()
	read := func(name string) (token, body string) {
		c := s.user(name + "@example.org")
		return makeToken(c, "Laptop").Token, callTool("read_diagram", encode(t, obj{"diagram": "/w/" + shop(c)}))
	}
	ctx := context.Background()
	// Nobody reads a log while this holds them all: who has their turn keeps it.
	tx, err := s.database().Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	looks := s.database()
	reading := func() (calls int) {
		t.Helper()
		if err := looks.QueryRow(ctx, "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'").Scan(&calls); err != nil {
			t.Fatal(err)
		}
		return calls
	}
	type asked struct{ token, body string }
	var people []asked
	for _, name := range []string{"ada", "ben", "cleo", "dan", "eve"} {
		token, body := read(name)
		people = append(people, asked{token, body})
	}
	if _, err := tx.Exec(ctx, "LOCK TABLE workspace_log IN ACCESS EXCLUSIVE MODE"); err != nil {
		t.Fatal(err)
	}
	working := []<-chan func(*testing.T) mcpAnswer{later(address, people[0].token, people[0].body), later(address, people[1].token, people[1].body)}
	for deadline := time.Now().Add(15 * time.Second); reading() < 2; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the two did not begin")
		}
	}

	// Three more: none of them begins, and each is told so after its wait.
	began := time.Now()
	var refused []<-chan func(*testing.T) mcpAnswer
	for _, one := range people[2:] {
		refused = append(refused, later(address, one.token, one.body))
	}
	for _, one := range refused {
		if words, failed := toolText(t, (<-one)(t)); !failed || !strings.Contains(words, "busy with other calls. Try again in a moment") {
			t.Errorf("%q", words)
		}
	}
	if waited := time.Since(began); waited < 2*time.Second || waited > 10*time.Second {
		t.Errorf("they waited %v", waited)
	}
	if now := reading(); now != 2 {
		t.Errorf("%d calls read at a time", now)
	}

	// One that still waits as the others end has its turn.
	third := later(address, people[2].token, people[2].body)
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	for _, one := range append(working, third) {
		if words, failed := toolText(t, (<-one)(t)); failed || !strings.Contains(words, "Billing") {
			t.Errorf("%q", words)
		}
	}
}
