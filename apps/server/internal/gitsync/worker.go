package gitsync

import (
	"context"
	"log/slog"
	"time"
)

// tidyEvery is how often the keys that were never connected are looked for.
const tidyEvery = time.Hour

// tick is how often it is looked for what is due.
var tick = 5 * time.Second

// Run syncs what is due, one workspace after the other, until the context ends. When a sync is due
// the store says: after a change, every few minutes, and ever more seldom while it fails. It also
// takes away the keys that were shown and never connected.
func (s *Syncer) Run(ctx context.Context) {
	var tidied time.Time
	for {
		if time.Since(tidied) > tidyEvery {
			tidied = time.Now()
			if err := s.store.DeleteOldGitKeys(ctx); err != nil && ctx.Err() == nil {
				slog.Warn("old keys for git could not be removed", "error", err)
			}
		}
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
	done, err := s.syncs.alone(ctx)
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
