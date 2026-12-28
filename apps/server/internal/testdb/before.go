package testdb

import (
	"context"
	"embed"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/jackc/pgx/v5"
)

// What people kept in the tables a migration made, a file for each, of the migration's name.
//
//go:embed before/*.sql
var before embed.FS

// Migrations are the server's own, by name in their order: 0001_….sql and so on.
func Migrations(t testing.TB) []string {
	t.Helper()
	files, err := filepath.Glob(filepath.Join(migrations(t), "*.sql"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no migrations: %v", err)
	}
	for i, file := range files {
		files[i] = filepath.Base(file)
	}
	return files
}

func migrations(t testing.TB) string {
	t.Helper()
	_, here, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("where the migrations are is not known")
	}
	return filepath.Join(filepath.Dir(here), "..", "store", "migrations")
}

// Before gives the address of a database as a release left it that had the first `count` of the
// server's migrations, with what people kept in it. As a release before 0.59.0 it has no
// checksums of its migrations.
func Before(t testing.TB, count int) string {
	t.Helper()
	address := URL(t)
	conn := connect(t, address)
	defer conn.Close(context.Background())
	execute(t, conn, "CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())")
	for _, name := range Migrations(t)[:count] {
		execute(t, conn, read(t, name))
		if _, err := conn.Exec(context.Background(), "INSERT INTO schema_migrations (name) VALUES ($1)", "migrations/"+name); err != nil {
			t.Fatal(err)
		}
	}
	Fill(t, address, count)
	return address
}

// Fill puts in what people kept in the tables of the first `count` migrations, in the words of a
// release that had no more than those.
func Fill(t testing.TB, address string, count int) {
	t.Helper()
	conn := connect(t, address)
	defer conn.Close(context.Background())
	for _, name := range Migrations(t)[:count] {
		// None for a migration that made no place to keep anything.
		if rows, err := fs.ReadFile(before, "before/"+name); err == nil {
			execute(t, conn, string(rows))
		}
	}
}

func connect(t testing.TB, address string) *pgx.Conn {
	t.Helper()
	conn, err := pgx.Connect(context.Background(), address)
	if err != nil {
		t.Fatal(err)
	}
	return conn
}

func execute(t testing.TB, conn *pgx.Conn, sql string) {
	t.Helper()
	if _, err := conn.Exec(context.Background(), sql, pgx.QueryExecModeSimpleProtocol); err != nil {
		t.Fatalf("%v: %.200s", err, sql)
	}
}

func read(t testing.TB, name string) string {
	t.Helper()
	text, err := os.ReadFile(filepath.Join(migrations(t), name))
	if err != nil {
		t.Fatal(err)
	}
	return string(text)
}
