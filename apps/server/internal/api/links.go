package api

import (
	"errors"
	"time"

	"github.com/gofiber/fiber/v3"

	"github.com/mafigit/drillgram/apps/server/internal/auth"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// Links to a workspace (J137): its owner gives out a link instead of a name. The view link lets
// whoever opens it look while it is on; the invite link makes them a member with its role.

type linkView struct {
	Kind      string    `json:"kind"`
	Role      string    `json:"role"`
	Token     string    `json:"token"`
	CreatedAt time.Time `json:"createdAt"`
}

func viewLink(link store.Link) linkView {
	return linkView{Kind: link.Kind, Role: link.Role, Token: link.Token, CreatedAt: link.CreatedAt}
}

func linkKind(kind string) error {
	if kind != store.LinkView && kind != store.LinkInvite {
		return refuse(fiber.StatusBadRequest, "A link is a view link or an invite link.")
	}
	return nil
}

// linkRole: a view link only lets one look; an invite link makes an editor or a viewer, never
// an owner.
func linkRole(kind, role string) (string, error) {
	if kind == store.LinkView {
		if role != "" && role != store.RoleViewer {
			return "", refuse(fiber.StatusBadRequest, "A view link lets whoever opens it look, nothing more.")
		}
		return store.RoleViewer, nil
	}
	if role != store.RoleEditor && role != store.RoleViewer {
		return "", refuse(fiber.StatusBadRequest, "An invite link makes an editor or a viewer.")
	}
	return role, nil
}

func (s *server) listLinks(c fiber.Ctx) error {
	workspace, _, err := s.workspace(c, store.RoleOwner)
	if err != nil {
		return err
	}
	links, err := s.store.Links(c.Context(), workspace.ID)
	if err != nil {
		return err
	}
	views := make([]linkView, len(links))
	for i, link := range links {
		views[i] = viewLink(link)
	}
	return c.JSON(views)
}

// makeLink is POST /api/workspaces/:id/links: a new link of a kind, in place of the old one.
func (s *server) makeLink(c fiber.Ctx) error {
	workspace, _, err := s.workspace(c, store.RoleOwner)
	if err != nil {
		return err
	}
	var sent struct {
		Kind string `json:"kind"`
		Role string `json:"role"`
	}
	if err := body(c, &sent); err != nil {
		return err
	}
	if err := linkKind(sent.Kind); err != nil {
		return err
	}
	role, err := linkRole(sent.Kind, sent.Role)
	if err != nil {
		return err
	}
	token, err := auth.NewToken()
	if err != nil {
		return err
	}
	link, err := s.store.MakeLink(c.Context(), workspace.ID, sent.Kind, role, token)
	if err != nil {
		return err
	}
	// Who opened the old view link is out of the room.
	s.recheckLive(c.Context(), workspace.ID)
	return c.Status(fiber.StatusCreated).JSON(viewLink(link))
}

// setLinkRole is PATCH /api/workspaces/:id/links/invite: the role for who opens it from now on.
func (s *server) setLinkRole(c fiber.Ctx) error {
	workspace, _, err := s.workspace(c, store.RoleOwner)
	if err != nil {
		return err
	}
	kind := c.Params("kind")
	if err := linkKind(kind); err != nil {
		return err
	}
	var sent struct {
		Role string `json:"role"`
	}
	if err := body(c, &sent); err != nil {
		return err
	}
	if kind == store.LinkView {
		return refuse(fiber.StatusBadRequest, "A view link lets whoever opens it look, nothing more.")
	}
	role, err := linkRole(kind, sent.Role)
	if err != nil {
		return err
	}
	if err := s.store.SetLinkRole(c.Context(), workspace.ID, kind, role); errors.Is(err, store.ErrNotFound) {
		return refuse(fiber.StatusNotFound, "This workspace has no invite link.")
	} else if err != nil {
		return err
	}
	return c.JSON(fiber.Map{"kind": kind, "role": role})
}

func (s *server) dropLink(c fiber.Ctx) error {
	workspace, _, err := s.workspace(c, store.RoleOwner)
	if err != nil {
		return err
	}
	kind := c.Params("kind")
	if err := linkKind(kind); err != nil {
		return err
	}
	if err := s.store.DropLink(c.Context(), workspace.ID, kind); errors.Is(err, store.ErrNotFound) {
		return refuse(fiber.StatusNotFound, "This workspace has no such link.")
	} else if err != nil {
		return err
	}
	s.recheckLive(c.Context(), workspace.ID)
	return c.SendStatus(fiber.StatusNoContent)
}

// followLink is POST /api/links/:token: whoever is signed in and opens a link gets what it
// gives, and the workspace as they now see it.
func (s *server) followLink(c fiber.Ctx) error {
	asking, _ := asker(c)
	id, err := s.store.FollowLink(c.Context(), asking.user.ID, c.Params("token"))
	if errors.Is(err, store.ErrNotFound) {
		return refuse(fiber.StatusNotFound, "This link does not work any more. Ask who gave it to you for a new one.")
	}
	if err != nil {
		return err
	}
	workspace, err := s.store.Workspace(c.Context(), asking.user.ID, id)
	if err != nil {
		return err
	}
	// Already in the room with less: what they may do now.
	s.recheckLive(c.Context(), workspace.ID)
	return c.JSON(fiber.Map{"workspace": viewWorkspace(workspace)})
}
