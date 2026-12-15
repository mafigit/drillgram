package store

import (
	"context"
	"io/fs"
)

// MigrateFrom is Migrate with the migrations of fsys (migrations/*.sql in it) in place of the
// server's own: a test can change one after it ran, as somebody might by mistake.
func (s *Store) MigrateFrom(ctx context.Context, fsys fs.FS) error { return s.migrate(ctx, fsys) }
