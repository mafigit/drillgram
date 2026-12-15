// Package store keeps users, sessions, workspaces and their change logs, and spaces, in PostgreSQL.
package store

import (
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"sort"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	// ErrNotFound: there is no such thing, or not for the one who asks.
	ErrNotFound = errors.New("not found")
	// ErrExists: there is one already (a user with that address, a member).
	ErrExists = errors.New("exists already")
	// ErrLastOne: it would leave the server without an admin, or a workspace or a space without an owner.
	ErrLastOne = errors.New("the last one")
	// ErrStale: the log has entries the sender has not seen.
	ErrStale = errors.New("the log moved on")
)

type Store struct {
	pool *pgxpool.Pool
}

func Open(ctx context.Context, url string) (*Store, error) {
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return &Store{pool: pool}, nil
}

func (s *Store) Close() { s.pool.Close() }

// Ping says whether the database answers.
func (s *Store) Ping(ctx context.Context) error { return s.pool.Ping(ctx) }

//go:embed migrations/*.sql
var migrations embed.FS

// migrationLock keeps two servers that start together from migrating at the same time.
const migrationLock = 4_704_172_611

// Migrate brings the database to the tables this version of the server needs: every file of
// migrations/ that was not applied yet, in the order of their names, all in one transaction.
// The lock is the transaction's: a pooler that gives each transaction a connection of its own
// (PgBouncer's transaction mode) would keep a lock of the session on the connection it was
// taken on.
//
// A migration that ran is never changed, and a new one never sorts before one that ran: the
// database would then differ from one made anew. Migrate keeps the checksum of each one it ran
// and refuses to start, changing nothing, when they do not match or a new one comes too early.
// The release before then goes on serving: an upgrade starts the new server before it stops the
// old one.
func (s *Store) Migrate(ctx context.Context) error { return s.migrate(ctx, migrations) }

func (s *Store) migrate(ctx context.Context, fsys fs.FS) error {
	names, err := fs.Glob(fsys, "migrations/*.sql")
	if err != nil {
		return err
	}
	sort.Strings(names)
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock($1)", int64(migrationLock)); err != nil {
			return err
		}
		// The releases before kept no checksum: what ran there is taken as it is now.
		for _, sql := range []string{
			"CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
			"ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text",
		} {
			if _, err := tx.Exec(ctx, sql); err != nil {
				return err
			}
		}
		ran, err := ranMigrations(ctx, tx)
		if err != nil {
			return err
		}
		last := ""
		for name := range ran {
			last = max(last, name)
		}
		for _, name := range names {
			statements, err := fs.ReadFile(fsys, name)
			if err != nil {
				return err
			}
			sum := sha256.Sum256(statements)
			checksum := hex.EncodeToString(sum[:])
			kept, applied := ran[name]
			switch {
			case applied && kept == "":
				if _, err := tx.Exec(ctx, "UPDATE schema_migrations SET checksum = $2 WHERE name = $1", name, checksum); err != nil {
					return err
				}
				continue
			case applied && kept != checksum:
				return fmt.Errorf("%s was changed after it ran on this database: bring it back as it was, and put the change to the tables in a new migration", name)
			case applied:
				continue
			case name < last:
				return fmt.Errorf("%s is new but sorts before %s, which ran on this database already: number it after the last migration", name, last)
			}
			if _, err := tx.Exec(ctx, string(statements)); err != nil {
				return fmt.Errorf("%s: %w", name, err)
			}
			if _, err := tx.Exec(ctx, "INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", name, checksum); err != nil {
				return fmt.Errorf("%s: %w", name, err)
			}
		}
		return nil
	})
}

// ranMigrations: the migrations that ran on the database, by name, with their checksums ("" for
// those the releases before ran).
func ranMigrations(ctx context.Context, tx pgx.Tx) (map[string]string, error) {
	rows, err := tx.Query(ctx, "SELECT name, coalesce(checksum, '') FROM schema_migrations")
	if err != nil {
		return nil, err
	}
	ran := map[string]string{}
	for rows.Next() {
		var name, checksum string
		if err := rows.Scan(&name, &checksum); err != nil {
			return nil, err
		}
		ran[name] = checksum
	}
	return ran, rows.Err()
}

func isUnique(err error) bool {
	var failure *pgconn.PgError
	return errors.As(err, &failure) && failure.Code == "23505"
}

// isNoID says that a text given as an id is none: such a thing is not there.
func isNoID(err error) bool {
	var failure *pgconn.PgError
	return errors.As(err, &failure) && failure.Code == "22P02"
}

func notFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) || isNoID(err) {
		return ErrNotFound
	}
	return err
}
