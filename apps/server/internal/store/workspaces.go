package store

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	RoleOwner  = "owner"
	RoleEditor = "editor"
	RoleViewer = "viewer"
)

// Workspace is a workspace as one of its members sees it.
type Workspace struct {
	ID   string
	Name string
	// Role is the asking member's.
	Role string
	// Head is the number of the newest entry of its log.
	Head      int64
	CreatedAt time.Time
	// OpenedAt is when the asking member opened it last; nil when they never did.
	OpenedAt *time.Time
	// Starred: it is a favourite of the asking member's.
	Starred bool
	// Owner names who owns it: the first owner's name, or their address when they have none.
	Owner string
	// SpaceID and SpaceName are the space it is in (J133); nil when it is in none.
	SpaceID   *string
	SpaceName *string
}

type Member struct {
	UserID string
	Email  string
	Name   string
	Role   string
}

// createWorkspace makes a workspace that the user owns, in a space (spaceID) or in none ("").
func createWorkspace(ctx context.Context, tx pgx.Tx, ownerID, name, spaceID string) (Workspace, error) {
	workspace := Workspace{Name: name, Role: RoleOwner}
	err := tx.QueryRow(ctx, `
		WITH made AS (INSERT INTO workspaces (name, space_id) VALUES ($1, nullif($2, '')::uuid) RETURNING id, created_at, space_id)
		SELECT made.id::text, made.created_at, made.space_id::text, sp.name FROM made LEFT JOIN spaces sp ON sp.id = made.space_id`,
		name, spaceID).Scan(&workspace.ID, &workspace.CreatedAt, &workspace.SpaceID, &workspace.SpaceName)
	if err != nil {
		return Workspace{}, notFound(err)
	}
	if _, err := tx.Exec(ctx, "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", workspace.ID, ownerID); err != nil {
		return Workspace{}, err
	}
	err = tx.QueryRow(ctx, "SELECT coalesce(nullif(name, ''), email) FROM users WHERE id = $1", ownerID).Scan(&workspace.Owner)
	return workspace, err
}

// CreateWorkspace makes a workspace that the user owns, in a space (J133) or in none ("").
// Whether the user may add to that space is the caller's to ask first (Space).
func (s *Store) CreateWorkspace(ctx context.Context, ownerID, name, spaceID string) (Workspace, error) {
	var workspace Workspace
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		workspace, err = createWorkspace(ctx, tx, ownerID, name, spaceID)
		return err
	})
	return workspace, err
}

// rankOf is what a role may do as a number, each more than the one before.
const rankOf = `CASE role WHEN 'owner' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END`

// memberships are the workspaces a user ($1) is a member of (id) with the role that gives them: of
// the workspace itself, and of its space (J133).
const memberships = `SELECT workspace_id AS id, role FROM workspace_members WHERE user_id = $1
		UNION ALL
		SELECT w.id, s.role FROM space_members s JOIN workspaces w ON w.space_id = s.space_id WHERE s.user_id = $1`

// access is every workspace a user ($1) may open (id), with their role in it (role): the highest
// of what the workspace gives them as a member of its own, what its space gives them (J133) and
// what its view link gives them (J137). The one place that says where a role comes from: the
// list, one workspace and Role read it.
const access = `(SELECT id, (array_agg(role ORDER BY ` + rankOf + ` DESC))[1] AS role FROM (
		` + memberships + `
		UNION ALL
		SELECT l.workspace_id, l.role FROM workspace_link_viewers v JOIN workspace_links l ON l.id = v.link_id WHERE v.user_id = $1
	) given GROUP BY id)`

// What a member sees of a workspace: with their own marks (Home, J132), who owns it and its space.
const workspaceColumns = `w.id::text, w.name, m.role, w.head, w.created_at, k.opened_at, k.starred_at IS NOT NULL,
	coalesce((SELECT coalesce(nullif(u.name, ''), u.email) FROM workspace_members o JOIN users u ON u.id = o.user_id
		WHERE o.workspace_id = w.id AND o.role = 'owner' ORDER BY o.added_at, u.created_at, u.id LIMIT 1), ''),
	w.space_id::text, sp.name`
const workspaceOfMember = ` FROM workspaces w JOIN ` + access + ` m ON m.id = w.id
	LEFT JOIN spaces sp ON sp.id = w.space_id
	LEFT JOIN workspace_marks k ON k.workspace_id = w.id AND k.user_id = $1`

// Workspaces lists the workspaces a user may open, as a member of each or of its space, in the
// order they were made.
func (s *Store) Workspaces(ctx context.Context, userID string) ([]Workspace, error) {
	rows, err := s.pool.Query(ctx, "SELECT "+workspaceColumns+workspaceOfMember+" ORDER BY w.created_at, w.id", userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Workspace])
}

// ChangedWorkspace is a workspace with when its log got its newest entry, or when it was made.
type ChangedWorkspace struct {
	Workspace
	ChangedAt time.Time
}

// WorkspacesByChange lists the workspaces a user may open, the one that changed last first.
func (s *Store) WorkspacesByChange(ctx context.Context, userID string) ([]ChangedWorkspace, error) {
	rows, err := s.pool.Query(ctx, "SELECT "+workspaceColumns+`,
		coalesce((SELECT l.at FROM workspace_log l WHERE l.workspace_id = w.id AND l.seq = w.head), w.created_at) AS changed`+
		workspaceOfMember+" ORDER BY changed DESC, w.id", userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[ChangedWorkspace])
}

// Role is what a user may do in a workspace: owner, editor or viewer; ErrNotFound for anybody
// who is neither a member of it nor of its space. Every question of who may do what in one
// workspace comes here or to Workspace, the requests of the API and its room (J134) alike, and
// both read access: a member of the workspace itself, or of its space (J133), the higher role
// of the two.
func (s *Store) Role(ctx context.Context, workspaceID, userID string) (string, error) {
	var role string
	err := s.pool.QueryRow(ctx, "SELECT m.role FROM "+access+" m WHERE m.id = $2", userID, workspaceID).Scan(&role)
	return role, notFound(err)
}

// IsMember says whether a user is a member of a workspace or of its space, and not only somebody
// who opened its view link (J137).
func (s *Store) IsMember(ctx context.Context, workspaceID, userID string) (bool, error) {
	var member bool
	err := s.pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM ("+memberships+") m WHERE m.id = $2)", userID, workspaceID).Scan(&member)
	return member, notFound(err)
}

// Workspace gives a workspace to whoever may open it, with their role (Role): ErrNotFound for
// anybody else.
func (s *Store) Workspace(ctx context.Context, userID, id string) (Workspace, error) {
	var workspace Workspace
	err := s.pool.QueryRow(ctx, "SELECT "+workspaceColumns+workspaceOfMember+" WHERE w.id = $2", userID, id).
		Scan(&workspace.ID, &workspace.Name, &workspace.Role, &workspace.Head, &workspace.CreatedAt, &workspace.OpenedAt, &workspace.Starred, &workspace.Owner,
			&workspace.SpaceID, &workspace.SpaceName)
	return workspace, notFound(err)
}

// MoveWorkspace puts a workspace into a space, or into none (""): its members keep what the
// workspace gives them, those of the space it leaves lose what that gave them (J133). Whether
// the mover may is the caller's to ask first. It gives the workspace as the mover sees it now.
func (s *Store) MoveWorkspace(ctx context.Context, userID, workspaceID, spaceID string) (Workspace, error) {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		changed, err := tx.Exec(ctx, "UPDATE workspaces SET space_id = nullif($2, '')::uuid WHERE id = $1", workspaceID, spaceID)
		if err != nil {
			return notFound(err)
		}
		if changed.RowsAffected() == 0 {
			return ErrNotFound
		}
		return forgetMarks(ctx, tx, []string{workspaceID})
	})
	if err != nil {
		return Workspace{}, err
	}
	return s.Workspace(ctx, userID, workspaceID)
}

// forgetMarks takes away the marks of Home (J132) on these workspaces of whoever may not open
// them any more: they go with the access, as they went with a membership before spaces.
func forgetMarks(ctx context.Context, tx pgx.Tx, workspaceIDs []string) error {
	_, err := tx.Exec(ctx, `
		DELETE FROM workspace_marks k WHERE k.workspace_id = ANY($1::uuid[])
		AND NOT EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = k.workspace_id AND m.user_id = k.user_id)
		AND NOT EXISTS (SELECT 1 FROM workspaces w JOIN space_members s ON s.space_id = w.space_id WHERE w.id = k.workspace_id AND s.user_id = k.user_id)
		AND NOT EXISTS (SELECT 1 FROM workspace_links l JOIN workspace_link_viewers v ON v.link_id = l.id WHERE l.workspace_id = k.workspace_id AND v.user_id = k.user_id)`,
		workspaceIDs)
	return err
}

// MarkOpened notes that a member opened a workspace now, and gives that time.
func (s *Store) MarkOpened(ctx context.Context, userID, workspaceID string) (time.Time, error) {
	var at time.Time
	err := s.pool.QueryRow(ctx, `
		INSERT INTO workspace_marks (workspace_id, user_id, opened_at) VALUES ($1, $2, clock_timestamp())
		ON CONFLICT (user_id, workspace_id) DO UPDATE SET opened_at = excluded.opened_at
		RETURNING opened_at`, workspaceID, userID).Scan(&at)
	return at, notFound(err)
}

// Star makes a workspace a favourite of a member's, or no longer one. Twice is once: a star
// that is there keeps the time it was put on.
func (s *Store) Star(ctx context.Context, userID, workspaceID string, starred bool) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO workspace_marks (workspace_id, user_id, starred_at) VALUES ($1, $2, CASE WHEN $3::boolean THEN now() END)
		ON CONFLICT (user_id, workspace_id) DO UPDATE
		SET starred_at = CASE WHEN $3::boolean THEN coalesce(workspace_marks.starred_at, now()) END`, workspaceID, userID, starred)
	return notFound(err)
}

func (s *Store) RenameWorkspace(ctx context.Context, id, name string) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "UPDATE workspaces SET name = $2 WHERE id = $1", id, name); err != nil {
			return err
		}
		return gitWaits(ctx, tx, id)
	})
}

// DeleteWorkspace takes a workspace away, with its log and its members.
func (s *Store) DeleteWorkspace(ctx context.Context, id string) error {
	_, err := s.pool.Exec(ctx, "DELETE FROM workspaces WHERE id = $1", id)
	return err
}

// Members lists who a workspace is shared with, in the order they joined.
func (s *Store) Members(ctx context.Context, workspaceID string) ([]Member, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT u.id::text, u.email, u.name, m.role FROM workspace_members m JOIN users u ON u.id = m.user_id
		WHERE m.workspace_id = $1 ORDER BY m.added_at, u.created_at, u.id`, workspaceID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Member])
}

// AddMember shares a workspace with the user of an e-mail address: ErrNotFound when there is
// no such user, ErrExists when they are a member already.
func (s *Store) AddMember(ctx context.Context, workspaceID, email, role string) (Member, error) {
	var member Member
	err := s.pool.QueryRow(ctx, `
		WITH who AS (SELECT id, email, name FROM users WHERE email = $2),
		added AS (INSERT INTO workspace_members (workspace_id, user_id, role) SELECT $1, id, $3 FROM who RETURNING user_id)
		SELECT who.id::text, who.email, who.name, $3 FROM who JOIN added ON added.user_id = who.id`,
		workspaceID, email, role).Scan(&member.UserID, &member.Email, &member.Name, &member.Role)
	if isUnique(err) {
		return Member{}, ErrExists
	}
	return member, notFound(err)
}

// SetMemberRole changes what a member may do; role "" takes them out of the workspace. A
// workspace keeps an owner (ErrLastOne); ErrNotFound when the user is no member.
func (s *Store) SetMemberRole(ctx context.Context, workspaceID, userID, role string) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// One change of the members at a time, so two owners cannot both leave.
		if _, err := tx.Exec(ctx, "SELECT 1 FROM workspaces WHERE id = $1 FOR UPDATE", workspaceID); err != nil {
			return err
		}
		statement := "UPDATE workspace_members SET role = $3 WHERE workspace_id = $1 AND user_id = $2"
		args := []any{workspaceID, userID, role}
		if role == "" {
			statement, args = "DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2", args[:2]
		}
		changed, err := tx.Exec(ctx, statement, args...)
		if err != nil {
			return notFound(err)
		}
		if changed.RowsAffected() == 0 {
			return ErrNotFound
		}
		var owners int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM workspace_members WHERE workspace_id = $1 AND role = 'owner'", workspaceID).Scan(&owners); err != nil {
			return err
		}
		if owners == 0 {
			return ErrLastOne
		}
		if role == "" {
			return forgetMarks(ctx, tx, []string{workspaceID})
		}
		return nil
	})
}

// LogEntry is one entry of a workspace's change log.
type LogEntry struct {
	Seq int64
	At  time.Time
	// By is the user who wrote it; empty when that user is gone, or it came from git.
	By string
	// Name is what that user is called now: their name, else their address; empty when they are gone.
	Name  string
	Entry json.RawMessage
	// FromGit: it came from the file in a git repository (J199). This says so, never the name.
	FromGit bool
	// Token is the access token an agent wrote it with (J201), by its id; empty when none was.
	Token string
}

// selectLog reads the log of a workspace ($1) after the entry numbered $2, as LogEntry has it.
const selectLog = `SELECT l.seq, l.at, coalesce(l.user_id::text, ''), coalesce(nullif(u.name, ''), u.email, ''), l.entry, l.from_git, coalesce(l.access_token_id::text, '')
	FROM workspace_log l LEFT JOIN users u ON u.id = l.user_id
	WHERE l.workspace_id = $1 AND l.seq > $2 ORDER BY l.seq`

// Log reads the entries of a workspace's log that come after the one numbered after, in
// order, and the number of the newest entry.
func (s *Store) Log(ctx context.Context, workspaceID string, after int64) (head int64, entries []LogEntry, err error) {
	// Head and entries from one moment: an append in between would show a head without its entries.
	err = pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "SELECT head FROM workspaces WHERE id = $1", workspaceID).Scan(&head); err != nil {
			return notFound(err)
		}
		rows, err := tx.Query(ctx, selectLog, workspaceID, after)
		if err != nil {
			return err
		}
		entries, err = pgx.CollectRows(rows, pgx.RowToStructByPos[LogEntry])
		return err
	})
	return head, entries, err
}

// ErrTooLarge: a log is larger than who asks for it takes.
var ErrTooLarge = errors.New("the log is too large")

// LogWithin reads the whole log of a workspace, or gives ErrTooLarge once its entries weigh more than
// that many bytes: it is not in memory by then.
func (s *Store) LogWithin(ctx context.Context, workspaceID string, most int64) ([]LogEntry, error) {
	rows, err := s.pool.Query(ctx, selectLog, workspaceID, 0)
	if err != nil {
		return nil, notFound(err)
	}
	defer rows.Close()
	var entries []LogEntry
	for rows.Next() {
		entry, err := pgx.RowToStructByPos[LogEntry](rows)
		if err != nil {
			return nil, err
		}
		if most -= int64(len(entry.Entry)); most < 0 {
			return nil, ErrTooLarge
		}
		entries = append(entries, entry)
	}
	return entries, rows.Err()
}

// LogSize is how much the entries of a workspace's log weigh, in bytes, as LogWithin counts them.
func (s *Store) LogSize(ctx context.Context, workspaceID string) (size int64, err error) {
	err = s.pool.QueryRow(ctx, "SELECT coalesce(sum(octet_length(entry::text)), 0) FROM workspace_log WHERE workspace_id = $1", workspaceID).Scan(&size)
	return size, err
}

// Append adds entries to a workspace's log, after the entry numbered after. It gives the new
// head. When the log has newer entries than that, it gives ErrStale with the log's head, unless
// it holds the first of the entries already right after after, and nothing beyond those it
// holds: sent again, because the answer to them got lost (a reload), maybe with more that
// waited behind them. Those it holds it takes without adding them twice, the rest it appends,
// and it gives the head right after all of them, as the first time: the sender then learns of
// what came since, as ever. kept: the number of the entry after which the new ones begin (so
// head when nothing was new).
func (s *Store) Append(ctx context.Context, workspaceID, userID string, after int64, entries []json.RawMessage) (head, kept int64, err error) {
	return s.append(ctx, workspaceID, userID, nil, after, entries)
}

// ErrNoRight: who writes may not, or not any more.
var ErrNoRight = errors.New("no right to change the workspace")

// AppendWithToken is Append by an agent with an access token (J201). Its call began a while ago: in the moment
// it writes the token must still be good, and its user edit the workspace, else it gives
// ErrNoRight and nothing is written.
func (s *Store) AppendWithToken(ctx context.Context, workspaceID, userID, tokenID string, after int64, entries []json.RawMessage) (head, kept int64, err error) {
	return s.append(ctx, workspaceID, userID, &tokenID, after, entries)
}

func (s *Store) append(ctx context.Context, workspaceID, userID string, tokenID *string, after int64, entries []json.RawMessage) (head, kept int64, err error) {
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// The row of the workspace is the lock: appends to one log come one after the other.
		err := tx.QueryRow(ctx, "UPDATE workspaces SET head = head + $3 WHERE id = $1 AND head = $2 RETURNING head", workspaceID, after, len(entries)).Scan(&head)
		from, rest := after, entries
		if errors.Is(err, pgx.ErrNoRows) {
			// Locked as well: what the log holds stays so until the rest is appended.
			if err := tx.QueryRow(ctx, "SELECT head FROM workspaces WHERE id = $1 FOR UPDATE", workspaceID).Scan(&head); err != nil {
				return notFound(err)
			}
			held, err := heldAfter(ctx, tx, workspaceID, after, head, entries)
			if err != nil {
				return err
			}
			if held == 0 {
				return ErrStale
			}
			from, rest = after+held, entries[held:]
			head = after + int64(len(entries))
			kept = from
			if len(rest) == 0 {
				return nil
			}
			// The log holds nothing beyond the ones it has (from is its head): the rest goes on from there.
			if _, err := tx.Exec(ctx, "UPDATE workspaces SET head = $2 WHERE id = $1", workspaceID, head); err != nil {
				return err
			}
		} else if err != nil {
			return err
		}
		kept = from
		if tokenID != nil {
			// After the row of the workspace: what was taken away while this waited for it counts.
			var role string
			err := tx.QueryRow(ctx, "SELECT m.role FROM "+access+` m WHERE m.id = $2 AND EXISTS (
				SELECT 1 FROM access_tokens t JOIN users u ON u.id = t.user_id
				WHERE t.id = $3 AND t.user_id = $1 AND t.expires_at > now() AND u.disabled_at IS NULL)`, userID, workspaceID, *tokenID).Scan(&role)
			if errors.Is(err, pgx.ErrNoRows) || err == nil && role == RoleViewer {
				return ErrNoRight
			}
			if err != nil {
				return err
			}
		}
		batch := &pgx.Batch{}
		for i, entry := range rest {
			// A string, not []byte: without prepared statements (a pooler in transaction mode)
			// pgx sends []byte as bytea, which jsonb refuses.
			batch.Queue("INSERT INTO workspace_log (workspace_id, seq, user_id, entry, access_token_id) VALUES ($1, $2, $3, $4, $5)", workspaceID, from+int64(i)+1, userID, string(entry), tokenID)
		}
		if err := tx.SendBatch(ctx, batch).Close(); err != nil {
			return err
		}
		return gitWaits(ctx, tx, workspaceID)
	})
	return head, kept, err
}

// heldAfter says how many of the entries the log holds already right after the entry numbered
// after, by their ids, the one thing of an entry the server reads: its entries after that one,
// all of them (up to head) or as many as were sent, must be the first of the entries, in that
// order. 0: none, or not those. An entry without an id is never one sent again; nobody can tell
// it is the same. The browser's database and a folder say the same (`heldAlready` in the web
// app's browserServer.ts).
func heldAfter(ctx context.Context, tx pgx.Tx, workspaceID string, after, head int64, entries []json.RawMessage) (int64, error) {
	count := min(int64(len(entries)), head-after)
	if count <= 0 {
		return 0, nil
	}
	rows, err := tx.Query(ctx, "SELECT CASE WHEN jsonb_typeof(entry->'id') = 'string' THEN entry->>'id' END FROM workspace_log WHERE workspace_id = $1 AND seq > $2 AND seq <= $3 ORDER BY seq", workspaceID, after, after+count)
	if err != nil {
		return 0, err
	}
	held, err := pgx.CollectRows(rows, pgx.RowTo[*string])
	// Fewer: a "Start over" took them, and its entry has no id.
	if err != nil || int64(len(held)) != count {
		return 0, err
	}
	for i, id := range held {
		var sent struct {
			ID *string `json:"id"`
		}
		if json.Unmarshal(entries[i], &sent) != nil || sent.ID == nil || id == nil || *id != *sent.ID {
			return 0, nil
		}
	}
	return count, nil
}

// ClearLog deletes every entry of a workspace's log and puts one in their place that says so.
// The numbers go on, so nobody can append after an entry that is gone. It gives the new head.
func (s *Store) ClearLog(ctx context.Context, workspaceID, userID string) (int64, error) {
	var head int64
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "UPDATE workspaces SET head = head + 1 WHERE id = $1 RETURNING head", workspaceID).Scan(&head); err != nil {
			return notFound(err)
		}
		if _, err := tx.Exec(ctx, "DELETE FROM workspace_log WHERE workspace_id = $1", workspaceID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO workspace_log (workspace_id, seq, user_id, entry) VALUES ($1, $2, $3, '{"type": "cleared"}')`, workspaceID, head, userID); err != nil {
			return err
		}
		return gitWaits(ctx, tx, workspaceID)
	})
	return head, err
}
