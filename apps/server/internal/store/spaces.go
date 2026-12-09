package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

// Space is a space (J132) as one of its members sees it: a team's workspaces under one name.
type Space struct {
	ID   string
	Name string
	// Role is the asking member's.
	Role      string
	CreatedAt time.Time
}

// CreateSpace makes a space that the user owns.
func (s *Store) CreateSpace(ctx context.Context, ownerID, name string) (Space, error) {
	space := Space{Name: name, Role: RoleOwner}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "INSERT INTO spaces (name) VALUES ($1) RETURNING id::text, created_at", name).Scan(&space.ID, &space.CreatedAt); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, "INSERT INTO space_members (space_id, user_id, role) VALUES ($1, $2, 'owner')", space.ID, ownerID)
		return err
	})
	return space, err
}

const spaceOfMember = ` FROM spaces s JOIN space_members m ON m.space_id = s.id AND m.user_id = $1`

// Spaces lists the spaces a user is a member of, by name.
func (s *Store) Spaces(ctx context.Context, userID string) ([]Space, error) {
	rows, err := s.pool.Query(ctx, "SELECT s.id::text, s.name, m.role, s.created_at"+spaceOfMember+" ORDER BY lower(s.name), s.created_at, s.id", userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Space])
}

// Space gives a space to one of its members, with their role: ErrNotFound for anybody else.
func (s *Store) Space(ctx context.Context, userID, id string) (Space, error) {
	var space Space
	err := s.pool.QueryRow(ctx, "SELECT s.id::text, s.name, m.role, s.created_at"+spaceOfMember+" WHERE s.id = $2", userID, id).
		Scan(&space.ID, &space.Name, &space.Role, &space.CreatedAt)
	return space, notFound(err)
}

func (s *Store) RenameSpace(ctx context.Context, id, name string) error {
	_, err := s.pool.Exec(ctx, "UPDATE spaces SET name = $2 WHERE id = $1", id, name)
	return err
}

// SpaceWorkspaces gives the ids of the workspaces in a space.
func (s *Store) SpaceWorkspaces(ctx context.Context, spaceID string) ([]string, error) {
	rows, err := s.pool.Query(ctx, "SELECT id::text FROM workspaces WHERE space_id = $1 ORDER BY created_at, id", spaceID)
	if err != nil {
		return nil, notFound(err)
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// DeleteSpace takes a space away with its members; its workspaces stay, in no space, with
// their own members. It gives the ids of those workspaces: what the space gave on them is gone.
func (s *Store) DeleteSpace(ctx context.Context, id string) ([]string, error) {
	var left []string
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, "UPDATE workspaces SET space_id = NULL WHERE space_id = $1 RETURNING id::text", id)
		if err != nil {
			return notFound(err)
		}
		if left, err = pgx.CollectRows(rows, pgx.RowTo[string]); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "DELETE FROM spaces WHERE id = $1", id); err != nil {
			return err
		}
		return forgetMarks(ctx, tx, left)
	})
	return left, err
}

// SpaceMembers lists the members of a space, in the order they joined.
func (s *Store) SpaceMembers(ctx context.Context, spaceID string) ([]Member, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT u.id::text, u.email, u.name, m.role FROM space_members m JOIN users u ON u.id = m.user_id
		WHERE m.space_id = $1 ORDER BY m.added_at, u.created_at, u.id`, spaceID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Member])
}

// AddSpaceMember adds the user of an e-mail address to a space: ErrNotFound when there is no
// such user, ErrExists when they are a member already.
func (s *Store) AddSpaceMember(ctx context.Context, spaceID, email, role string) (Member, error) {
	var member Member
	err := s.pool.QueryRow(ctx, `
		WITH who AS (SELECT id, email, name FROM users WHERE email = $2),
		added AS (INSERT INTO space_members (space_id, user_id, role) SELECT $1, id, $3 FROM who RETURNING user_id)
		SELECT who.id::text, who.email, who.name, $3 FROM who JOIN added ON added.user_id = who.id`,
		spaceID, email, role).Scan(&member.UserID, &member.Email, &member.Name, &member.Role)
	if isUnique(err) {
		return Member{}, ErrExists
	}
	return member, notFound(err)
}

// SetSpaceMemberRole changes what a member of a space may do; role "" takes them out of it, and
// with that out of its workspaces but those they are a member of themselves. A space keeps an
// owner (ErrLastOne); ErrNotFound when the user is no member.
func (s *Store) SetSpaceMemberRole(ctx context.Context, spaceID, userID, role string) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// One change of the members at a time, so two owners cannot both leave.
		if _, err := tx.Exec(ctx, "SELECT 1 FROM spaces WHERE id = $1 FOR UPDATE", spaceID); err != nil {
			return notFound(err)
		}
		statement := "UPDATE space_members SET role = $3 WHERE space_id = $1 AND user_id = $2"
		args := []any{spaceID, userID, role}
		if role == "" {
			statement, args = "DELETE FROM space_members WHERE space_id = $1 AND user_id = $2", args[:2]
		}
		changed, err := tx.Exec(ctx, statement, args...)
		if err != nil {
			return notFound(err)
		}
		if changed.RowsAffected() == 0 {
			return ErrNotFound
		}
		var owners int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM space_members WHERE space_id = $1 AND role = 'owner'", spaceID).Scan(&owners); err != nil {
			return err
		}
		if owners == 0 {
			return ErrLastOne
		}
		if role != "" {
			return nil
		}
		rows, err := tx.Query(ctx, "SELECT id::text FROM workspaces WHERE space_id = $1", spaceID)
		if err != nil {
			return err
		}
		in, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return err
		}
		return forgetMarks(ctx, tx, in)
	})
}
