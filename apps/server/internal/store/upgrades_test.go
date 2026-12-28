package store_test

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/jackc/pgx/v5"

	"github.com/mafigit/drillgram/apps/server/internal/store"
	"github.com/mafigit/drillgram/apps/server/internal/testdb"
)

// Somebody may go from any release to any later one, and back. What a release leaves behind is the
// migrations it had and what people kept in their tables (testdb.Before), so these tests go from each
// number of migrations there has been to each larger one. A new migration is taken in by itself.

// migrated runs the server's first `count` migrations on a database, as the release that had them does.
func migrated(t *testing.T, address string, count int) {
	t.Helper()
	files := fstest.MapFS{}
	for _, name := range testdb.Migrations(t)[:count] {
		text, err := os.ReadFile("migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		files["migrations/"+name] = &fstest.MapFile{Data: text}
	}
	db, err := store.Open(context.Background(), address)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := db.MigrateFrom(context.Background(), files); err != nil {
		t.Fatal(err)
	}
}

// answers of a query, a line for each row.
func answers(t *testing.T, address, sql string) string {
	t.Helper()
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, address)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close(ctx)
	rows, err := conn.Query(ctx, sql)
	if err != nil {
		t.Fatalf("%v: %s", err, sql)
	}
	lines, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatalf("%v: %s", err, sql)
	}
	return strings.Join(lines, "\n")
}

// tables says which columns, constraints and indexes a database has.
func tables(t *testing.T, address string) string {
	t.Helper()
	return answers(t, address, `SELECT format('%s.%s %s %s null:%s default:%s', table_name, column_name, ordinal_position, udt_name, is_nullable, column_default)
			FROM information_schema.columns WHERE table_schema = 'public'
		UNION ALL SELECT format('%s %s: %s', conrelid::regclass, conname, pg_get_constraintdef(oid)) FROM pg_constraint WHERE connamespace = 'public'::regnamespace
		UNION ALL SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1`)
}

// columnsOf is what a database has to keep things in: the columns of each table, but for the notes of the
// migrations.
func columnsOf(t *testing.T, address string) []string {
	t.Helper()
	return strings.FieldsFunc(answers(t, address, `SELECT table_name || ' ' || string_agg(quote_ident(column_name), ',' ORDER BY ordinal_position)
		FROM information_schema.columns WHERE table_schema = 'public' AND table_name <> 'schema_migrations' GROUP BY table_name ORDER BY table_name`), func(r rune) bool { return r == '\n' })
}

// rowsOf is every row of some columns, as text.
func rowsOf(t *testing.T, address string, columns []string) string {
	t.Helper()
	said := ""
	for _, one := range columns {
		table, names, _ := strings.Cut(one, " ")
		said += table + "\n" + answers(t, address, fmt.Sprintf(`SELECT ROW(%s)::text COLLATE "C" FROM %q ORDER BY 1`, names, table)) + "\n"
	}
	return said
}

func same(t *testing.T, what, got, want string) {
	t.Helper()
	if got == want {
		return
	}
	left, right := strings.Split(got, "\n"), strings.Split(want, "\n")
	for i := range max(len(left), len(right)) {
		one, other := "nothing", "nothing"
		if i < len(left) {
			one = left[i]
		}
		if i < len(right) {
			other = right[i]
		}
		if one != other {
			t.Fatalf("%s:\n  %s\nwant\n  %s", what, one, other)
		}
	}
}

func TestEveryJumpToALaterReleaseKeepsAllAndIsTheSameAsStepByStep(t *testing.T) {
	last := len(testdb.Migrations(t))
	// From 0: a database made anew has the same tables as one that was upgraded.
	for from := range last {
		t.Run(fmt.Sprintf("from %d", from), func(t *testing.T) {
			t.Parallel()
			steps := testdb.Before(t, from)
			had := columnsOf(t, steps)
			before := rowsOf(t, steps, had)
			for to := from + 1; to <= last; to++ {
				jump := testdb.Before(t, from)
				migrated(t, steps, to)
				migrated(t, jump, to)
				same(t, fmt.Sprintf("the tables after the jump to %d are not those of step by step", to), tables(t, jump), tables(t, steps))
				all := columnsOf(t, jump)
				same(t, fmt.Sprintf("what is kept after the jump to %d is not that of step by step", to), rowsOf(t, jump, all), rowsOf(t, steps, all))
				same(t, fmt.Sprintf("what people kept is not as it was after the jump to %d", to), rowsOf(t, jump, had), before)
			}
		})
	}
}

// While an upgrade goes on, and after a rollback, a release runs on tables it does not know all of.
func TestEveryReleaseBeforeStillWritesOnTheTablesOfThisOne(t *testing.T) {
	last := len(testdb.Migrations(t))
	for count := 1; count < last; count++ {
		t.Run(fmt.Sprintf("the release of %d", count), func(t *testing.T) {
			address := testdb.URL(t)
			migrated(t, address, last)
			testdb.Fill(t, address, count)
			// It starts again on them.
			migrated(t, address, count)
		})
	}
}

// The two tests above see only what testdb/before has: something in every column there is.
func TestWhatPeopleKeptFillsEveryColumn(t *testing.T) {
	names := testdb.Migrations(t)
	address := testdb.Before(t, len(names))
	for _, one := range columnsOf(t, address) {
		table, columns, _ := strings.Cut(one, " ")
		for _, column := range strings.Split(columns, ",") {
			if answers(t, address, fmt.Sprintf("SELECT count(%s)::text FROM %q", column, table)) == "0" {
				t.Errorf("nothing is kept in %s.%s: put rows as people have them into internal/testdb/before/<name of the migration that made it>.sql", table, column)
			}
		}
	}
}
