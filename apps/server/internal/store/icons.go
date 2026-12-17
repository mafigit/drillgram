package store

import (
	"context"
	"errors"
	"sort"

	"github.com/jackc/pgx/v5"
)

// IconSet is a set of a space's library of icons (#104): where it is from, under what licence,
// and the names of its icons, in their order.
type IconSet struct {
	Prefix  string
	Name    string
	Licence string
	// Author is "" where it is not known.
	Author string
	Names  []string
}

// IconCaps are what a space's library holds at most.
type IconCaps struct {
	// SetIcons and SetBytes: of one set; SpaceBytes: of all the sets of a space together.
	SetIcons, SetBytes, SpaceBytes int
}

// OtherIconSetError says that the space holds another set under the prefix: Held.
type OtherIconSetError struct{ Held IconSet }

func (e *OtherIconSetError) Error() string {
	return "another icon set under the prefix " + e.Held.Prefix
}

// OtherPictureError says that the space holds another picture under the name of an icon.
type OtherPictureError struct{ Name string }

func (e *OtherPictureError) Error() string { return "another picture under the name " + e.Name }

// IconCapError says which cap adding the icons would go over: "set icons", "set bytes" or "space bytes".
type IconCapError struct {
	Cap   string
	Limit int
}

func (e *IconCapError) Error() string { return "over the cap of " + e.Cap }

// IconSets lists the sets of a space's library by their names, each with the names of its icons.
func (s *Store) IconSets(ctx context.Context, spaceID string) ([]IconSet, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT s.prefix, s.name, s.licence, s.author, coalesce(array_agg(i.name ORDER BY i.name) FILTER (WHERE i.name IS NOT NULL), '{}')
		FROM space_icon_sets s LEFT JOIN space_icons i ON i.space_id = s.space_id AND i.prefix = s.prefix
		WHERE s.space_id = $1 GROUP BY s.space_id, s.prefix ORDER BY lower(s.name), s.prefix`, spaceID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[IconSet])
}

// Icons gives the pictures of a set's icons by name; a name the set does not have is left out.
// ErrNotFound when the space has no such set.
func (s *Store) Icons(ctx context.Context, spaceID, prefix string, names []string) (map[string]string, error) {
	var held bool
	if err := s.pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM space_icon_sets WHERE space_id = $1 AND prefix = $2)", spaceID, prefix).Scan(&held); err != nil {
		return nil, err
	}
	if !held {
		return nil, ErrNotFound
	}
	rows, err := s.pool.Query(ctx, "SELECT name, svg FROM space_icons WHERE space_id = $1 AND prefix = $2 AND name = ANY($3)", spaceID, prefix, names)
	if err != nil {
		return nil, err
	}
	pictures := map[string]string{}
	var name, svg string
	_, err = pgx.ForEachRow(rows, []any{&name, &svg}, func() error {
		pictures[name] = svg
		return nil
	})
	return pictures, err
}

// AddIcons puts icons into a set of a space's library, making the set when it is new. An icon it
// holds with the same picture is kept as it is. Refused whole: another set under the prefix
// (*OtherIconSetError), another picture under a name it holds (*OtherPictureError), or more than
// the caps (*IconCapError). The space is locked meanwhile, so two at once are counted right.
func (s *Store) AddIcons(ctx context.Context, spaceID string, set IconSet, icons map[string]string, caps IconCaps) (IconSet, error) {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT 1 FROM spaces WHERE id = $1 FOR UPDATE", spaceID); err != nil {
			return err
		}
		var held IconSet
		err := tx.QueryRow(ctx, "SELECT prefix, name, licence, author FROM space_icon_sets WHERE space_id = $1 AND prefix = $2", spaceID, set.Prefix).
			Scan(&held.Prefix, &held.Name, &held.Licence, &held.Author)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			if _, err := tx.Exec(ctx, "INSERT INTO space_icon_sets (space_id, prefix, name, licence, author) VALUES ($1, $2, $3, $4, $5)",
				spaceID, set.Prefix, set.Name, set.Licence, set.Author); err != nil {
				return err
			}
		case err != nil:
			return err
		case held.Name != set.Name || held.Licence != set.Licence || held.Author != set.Author:
			return &OtherIconSetError{Held: held}
		}

		names := make([]string, 0, len(icons))
		for name := range icons {
			names = append(names, name)
		}
		sort.Strings(names)
		rows, err := tx.Query(ctx, "SELECT name, svg FROM space_icons WHERE space_id = $1 AND prefix = $2 AND name = ANY($3)", spaceID, set.Prefix, names)
		if err != nil {
			return err
		}
		have := map[string]bool{}
		var name, svg string
		if _, err := pgx.ForEachRow(rows, []any{&name, &svg}, func() error {
			if icons[name] != svg {
				return &OtherPictureError{Name: set.Prefix + ":" + name}
			}
			have[name] = true
			return nil
		}); err != nil {
			return err
		}
		var newNames, newPictures []string
		added := 0
		for _, name := range names {
			if !have[name] {
				newNames = append(newNames, name)
				newPictures = append(newPictures, icons[name])
				added += len(icons[name])
			}
		}

		var setIcons, setBytes, spaceBytes int
		if err := tx.QueryRow(ctx, `
			SELECT count(*) FILTER (WHERE prefix = $2), coalesce(sum(octet_length(svg)) FILTER (WHERE prefix = $2), 0), coalesce(sum(octet_length(svg)), 0)
			FROM space_icons WHERE space_id = $1`, spaceID, set.Prefix).Scan(&setIcons, &setBytes, &spaceBytes); err != nil {
			return err
		}
		switch {
		case setIcons+len(newNames) > caps.SetIcons:
			return &IconCapError{Cap: "set icons", Limit: caps.SetIcons}
		case setBytes+added > caps.SetBytes:
			return &IconCapError{Cap: "set bytes", Limit: caps.SetBytes}
		case spaceBytes+added > caps.SpaceBytes:
			return &IconCapError{Cap: "space bytes", Limit: caps.SpaceBytes}
		}
		_, err = tx.Exec(ctx, "INSERT INTO space_icons (space_id, prefix, name, svg) SELECT $1, $2, unnest($3::text[]), unnest($4::text[])",
			spaceID, set.Prefix, newNames, newPictures)
		return err
	})
	if err != nil {
		return IconSet{}, err
	}
	sets, err := s.IconSets(ctx, spaceID)
	if err != nil {
		return IconSet{}, err
	}
	for _, one := range sets {
		if one.Prefix == set.Prefix {
			return one, nil
		}
	}
	return IconSet{}, ErrNotFound
}

// RemoveIconSet takes a set and its icons out of a space's library. ErrNotFound when there is none.
func (s *Store) RemoveIconSet(ctx context.Context, spaceID, prefix string) error {
	done, err := s.pool.Exec(ctx, "DELETE FROM space_icon_sets WHERE space_id = $1 AND prefix = $2", spaceID, prefix)
	if err != nil {
		return err
	}
	if done.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}
