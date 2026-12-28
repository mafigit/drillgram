package gitsync

import (
	"context"
	"log/slog"
	"time"
)

// tick is how often it is looked for what is due.
var tick = 5 * time.Second

// Run syncs what is due, one workspace after the other, until the context ends. When a sync is due
// the store says: after a change, every few minutes, and ever more seldom while it fails.
func (s *Syncer) Run(ctx context.Context) {
	for {
		for s.next(ctx) {
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(tick):
		}
	}
}

// next does the sync that is due the longest, and says whether there was one.
func (s *Syncer) next(ctx context.Context) bool {
	done, err := s.alone(ctx)
	if err != nil {
		return false
	}
	defer done()
	job, err := s.store.LeaseDueGit(ctx)
	if err != nil {
		if ctx.Err() == nil {
			slog.Warn("it cannot be read which workspaces are to be synced with git", "error", err)
		}
		return false
	}
	if job == nil {
		return false
	}
	_ = s.work(ctx, *job) // Kept and logged there.
	return ctx.Err() == nil
}
