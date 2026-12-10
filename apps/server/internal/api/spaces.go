package api

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofiber/fiber/v3"

	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// Spaces (J133, #85): a team's workspaces under one name, with members of their own, each
// owner, editor or viewer. A member of a space may open each workspace in it with their role in
// the space, unless the workspace gives them more as a member of its own (store.Role says
// which). Only its owner changes a space; for anybody who is no member it is not there (404).

type spaceView struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Role is what the one who asks may do in it.
	Role      string    `json:"role"`
	CreatedAt time.Time `json:"createdAt"`
}

func viewSpace(space store.Space) spaceView {
	return spaceView{ID: space.ID, Name: space.Name, Role: space.Role, CreatedAt: space.CreatedAt}
}

// space gives the space of that id to a member who is at least `need`. For anybody who is no
// member it is not there.
func (s *server) space(c fiber.Ctx, id, need string) (store.Space, error) {
	asking, _ := asker(c)
	space, err := s.store.Space(c.Context(), asking.user.ID, id)
	if err != nil {
		return store.Space{}, err
	}
	if rank[space.Role] < rank[need] {
		return store.Space{}, refuse(fiber.StatusForbidden, "Your role in this space does not allow this: you are "+space.Role+".")
	}
	return space, nil
}

func spaceName(text string) (string, error) {
	name := strings.TrimSpace(text)
	if name == "" || utf8.RuneCountInString(name) > maxNameLength {
		return "", refuse(fiber.StatusBadRequest, "A space has a name of 1 to 200 characters.")
	}
	return name, nil
}

func (s *server) listSpaces(c fiber.Ctx) error {
	asking, _ := asker(c)
	spaces, err := s.store.Spaces(c.Context(), asking.user.ID)
	if err != nil {
		return err
	}
	views := make([]spaceView, len(spaces))
	for i, space := range spaces {
		views[i] = viewSpace(space)
	}
	return c.JSON(views)
}

func (s *server) createSpace(c fiber.Ctx) error {
	asking, _ := asker(c)
	var sent struct {
		Name string `json:"name"`
	}
	if err := body(c, &sent); err != nil {
		return err
	}
	name, err := spaceName(sent.Name)
	if err != nil {
		return err
	}
	space, err := s.store.CreateSpace(c.Context(), asking.user.ID, name)
	if err != nil {
		return err
	}
	return c.Status(fiber.StatusCreated).JSON(viewSpace(space))
}

func (s *server) getSpace(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleViewer)
	if err != nil {
		return err
	}
	return c.JSON(viewSpace(space))
}

func (s *server) renameSpace(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleOwner)
	if err != nil {
		return err
	}
	var sent struct {
		Name string `json:"name"`
	}
	if err := body(c, &sent); err != nil {
		return err
	}
	if space.Name, err = spaceName(sent.Name); err != nil {
		return err
	}
	if err := s.store.RenameSpace(c.Context(), space.ID, space.Name); err != nil {
		return err
	}
	return c.JSON(viewSpace(space))
}

// deleteSpace takes a space away; its workspaces stay, in no space, with their own members.
func (s *server) deleteSpace(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleOwner)
	if err != nil {
		return err
	}
	left, err := s.store.DeleteSpace(c.Context(), space.ID)
	if err != nil {
		return err
	}
	s.recheckLive(c.Context(), left...)
	return c.SendStatus(fiber.StatusNoContent)
}

func (s *server) listSpaceMembers(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleViewer)
	if err != nil {
		return err
	}
	members, err := s.store.SpaceMembers(c.Context(), space.ID)
	if err != nil {
		return err
	}
	views := make([]memberView, len(members))
	for i, member := range members {
		views[i] = viewMember(member)
	}
	return c.JSON(views)
}

func (s *server) addSpaceMember(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleOwner)
	if err != nil {
		return err
	}
	var sent struct {
		Email string `json:"email"`
		Role  string `json:"role"`
	}
	if err := body(c, &sent); err != nil {
		return err
	}
	if err := memberRole(sent.Role); err != nil {
		return err
	}
	member, err := s.store.AddSpaceMember(c.Context(), space.ID, strings.ToLower(strings.TrimSpace(sent.Email)), sent.Role)
	switch {
	case errors.Is(err, store.ErrExists):
		return refuse(fiber.StatusConflict, "They are a member of this space already.")
	case errors.Is(err, store.ErrNotFound):
		return refuse(fiber.StatusNotFound, "There is no user with this e-mail address.")
	case err != nil:
		return err
	}
	// Who has a workspace of the space open already may now do more there.
	s.recheckSpace(c.Context(), space.ID)
	return c.Status(fiber.StatusCreated).JSON(viewMember(member))
}

func (s *server) setSpaceMemberRole(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleOwner)
	if err != nil {
		return err
	}
	var sent struct {
		Role string `json:"role"`
	}
	if err := body(c, &sent); err != nil {
		return err
	}
	if err := memberRole(sent.Role); err != nil {
		return err
	}
	if err := s.changeSpaceMember(c, space.ID, sent.Role); err != nil {
		return err
	}
	s.recheckSpace(c.Context(), space.ID)
	return c.JSON(fiber.Map{"userId": c.Params("user"), "role": sent.Role})
}

func (s *server) removeSpaceMember(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleOwner)
	if err != nil {
		return err
	}
	if err := s.changeSpaceMember(c, space.ID, ""); err != nil {
		return err
	}
	// Out of the rooms of the space's workspaces at once, but where they are a member themselves.
	s.recheckSpace(c.Context(), space.ID)
	return c.SendStatus(fiber.StatusNoContent)
}

func (s *server) changeSpaceMember(c fiber.Ctx, spaceID, role string) error {
	err := s.store.SetSpaceMemberRole(c.Context(), spaceID, c.Params("user"), role)
	switch {
	case errors.Is(err, store.ErrLastOne):
		return refuse(fiber.StatusConflict, "A space needs an owner: this is the last one.")
	case errors.Is(err, store.ErrNotFound):
		return refuse(fiber.StatusNotFound, "They are no member of this space.")
	}
	return err
}

// recheckSpace asks again, in the room of each workspace of a space, what each one there may do.
func (s *server) recheckSpace(ctx context.Context, spaceID string) {
	in, err := s.store.SpaceWorkspaces(ctx, spaceID)
	if err != nil {
		slog.Error("the rooms of a space's workspaces were not asked again", "space", spaceID, "error", err)
		return
	}
	s.recheckLive(ctx, in...)
}

// recheckLive asks again what each one in the room of these workspaces may do (store.Role),
// after a change of who may: the room says a role that changed, and puts out at once whom
// nothing lets in any more (J134, J133).
func (s *server) recheckLive(ctx context.Context, workspaces ...string) {
	for _, workspace := range workspaces {
		for _, user := range s.live.users(workspace) {
			role, err := s.store.Role(ctx, workspace, user)
			if errors.Is(err, store.ErrNotFound) {
				role, err = "", nil
			}
			if err != nil {
				slog.Error("a role in a room was not asked again", "workspace", workspace, "error", err)
				continue
			}
			s.live.roleChanged(workspace, user, role)
		}
	}
}
