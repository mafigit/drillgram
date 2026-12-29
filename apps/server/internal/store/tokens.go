package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

// AccessToken lets an agent in without an open tab (J201), with the rights of the person who made it.
type AccessToken struct {
	ID   string
	Name string
	// MayChange: it may change what its person may change; else it only reads.
	MayChange bool
	CreatedAt time.Time
	ExpiresAt time.Time
	// LastUsedAt is right to a minute; nil when it never was.
	LastUsedAt *time.Time
}

const tokenColumns = "id::text, name, may_change, created_at, expires_at, last_used_at"

// MaxAccessTokens is how many tokens somebody has at most, those that ended with them.
const MaxAccessTokens = 50

// AccessTokens lists the tokens of a user, the newest first.
func (s *Store) AccessTokens(ctx context.Context, userID string) ([]AccessToken, error) {
	rows, err := s.pool.Query(ctx, "SELECT "+tokenColumns+" FROM access_tokens WHERE user_id = $1 ORDER BY created_at DESC, id", userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[AccessToken])
}

// CreateAccessToken keeps a token of a user's, of which the table gets the hash: ErrExists when they
// have MaxAccessTokens already.
func (s *Store) CreateAccessToken(ctx context.Context, userID, name, token string, mayChange bool, life time.Duration) (AccessToken, error) {
	var made AccessToken
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// One at a time for a user, so that two together do not go over the most there may be.
		if _, err := tx.Exec(ctx, "SELECT 1 FROM users WHERE id = $1 FOR UPDATE", userID); err != nil {
			return err
		}
		var count int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM access_tokens WHERE user_id = $1", userID).Scan(&count); err != nil {
			return err
		}
		if count >= MaxAccessTokens {
			return ErrExists
		}
		return tx.QueryRow(ctx, `INSERT INTO access_tokens (user_id, name, token_hash, expires_at, may_change)
			VALUES ($1, $2, $3, now() + make_interval(secs => $4), $5) RETURNING `+tokenColumns, userID, name, hashToken(token), life.Seconds(), mayChange).
			Scan(&made.ID, &made.Name, &made.MayChange, &made.CreatedAt, &made.ExpiresAt, &made.LastUsedAt)
	})
	return made, err
}

// DeleteAccessToken takes a token of a user's back: ErrNotFound when they have none of this id.
func (s *Store) DeleteAccessToken(ctx context.Context, userID, id string) error {
	gone, err := s.pool.Exec(ctx, "DELETE FROM access_tokens WHERE user_id = $1 AND id = $2", userID, id)
	if err != nil {
		return notFound(err)
	}
	if gone.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// UserOfAccessToken says whose a token is and which, and notes that it was used: ErrNotFound when it is unknown
// or ended, or its user is disabled.
func (s *Store) UserOfAccessToken(ctx context.Context, token string) (User, AccessToken, error) {
	hash := hashToken(token)
	user, err := scanUser(s.pool.QueryRow(ctx, "SELECT "+userColumns+` FROM users WHERE disabled_at IS NULL
		AND id = (SELECT user_id FROM access_tokens WHERE token_hash = $1 AND expires_at > now())`, hash))
	if err != nil {
		return User{}, AccessToken{}, err
	}
	var used AccessToken
	if err := s.pool.QueryRow(ctx, "SELECT "+tokenColumns+" FROM access_tokens WHERE token_hash = $1", hash).
		Scan(&used.ID, &used.Name, &used.MayChange, &used.CreatedAt, &used.ExpiresAt, &used.LastUsedAt); err != nil {
		return User{}, AccessToken{}, notFound(err)
	}
	// Once a minute at most: an agent calls often.
	_, err = s.pool.Exec(ctx, "UPDATE access_tokens SET last_used_at = now() WHERE token_hash = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')", hash)
	return user, used, err
}
