package store

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// Workspaces kept in a git repository as well (J199): where, with which key, how the last sync went
// and when the next one is due. What a sync does is in internal/gitsync. Nothing here asks who may:
// that is the caller's.

var (
	// ErrGitFileTaken: another workspace is kept in that file. Which one and whose is not said: who
	// asks may not be allowed to know.
	ErrGitFileTaken = errors.New("another workspace is kept in this file")
	// ErrGitBusy: a sync of the workspace is under way.
	ErrGitBusy = errors.New("a sync is under way")
	// ErrGitLeaseLost: the sync took too long and another server may have taken it up, or the
	// workspace was disconnected meanwhile. Nothing was written.
	ErrGitLeaseLost = errors.New("the sync is not this one's any more")
	// ErrGitUnseen: a sync left something out that whoever disconnects was not shown. Nothing was taken away.
	ErrGitUnseen = errors.New("there is a notice that was not seen")
)

// The longest that the database takes: of a place in bytes, of words in characters of up to 4 bytes.
const (
	LongestGitAddress = 1000
	LongestGitBranch  = 250
	LongestGitFile    = 1000
	LongestGitWords   = 500
)

// The notices kept of a workspace: how many, and the bytes of their files together.
const (
	gitNotices     = 10
	gitNoticeFiles = 64 << 20
)

// A change goes out gitQuiet after the last one, and at the latest gitLongest after the first that
// waits. The branch is asked every gitLongest too.
const (
	gitQuiet   = 30 * time.Second
	gitLongest = 5 * time.Minute
	// gitLease is how long a sync counts as under way without a word of it (RenewGit).
	gitLease = 2 * time.Minute
	// After a failure: gitRetry, and twice as long after each further one, up to gitRetryLongest.
	gitRetry        = time.Minute
	gitRetryLongest = time.Hour
	// gitKeyLife is how long a key that was never connected is kept.
	gitKeyLife = 7 * 24 * time.Hour
)

// GitPlace is where a workspace is kept: a repository's SSH address, one branch, one file.
type GitPlace struct {
	Address string
	Branch  string
	File    string
}

// GitKey is the key pair of a workspace, the private half sealed (internal/seal).
type GitKey struct {
	Public  []byte
	Private []byte
}

// Git is how a workspace stands with its repository.
type Git struct {
	GitPlace
	PublicKey []byte
	// HostKey is the accepted fingerprint of the host, OtherHostKey another one it showed since.
	HostKey      string
	OtherHostKey string
	// Connected: a sync came through. Else there is a key, and maybe why the first sync failed.
	Connected bool
	SyncedAt  *time.Time
	Commit    string
	// What went wrong last, how often in a row and since when; Error is empty when nothing did.
	Error        string
	ErrorWords   string
	Tries        int
	FailingSince *time.Time
	// Syncing: a server works on it.
	Syncing bool
}

const gitColumns = `address, branch, file, public_key, host_key, coalesce(other_host_key, ''), synced_at IS NOT NULL, synced_at, coalesce(synced_commit, ''),
	coalesce(error, ''), coalesce(error_words, ''), tries, failing_since, coalesce(leased_until > now(), false)`

func scanGit(row pgx.Row) (Git, error) {
	var git Git
	err := row.Scan(&git.Address, &git.Branch, &git.File, &git.PublicKey, &git.HostKey, &git.OtherHostKey, &git.Connected, &git.SyncedAt, &git.Commit,
		&git.Error, &git.ErrorWords, &git.Tries, &git.FailingSince, &git.Syncing)
	return git, notFound(err)
}

// Git says how a workspace stands with its repository; ErrNotFound: it has neither one nor a key.
// Neither the file nor the notices are read, which may be large.
func (s *Store) Git(ctx context.Context, workspaceID string) (Git, error) {
	return scanGit(s.pool.QueryRow(ctx, "SELECT "+gitColumns+" FROM workspace_git WHERE workspace_id = $1", workspaceID))
}

// PrepareGit notes where a workspace is to be kept, with the host's key as it was shown. The key
// pair is taken when the workspace has none yet: one that was shown before stays its key.
// ErrExists: it is connected, or being connected.
func (s *Store) PrepareGit(ctx context.Context, workspaceID string, place GitPlace, hostKey string, key GitKey) (Git, error) {
	git, err := scanGit(s.pool.QueryRow(ctx, `
		INSERT INTO workspace_git (workspace_id, address, branch, file, host_key, public_key, private_key) VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT (workspace_id) DO UPDATE SET asked_at = now(), address = $2, branch = $3, file = $4, host_key = $5,
			other_host_key = NULL, failing_since = NULL, tries = 0, error = NULL, error_words = NULL
		WHERE workspace_git.connected_at IS NULL
		RETURNING `+gitColumns, workspaceID, place.Address, place.Branch, place.File, hostKey, key.Public, key.Private))
	if errors.Is(err, ErrNotFound) {
		return Git{}, ErrExists
	}
	return git, err
}

// AcceptGitHostKey accepts the key a host shows since: the one a person saw, by its fingerprint.
// Where the workspace is connected, a sync is due. ErrStale: the host shows that key no more.
func (s *Store) AcceptGitHostKey(ctx context.Context, workspaceID, seen string) error {
	changed, err := s.pool.Exec(ctx, `UPDATE workspace_git SET host_key = other_host_key, other_host_key = NULL,
		failing_since = NULL, tries = 0, error = NULL, error_words = NULL, next_at = CASE WHEN synced_at IS NOT NULL THEN now() END
		WHERE workspace_id = $1 AND other_host_key = $2`, workspaceID, seen)
	if err != nil || changed.RowsAffected() > 0 {
		return err
	}
	if _, err := s.Git(ctx, workspaceID); err != nil {
		return err
	}
	return ErrStale
}

// DisconnectGit takes away all that is kept of a workspace's repository: its key, the last sync's
// file, the notices. A sync that is under way ends with ErrGitLeaseLost. seen are the ids of the
// notices that are known to whoever asks: with another one there it is ErrGitUnseen, as what a sync
// left out is told nowhere else.
func (s *Store) DisconnectGit(ctx context.Context, workspaceID string, seen []string) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// A sync has this row while it writes the log and the notice (BringFromGit): what it wrote is seen below.
		var id string
		if err := tx.QueryRow(ctx, "SELECT workspace_id::text FROM workspace_git WHERE workspace_id = $1 FOR UPDATE", workspaceID).Scan(&id); err != nil {
			return notFound(err)
		}
		var unseen bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT FROM workspace_git_left WHERE workspace_id = $1 AND id::text <> ALL (coalesce($2, '{}'::text[])))", workspaceID, seen).Scan(&unseen); err != nil {
			return err
		}
		if unseen {
			return ErrGitUnseen
		}
		_, err := tx.Exec(ctx, "DELETE FROM workspace_git WHERE workspace_id = $1", workspaceID)
		return err
	})
}

// GitNotice is what a sync left out or wrote over, in words.
type GitNotice struct {
	ID     string
	At     time.Time
	Notice json.RawMessage
	// HadFile: something is missing here, and the other side's file was kept; HasFile: it still is.
	HadFile bool
	HasFile bool
}

// GitNotices are the notices of a workspace, the newest first, without their files, which may be large.
func (s *Store) GitNotices(ctx context.Context, workspaceID string) ([]GitNotice, error) {
	rows, err := s.pool.Query(ctx, `SELECT id::text, at, notice, file_bytes IS NOT NULL, file IS NOT NULL
		FROM workspace_git_left WHERE workspace_id = $1 ORDER BY at DESC, id`, workspaceID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[GitNotice])
}

// GitNoticeFile is the other side's file of a notice; ErrNotFound: it has none, or none any more.
func (s *Store) GitNoticeFile(ctx context.Context, workspaceID, id string) (string, error) {
	var file string
	err := s.pool.QueryRow(ctx, "SELECT file FROM workspace_git_left WHERE workspace_id = $1 AND id = $2 AND file IS NOT NULL", workspaceID, id).Scan(&file)
	return file, notFound(err)
}

// DeleteOldGitKeys takes away the keys that were shown and never connected.
func (s *Store) DeleteOldGitKeys(ctx context.Context) error {
	_, err := s.pool.Exec(ctx, "DELETE FROM workspace_git WHERE connected_at IS NULL AND asked_at < now() - $1::interval", gitKeyLife)
	return err
}

// GitJob is a sync that is this server's to do until its lease runs out (RenewGit).
type GitJob struct {
	WorkspaceID string
	lease       string
	GitPlace
	GitKey
	HostKey string
	// Of the last sync that came through; Commit is empty before the first.
	Commit string
	Head   int64
	Name   string
}

const gitJobColumns = `workspace_id::text, coalesce(leased_by::text, ''), address, branch, file, public_key, private_key, host_key,
	coalesce(synced_commit, ''), coalesce(synced_head, 0), coalesce(synced_name, '')`

func scanGitJob(row pgx.Row) (GitJob, error) {
	var job GitJob
	err := row.Scan(&job.WorkspaceID, &job.lease, &job.Address, &job.Branch, &job.File, &job.Public, &job.Private, &job.HostKey, &job.Commit, &job.Head, &job.Name)
	return job, err
}

// LeaseDueGit takes the sync that has been due the longest and that no server works on; nil: none is.
func (s *Store) LeaseDueGit(ctx context.Context) (*GitJob, error) {
	job, err := scanGitJob(s.pool.QueryRow(ctx, `
		UPDATE workspace_git SET leased_by = gen_random_uuid(), leased_until = now() + $1::interval WHERE workspace_id = (
			SELECT workspace_id FROM workspace_git WHERE next_at <= now() AND (leased_until IS NULL OR leased_until < now())
			ORDER BY next_at LIMIT 1 FOR UPDATE SKIP LOCKED)
		RETURNING `+gitJobColumns, gitLease))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &job, nil
}

// LeaseGit takes the sync of one workspace, due or not: the first one, which connects it, or one
// somebody asked for. ErrNotFound, ErrGitBusy, or ErrGitFileTaken where it is the first.
func (s *Store) LeaseGit(ctx context.Context, workspaceID string) (GitJob, error) {
	job, err := scanGitJob(s.pool.QueryRow(ctx, `
		UPDATE workspace_git SET leased_by = gen_random_uuid(), leased_until = now() + $2::interval,
			next_at = CASE WHEN connected_at IS NULL THEN now() ELSE next_at END, connected_at = coalesce(connected_at, now())
		WHERE workspace_id = $1 AND (leased_until IS NULL OR leased_until < now())
		RETURNING `+gitJobColumns, workspaceID, gitLease))
	if isUnique(err) {
		return GitJob{}, ErrGitFileTaken
	}
	if errors.Is(err, pgx.ErrNoRows) {
		if _, err := s.Git(ctx, workspaceID); err != nil {
			return GitJob{}, err
		}
		return GitJob{}, ErrGitBusy
	}
	return job, notFound(err)
}

// GitNotBegun notes why a sync that somebody asked for did not begin. It counts as no try: when the
// next one is due stays. Where a server works on the workspace, that one says how it went.
func (s *Store) GitNotBegun(ctx context.Context, workspaceID, code string) error {
	_, err := s.pool.Exec(ctx, `UPDATE workspace_git SET error = $2, error_words = NULL, failing_since = coalesce(failing_since, now())
		WHERE workspace_id = $1 AND (leased_until IS NULL OR leased_until < now())`, workspaceID, code)
	return err
}

// GitToRead is a workspace's repository and key to read from it, connected or not. It is no sync,
// and is nobody's: nothing can be noted with it.
func (s *Store) GitToRead(ctx context.Context, workspaceID string) (GitJob, error) {
	job, err := scanGitJob(s.pool.QueryRow(ctx, "SELECT "+gitJobColumns+" FROM workspace_git WHERE workspace_id = $1", workspaceID))
	return job, notFound(err)
}

// leased says of a statement that changes the row of a job, "… AND leased_by = …", whether it did.
func leased(changed interface{ RowsAffected() int64 }, err error) error {
	if err == nil && changed.RowsAffected() == 0 {
		return ErrGitLeaseLost
	}
	return err
}

// held is the condition that a job is still this server's: a lease that ran out is until another takes it.
const held = " WHERE workspace_id = $1 AND leased_by = $2::uuid"

// RenewGit says that the sync is still under way.
func (s *Store) RenewGit(ctx context.Context, job GitJob) error {
	changed, err := s.pool.Exec(ctx, "UPDATE workspace_git SET leased_until = now() + $3::interval"+held, job.WorkspaceID, job.lease, gitLease)
	return leased(changed, err)
}

// ResealGit keeps the private key of a job sealed with another secret.
func (s *Store) ResealGit(ctx context.Context, job GitJob, private []byte) error {
	changed, err := s.pool.Exec(ctx, "UPDATE workspace_git SET private_key = $3"+held, job.WorkspaceID, job.lease, private)
	return leased(changed, err)
}

// GitLog is a workspace's log as a sync needs it: every entry, and the workspace's name.
type GitLog struct {
	Name    string
	Head    int64
	Entries []json.RawMessage
}

// LogForGit reads the whole log of a workspace.
func (s *Store) LogForGit(ctx context.Context, workspaceID string) (GitLog, error) {
	var log GitLog
	err := pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "SELECT name, head FROM workspaces WHERE id = $1", workspaceID).Scan(&log.Name, &log.Head); err != nil {
			return notFound(err)
		}
		rows, err := tx.Query(ctx, "SELECT entry FROM workspace_log WHERE workspace_id = $1 ORDER BY seq", workspaceID)
		if err != nil {
			return err
		}
		log.Entries, err = pgx.CollectRows(rows, pgx.RowTo[json.RawMessage])
		return err
	})
	return log, err
}

// GitHead is what a workspace's log and name are at now, without the log.
func (s *Store) GitHead(ctx context.Context, workspaceID string) (head int64, name string, err error) {
	err = s.pool.QueryRow(ctx, "SELECT head, name FROM workspaces WHERE id = $1", workspaceID).Scan(&head, &name)
	return head, name, notFound(err)
}

// GitSyncedFile is the file as it was in the last sync that came through; "" before the first.
func (s *Store) GitSyncedFile(ctx context.Context, workspaceID string) (string, error) {
	var file string
	err := s.pool.QueryRow(ctx, "SELECT coalesce(synced_file, '') FROM workspace_git WHERE workspace_id = $1", workspaceID).Scan(&file)
	return file, notFound(err)
}

// FromGit is what a sync brings in from the other side.
type FromGit struct {
	Entries []json.RawMessage
	// Replace: the other side started over, and the entries are the whole log from now on.
	Replace bool
	// Notice tells what was left out or written over; none: nothing was. File is the other side's
	// file, where something was left out.
	Notice json.RawMessage
	File   string
}

// BringFromGit adds what came from git to a workspace's log, after the entry numbered after, and
// keeps the notice with it: both or neither, as what was left out is told once. The entries are
// nobody's of this server. It gives the new head; ErrStale where the log has newer entries.
func (s *Store) BringFromGit(ctx context.Context, job GitJob, after int64, from FromGit) (int64, error) {
	var head int64
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// The workspace's row first, as an append of a person has it.
		err := tx.QueryRow(ctx, "UPDATE workspaces SET head = head + $3 WHERE id = $1 AND head = $2 RETURNING head", job.WorkspaceID, after, len(from.Entries)).Scan(&head)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrStale
		}
		if err != nil {
			return err
		}
		if err := leased(tx.Exec(ctx, "UPDATE workspace_git SET leased_until = now() + $3::interval"+held, job.WorkspaceID, job.lease, gitLease)); err != nil {
			return err
		}
		if from.Replace {
			if _, err := tx.Exec(ctx, "DELETE FROM workspace_log WHERE workspace_id = $1", job.WorkspaceID); err != nil {
				return err
			}
		}
		entries := make([]string, len(from.Entries))
		for i, entry := range from.Entries {
			entries[i] = string(entry)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO workspace_log (workspace_id, seq, entry, from_git)
			SELECT $1, $2 + n, entry::jsonb, true FROM unnest($3::text[]) WITH ORDINALITY AS come (entry, n)`, job.WorkspaceID, after, entries); err != nil {
			return err
		}
		if from.Notice == nil {
			return nil
		}
		return keepNotice(ctx, tx, job.WorkspaceID, from)
	})
	return head, err
}

// keepNotice keeps a notice, and of those before it the newest, with as many of their files as fit.
func keepNotice(ctx context.Context, tx pgx.Tx, workspaceID string, from FromGit) error {
	if _, err := tx.Exec(ctx, `INSERT INTO workspace_git_left (workspace_id, at, notice, file, file_bytes)
		VALUES ($1, clock_timestamp(), $2, nullif($3, ''), nullif(octet_length($3), 0))`, workspaceID, string(from.Notice), from.File); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM workspace_git_left WHERE id IN (
		SELECT id FROM workspace_git_left WHERE workspace_id = $1 ORDER BY at DESC, id OFFSET $2)`, workspaceID, gitNotices); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE workspace_git_left SET file = NULL WHERE id IN (
		SELECT id FROM (SELECT id, sum(file_bytes) OVER (ORDER BY at DESC, id) AS together FROM workspace_git_left WHERE workspace_id = $1 AND file IS NOT NULL) kept
		WHERE together > $2)`, workspaceID, gitNoticeFiles)
	return err
}

// GitSynced is what both sides had when a sync came through: what is empty stays as it was.
type GitSynced struct {
	Commit string
	File   string
	Name   string
	// Head is the newest entry that was in it.
	Head int64
}

// GitDone notes that a sync came through, and gives the lease back.
func (s *Store) GitDone(ctx context.Context, job GitJob, synced GitSynced) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Nobody appends between the look at the head and the next time that comes of it.
		var head int64
		var name string
		if err := tx.QueryRow(ctx, "SELECT head, name FROM workspaces WHERE id = $1 FOR UPDATE", job.WorkspaceID).Scan(&head, &name); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrGitLeaseLost
			}
			return err
		}
		return leased(tx.Exec(ctx, `UPDATE workspace_git SET synced_at = now(), synced_head = $3,
			synced_commit = coalesce(nullif($4, ''), synced_commit), synced_file = coalesce(nullif($5, ''), synced_file), synced_name = coalesce(nullif($6, ''), synced_name),
			next_at = now() + CASE WHEN more THEN $9::interval ELSE $10::interval END, waiting_since = CASE WHEN more THEN now() END,
			leased_by = NULL, leased_until = NULL, other_host_key = NULL, failing_since = NULL, tries = 0, error = NULL, error_words = NULL
			FROM (SELECT $7::bigint > $3::bigint OR $8 IS DISTINCT FROM coalesce(nullif($6, ''), (SELECT synced_name FROM workspace_git WHERE workspace_id = $1::uuid)) AS more) since`+held,
			job.WorkspaceID, job.lease, synced.Head, synced.Commit, synced.File, synced.Name, head, name, gitQuiet, gitLongest))
	})
}

// GitFailure is why a sync did not come through.
type GitFailure struct {
	// Code is a word of internal/gitsync, Words what the other side said, fit to show.
	Code  string
	Words string
	// OtherHostKey: the host shows this key, which nobody accepted. No sync is due until somebody does.
	OtherHostKey string
}

// GitFailed notes why a sync did not come through and when it is tried again, and gives the lease
// back. Where it was the first, the workspace is not connected.
func (s *Store) GitFailed(ctx context.Context, job GitJob, failure GitFailure) error {
	changed, err := s.pool.Exec(ctx, `UPDATE workspace_git SET error = $3, error_words = nullif($4, ''), other_host_key = nullif($5, ''),
		failing_since = coalesce(failing_since, now()), tries = tries + 1,
		connected_at = CASE WHEN synced_at IS NOT NULL THEN connected_at END,
		next_at = CASE WHEN synced_at IS NOT NULL AND $5 = '' THEN now() + least($6::interval * power(2, least(tries, 20)), $7::interval) END,
		leased_by = NULL, leased_until = NULL`+held, job.WorkspaceID, job.lease, failure.Code, failure.Words, failure.OtherHostKey, gitRetry, gitRetryLongest)
	return leased(changed, err)
}

// gitWaits notes, with a change of a workspace, that it is to go to its repository soon. While
// syncs fail the next try stays when it is, and none is due where a person has to act first.
func gitWaits(ctx context.Context, tx pgx.Tx, workspaceID string) error {
	_, err := tx.Exec(ctx, `UPDATE workspace_git SET waiting_since = coalesce(waiting_since, now()),
		next_at = least(now() + $2::interval, coalesce(waiting_since, now()) + $3::interval)
		WHERE workspace_id = $1 AND synced_at IS NOT NULL AND tries = 0`, workspaceID, gitQuiet, gitLongest)
	return err
}
