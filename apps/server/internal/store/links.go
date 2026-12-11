package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

// The kinds of a link to a workspace (J137).
const (
	// LinkView lets whoever opens it look at the workspace while the link is on.
	LinkView = "view"
	// LinkInvite makes whoever opens it a member, with the link's role.
	LinkInvite = "invite"
)

type Link struct {
	Kind      string
	Role      string
	Token     string
	CreatedAt time.Time
}

// Links lists the links a workspace has: none, one or one of each kind.
func (s *Store) Links(ctx context.Context, workspaceID string) ([]Link, error) {
	rows, err := s.pool.Query(ctx, "SELECT kind, role, token, created_at FROM workspace_links WHERE workspace_id = $1 ORDER BY kind DESC", workspaceID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Link])
}

// MakeLink gives a workspace a new link of a kind, in place of the one it had: the old token
// leads nowhere any more, and whoever opened an old view link may no longer look.
func (s *Store) MakeLink(ctx context.Context, workspaceID, kind, role, token string) (Link, error) {
	link := Link{Kind: kind, Role: role, Token: token}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "DELETE FROM workspace_links WHERE workspace_id = $1 AND kind = $2", workspaceID, kind); err != nil {
			return err
		}
		err := tx.QueryRow(ctx, "INSERT INTO workspace_links (workspace_id, kind, role, token) VALUES ($1, $2, $3, $4) RETURNING created_at",
			workspaceID, kind, role, token).Scan(&link.CreatedAt)
		if err != nil {
			return err
		}
		return forgetMarks(ctx, tx, []string{workspaceID})
	})
	return link, err
}

// SetLinkRole changes the role an invite link gives to whoever opens it from now on.
// ErrNotFound when the workspace has no such link.
func (s *Store) SetLinkRole(ctx context.Context, workspaceID, kind, role string) error {
	changed, err := s.pool.Exec(ctx, "UPDATE workspace_links SET role = $3 WHERE workspace_id = $1 AND kind = $2", workspaceID, kind, role)
	if err == nil && changed.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

// DropLink turns a link off: ErrNotFound when the workspace has none of that kind.
func (s *Store) DropLink(ctx context.Context, workspaceID, kind string) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		changed, err := tx.Exec(ctx, "DELETE FROM workspace_links WHERE workspace_id = $1 AND kind = $2", workspaceID, kind)
		if err != nil {
			return err
		}
		if changed.RowsAffected() == 0 {
			return ErrNotFound
		}
		return forgetMarks(ctx, tx, []string{workspaceID})
	})
}

// FollowLink gives a user what a link gives, and the id of its workspace: the view link a look
// at it, the invite link a membership with its role. A member keeps a higher role than the
// link's. ErrNotFound when no link has this token.
func (s *Store) FollowLink(ctx context.Context, userID, token string) (string, error) {
	var workspaceID string
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var linkID, kind, role string
		err := tx.QueryRow(ctx, "SELECT id::text, workspace_id::text, kind, role FROM workspace_links WHERE token = $1", token).
			Scan(&linkID, &workspaceID, &kind, &role)
		if err != nil {
			return notFound(err)
		}
		if kind == LinkView {
			_, err = tx.Exec(ctx, "INSERT INTO workspace_link_viewers (link_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", linkID, userID)
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)
			ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = excluded.role
			WHERE (CASE workspace_members.role WHEN 'owner' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END)
				< (CASE excluded.role WHEN 'owner' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END)`,
			workspaceID, userID, role)
		return err
	})
	return workspaceID, err
}
