package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"github.com/mafigit/drillgram/apps/server/internal/agent"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// The tools of an agent without a tab (J201) that find a workspace. Nothing is remembered from one call
// to the next: one token may be in two conversations at once, and what one of them opened must not be
// where the other one works. So open_workspace answers `diagram`, the path of the app's address of a
// workspace and a view (/w/<id>/view/<view>), and the agent gives it back with each call.

// refusal is what an agent is told of a call that cannot be done, in words.
type refusal string

func (r refusal) Error() string { return string(r) }

// runTool runs a tool of agent.ChangingTools for the person an access token is of.
func (s *server) runTool(c fiber.Ctx, user store.User, token store.AccessToken, name string, args json.RawMessage) agent.Reply {
	var answer any
	var err error
	switch name {
	case "list_workspaces":
		answer, err = s.findWorkspaces(c, user, args)
	case "open_workspace":
		answer, err = s.openWorkspace(c, user, args)
	default:
		answer, err = s.runOnLog(c, user, token, name, args)
	}
	var said refusal
	if errors.As(err, &said) {
		return agent.Reply{Error: string(said), Failed: true}
	}
	var value []byte
	if err == nil {
		value, err = json.Marshal(answer)
	}
	made, isPicture := answer.(picture)
	if err != nil {
		if isPicture {
			made.sent()
		}
		slog.Error("a tool of an agent failed", "tool", name, "error", err)
		return agent.Reply{Error: "Drillgram could not run that tool.", Failed: true}
	}
	if isPicture {
		return agent.Reply{Value: value, Picture: &agent.Picture{Base64: made.base64, Words: made.words, Sent: made.sent}}
	}
	return agent.Reply{Value: value}
}

func wrongArguments(tool, why string) refusal {
	return refusal("Input validation error: Invalid arguments for tool " + tool + ": " + why)
}

// workspaceForAgent is a workspace as an agent reads it.
type workspaceForAgent struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Space string `json:"space,omitempty"`
	Role  string `json:"role"`
	Owner string `json:"owner"`
	// ChangedAt and Diagram are in the list alone.
	ChangedAt *time.Time `json:"changed_at,omitempty"`
	Diagram   string     `json:"diagram,omitempty"`
}

func agentsView(workspace store.Workspace) workspaceForAgent {
	view := workspaceForAgent{ID: workspace.ID, Name: workspace.Name, Role: workspace.Role, Owner: workspace.Owner}
	if workspace.SpaceName != nil {
		view.Space = *workspace.SpaceName
	}
	return view
}

func (s *server) findWorkspaces(c fiber.Ctx, user store.User, args json.RawMessage) (any, error) {
	asked := struct {
		Query string `json:"query"`
		Limit *int   `json:"limit"`
	}{}
	if err := json.Unmarshal(args, &asked); err != nil {
		return nil, wrongArguments("list_workspaces", "query is a text, limit a whole number.")
	}
	limit := 50
	if asked.Limit != nil {
		limit = *asked.Limit
	}
	if limit < 1 || limit > 200 || utf8.RuneCountInString(asked.Query) > 200 {
		return nil, wrongArguments("list_workspaces", "limit is 1 to 200, query 200 characters at most.")
	}
	all, err := s.store.WorkspacesByChange(c.Context(), user.ID)
	if err != nil {
		return nil, err
	}
	query := strings.ToLower(strings.TrimSpace(asked.Query))
	found := []workspaceForAgent{}
	more := false
	for _, one := range all {
		if !strings.Contains(strings.ToLower(one.Name), query) {
			continue
		}
		if len(found) == limit {
			more = true
			break
		}
		view := agentsView(one.Workspace)
		view.ChangedAt, view.Diagram = &one.ChangedAt, diagram{workspace: one.ID}.String()
		found = append(found, view)
	}
	return fiber.Map{"workspaces": found, "more": more}, nil
}

// diagram is the workspace a tool works in and the view it has open; none is the Overview.
type diagram struct{ workspace, view string }

// overview is the view a workspace opens on.
const overview = "landscape"

func (d diagram) String() string {
	path := "/w/" + d.workspace
	if d.view != "" {
		path += "/view/" + url.PathEscape(d.view)
	}
	return path
}

// diagramOf reads a diagram off the path of an address of the app.
func diagramOf(path string) (diagram, bool) {
	parts := strings.Split(strings.Trim(path, "/"), "/")
	if len(parts) < 2 || parts[0] != "w" || (len(parts) != 2 && (len(parts) != 4 || parts[2] != "view")) {
		return diagram{}, false
	}
	id, err := uuid.Parse(parts[1])
	if err != nil {
		return diagram{}, false
	}
	found := diagram{workspace: id.String()}
	if len(parts) == 4 {
		if found.view, err = url.PathUnescape(parts[3]); err != nil || found.view == "" {
			return diagram{}, false
		}
	}
	return found, true
}

// notThere is the answer for a workspace of somebody else's too: an agent does not learn which it is.
const notThere = refusal("There is no such workspace, or you may not open it. list_workspaces lists those you can open.")

func (s *server) openWorkspace(c fiber.Ctx, user store.User, args json.RawMessage) (any, error) {
	var asked struct {
		Workspace string `json:"workspace"`
	}
	said := ""
	if json.Unmarshal(args, &asked) == nil {
		said = strings.TrimSpace(asked.Workspace)
	}
	if said == "" || utf8.RuneCountInString(said) > 2000 {
		return nil, wrongArguments("open_workspace", "workspace is a name, an id or a link.")
	}
	meant, err := s.meant(c, user, said)
	if err != nil {
		return nil, err
	}
	workspace, err := s.store.Workspace(c.Context(), user.ID, meant.workspace)
	if errors.Is(err, store.ErrNotFound) {
		return nil, notThere
	}
	if err != nil {
		return nil, err
	}
	view := meant.view
	if view == "" {
		view = overview
	}
	return fiber.Map{"diagram": meant.String(), "workspace": agentsView(workspace), "view_id": view}, nil
}

// meant finds which workspace, and which view of it, a person means by a name, an id or a link.
func (s *server) meant(c fiber.Ctx, user store.User, said string) (diagram, error) {
	if id, err := uuid.Parse(said); err == nil {
		return diagram{workspace: id.String()}, nil
	}
	link, err := url.Parse(said)
	switch {
	case err == nil && link.Host != "" && (link.Scheme == "https" || link.Scheme == "http"):
		if !s.isOwnOrigin(c, link.Scheme+"://"+link.Host) {
			return diagram{}, refusal("This link is of another site, not of this Drillgram.")
		}
		found, ok := diagramOf(link.EscapedPath())
		if !ok {
			return diagram{}, refusal("This link leads to no workspace. One that does has /w/ in it: copy it from the browser's address bar with the workspace open.")
		}
		return found, nil
	case err == nil && strings.HasPrefix(said, "/w/"):
		if found, ok := diagramOf(link.EscapedPath()); ok {
			return found, nil
		}
	}

	all, err := s.store.WorkspacesByChange(c.Context(), user.ID)
	if err != nil {
		return diagram{}, err
	}
	name := strings.ToLower(said)
	var whole, part []store.ChangedWorkspace
	for _, one := range all {
		switch its := strings.ToLower(one.Name); {
		case its == name:
			whole = append(whole, one)
		case strings.Contains(its, name):
			part = append(part, one)
		}
	}
	// Its whole name counts before a part of another one's.
	fit := whole
	if len(fit) == 0 {
		fit = part
	}
	switch len(fit) {
	case 0:
		return diagram{}, notThere
	case 1:
		return diagram{workspace: fit[0].ID}, nil
	}
	return diagram{}, severalFit(said, fit)
}

// severalFit names the workspaces a name fits, with what tells them apart: ten at most.
func severalFit(said string, fit []store.ChangedWorkspace) refusal {
	const most = 10
	var words strings.Builder
	fmt.Fprintf(&words, "%d workspaces fit %q. Ask the user which one, then open it by its id:", len(fit), said)
	for _, one := range fit[:min(len(fit), most)] {
		where := "in no space"
		if one.SpaceName != nil {
			where = fmt.Sprintf("in the space %q", *one.SpaceName)
		}
		fmt.Fprintf(&words, "\n- %q, %s, owned by %s, changed %s: %s", one.Name, where, one.Owner, one.ChangedAt.UTC().Format("2006-01-02 15:04 UTC"), one.ID)
	}
	if len(fit) > most {
		words.WriteString("\nand more: list_workspaces finds them all.")
	}
	return refusal(words.String())
}
