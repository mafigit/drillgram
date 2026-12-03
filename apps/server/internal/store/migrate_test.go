package store_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/mafigit/drillgram/apps/server/internal/store"
	"github.com/mafigit/drillgram/apps/server/internal/testdb"
)

// The key store.Migrate locks.
const migrationLock = 4_704_172_611

// Behind a pooler that gives each transaction a connection of its own (PgBouncer's transaction
// mode), a lock of the session is taken on one connection of the database and given back on
// another, and stays. So the lock of a migration is one of its transaction, and goes with it.
func TestMigrateWaitsForAnotherInATransactionAndLeavesNoLock(t *testing.T) {
	ctx := context.Background()
	url := testdb.URL(t)

	other, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := other.Exec(ctx, "SELECT pg_advisory_lock($1)", int64(migrationLock)); err != nil {
		t.Fatal(err)
	}

	// A server of another database of the same PostgreSQL in the middle of its migration, as the
	// tests of another package migrate theirs beside this one: its lock is of its database, and
	// neither holds up this Migrate nor is one this Migrate left.
	neighbour, err := pgx.Connect(ctx, testdb.URL(t))
	if err != nil {
		t.Fatal(err)
	}
	defer neighbour.Close(ctx)
	migrating, err := neighbour.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = migrating.Rollback(ctx) }()
	if _, err := migrating.Exec(ctx, "SELECT pg_advisory_xact_lock($1)", int64(migrationLock)); err != nil {
		t.Fatal(err)
	}

	db, err := store.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	// First: on a failure the other one lets go, so that Migrate returns and db closes.
	defer other.Close(ctx)
	done := make(chan error, 1)
	go func() { done <- db.Migrate(ctx) }()

	var waiting string
	deadline := time.Now().Add(10 * time.Second)
	for waiting == "" && time.Now().Before(deadline) {
		err := other.QueryRow(ctx, `SELECT query FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%advisory%'`).Scan(&waiting)
		if err != nil && err != pgx.ErrNoRows {
			t.Fatal(err)
		}
		time.Sleep(20 * time.Millisecond)
	}
	if !strings.Contains(waiting, "pg_advisory_xact_lock") {
		t.Fatalf("Migrate waits with %q, want a lock of its transaction (pg_advisory_xact_lock)", waiting)
	}

	if _, err := other.Exec(ctx, "SELECT pg_advisory_unlock($1)", int64(migrationLock)); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("migrate: %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("Migrate still waits after the other one let go")
	}

	// pg_locks shows the locks of every database of the PostgreSQL: count this one's only.
	var held int
	if err := other.QueryRow(ctx, `SELECT count(*) FROM pg_locks WHERE locktype = 'advisory'
		AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`).Scan(&held); err != nil {
		t.Fatal(err)
	}
	if held != 0 {
		t.Fatalf("%d advisory locks are left after Migrate", held)
	}
	var applied int
	if err := other.QueryRow(ctx, "SELECT count(*) FROM schema_migrations").Scan(&applied); err != nil {
		t.Fatal(err)
	}
	if applied == 0 {
		t.Fatal("no migration was applied")
	}
}
