package store_test

import (
	"context"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/jackc/pgx/v5"

	"github.com/mafigit/drillgram/apps/server/internal/store"
	"github.com/mafigit/drillgram/apps/server/internal/testdb"
)

// A migration that ran on a database is never changed: the database would keep the old one, and
// a database made anew the new one, and nobody would know that they differ. A server whose
// migrations do not match those that ran refuses to start, and changes nothing, so the release
// before it goes on serving (an upgrade starts the new server before it stops the old one).

func files(sql map[string]string) fstest.MapFS {
	fsys := fstest.MapFS{}
	for name, text := range sql {
		fsys["migrations/"+name] = &fstest.MapFile{Data: []byte(text)}
	}
	return fsys
}

func open(t *testing.T) (*store.Store, *pgx.Conn) {
	t.Helper()
	ctx := context.Background()
	url := testdb.URL(t)
	db, err := store.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	conn, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close(ctx) })
	return db, conn
}

// columns: the columns of a table, in order, joined by commas.
func columns(t *testing.T, conn *pgx.Conn, table string) string {
	t.Helper()
	var names string
	err := conn.QueryRow(context.Background(), `SELECT coalesce(string_agg(column_name, ',' ORDER BY ordinal_position), '')
		FROM information_schema.columns WHERE table_name = $1`, table).Scan(&names)
	if err != nil {
		t.Fatal(err)
	}
	return names
}

func refused(t *testing.T, err error, want ...string) {
	t.Helper()
	if err == nil {
		t.Fatal("Migrate started, want it refused")
	}
	for _, text := range want {
		if !strings.Contains(err.Error(), text) {
			t.Fatalf("Migrate says %q, want it to say %q", err, text)
		}
	}
}

func TestMigrateRefusesAMigrationThatWasChangedAfterItRan(t *testing.T) {
	ctx := context.Background()
	db, conn := open(t)
	if err := db.MigrateFrom(ctx, files(map[string]string{"0001_a.sql": "CREATE TABLE a (x int);"})); err != nil {
		t.Fatal(err)
	}

	err := db.MigrateFrom(ctx, files(map[string]string{
		"0001_a.sql": "CREATE TABLE a (x int, y int);",
		"0002_b.sql": "CREATE TABLE b (x int);",
	}))
	refused(t, err, "0001_a.sql", "changed", "new migration")
	if got := columns(t, conn, "a"); got != "x" {
		t.Fatalf("the table a has the columns %q, want x as it was", got)
	}
	if got := columns(t, conn, "b"); got != "" {
		t.Fatalf("the refused start made the table b (%q)", got)
	}

	// As it was, with the change in a new migration: it starts.
	if err := db.MigrateFrom(ctx, files(map[string]string{
		"0001_a.sql":   "CREATE TABLE a (x int);",
		"0002_a_y.sql": "ALTER TABLE a ADD COLUMN y int;",
	})); err != nil {
		t.Fatal(err)
	}
	if got := columns(t, conn, "a"); got != "x,y" {
		t.Fatalf("the table a has the columns %q, want x,y", got)
	}
}

// A new migration that sorts before one that ran would run after it here, and before it on a
// database made anew.
func TestMigrateRefusesANewMigrationThatSortsBeforeOneThatRan(t *testing.T) {
	ctx := context.Background()
	db, conn := open(t)
	if err := db.MigrateFrom(ctx, files(map[string]string{
		"0001_a.sql": "CREATE TABLE a (x int);",
		"0003_c.sql": "CREATE TABLE c (x int);",
	})); err != nil {
		t.Fatal(err)
	}

	err := db.MigrateFrom(ctx, files(map[string]string{
		"0001_a.sql": "CREATE TABLE a (x int);",
		"0002_b.sql": "CREATE TABLE b (x int);",
		"0003_c.sql": "CREATE TABLE c (x int);",
	}))
	refused(t, err, "0002_b.sql", "0003_c.sql")
	if got := columns(t, conn, "b"); got != "" {
		t.Fatalf("the refused start made the table b (%q)", got)
	}
}

// A database that the releases before this check migrated has no checksums: the migrations it
// ran are taken as they are now, and checked from then on.
func TestMigrateNotesTheChecksumsOfMigrationsThatRanBeforeChecksumsWereKept(t *testing.T) {
	ctx := context.Background()
	db, conn := open(t)
	// What the server of the releases before kept.
	for _, sql := range []string{
		"CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
		"CREATE TABLE a (x int)",
		"INSERT INTO schema_migrations (name) VALUES ('migrations/0001_a.sql')",
	} {
		if _, err := conn.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}

	if err := db.MigrateFrom(ctx, files(map[string]string{
		"0001_a.sql": "CREATE TABLE a (x int);",
		"0002_b.sql": "CREATE TABLE b (x int);",
	})); err != nil {
		t.Fatalf("a database of the releases before: %v", err)
	}
	if got := columns(t, conn, "b"); got != "x" {
		t.Fatalf("the table b has the columns %q, want x", got)
	}

	err := db.MigrateFrom(ctx, files(map[string]string{
		"0001_a.sql": "CREATE TABLE a (x int, y int);",
		"0002_b.sql": "CREATE TABLE b (x int);",
	}))
	refused(t, err, "0001_a.sql", "changed")
}

// The server's own migrations, run twice on one database as two starts do: the second finds
// nothing to do and nothing changed.
func TestMigrateTwiceWithTheServersOwnMigrations(t *testing.T) {
	ctx := context.Background()
	db, _ := open(t)
	if err := db.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	if err := db.Migrate(ctx); err != nil {
		t.Fatalf("the second start: %v", err)
	}
}
