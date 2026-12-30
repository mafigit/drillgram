package api

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/gofiber/fiber/v3"

	"github.com/mafigit/drillgram/apps/server/internal/agent"
	"github.com/mafigit/drillgram/apps/server/internal/core"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// The tools of an agent without a tab (J201) that work in a diagram: the core runs them on the log.

const inTheBrowser = "Open the workspace in a browser and let the agent work in that tab (\"Connect agent\") for this."

// runs is how often a tool that changes runs, each time on what the log has then, when somebody else wrote to
// it first.
const runs = 5

const nothingChanged = " Nothing was changed."

// runOnLog runs a tool on the diagram its arguments name, for a person who may open that, and writes what it
// changed to the log as theirs, by an agent.
func (s *server) runOnLog(c fiber.Ctx, user store.User, token store.AccessToken, tool string, args json.RawMessage) (any, error) {
	if slices.Contains(agent.NeedsATab, tool) {
		return nil, refusal("The server cannot do this by itself. " + inTheBrowser)
	}
	if agent.Changes(tool) && !token.MayChange {
		return nil, onlyReads
	}
	where, args, err := takeDiagram(tool, args)
	if err != nil {
		return nil, err
	}
	if tool == "export_diagram" {
		full, rest, err := takeSize(tool, args)
		if err != nil {
			return nil, err
		}
		if args = rest; formatOf(args) == "png" {
			return s.pictureOf(c, user, token, where, full)
		}
	}
	began := time.Now()
	for range runs {
		answer, err := s.runOnce(c, user, token, where, tool, args)
		if !errors.Is(err, store.ErrStale) {
			return answer, err
		}
		// A workspace that takes long to read and never rests holds up nobody for ever.
		if time.Since(began) > s.cfg.AgentWork.Wait+s.cfg.AgentWork.Timeout {
			break
		}
	}
	return nil, refusal("Others are changing this workspace all the time, and this did not come first." + nothingChanged + " Try again in a moment.")
}

const (
	onlyReads = refusal("This access token only reads." + nothingChanged + " The user can make one that reads and changes, in Drillgram under Account, Access tokens.")
	onlyViews = refusal("The user may only view this workspace." + nothingChanged + " Its owner can let them edit it.")
	notOwn    = refusal("On the way there is a change that you did not make with this access token." + nothingChanged + " Ask the user to undo it, or change it with the other tools.")
)

// runOnce runs a tool on what the log has now. store.ErrStale: somebody wrote to it before what the tool changed
// could be, so nothing was written.
func (s *server) runOnce(c fiber.Ctx, user store.User, token store.AccessToken, where diagram, tool string, args json.RawMessage) (any, error) {
	workspace, err := s.store.Workspace(c.Context(), user.ID, where.workspace)
	if errors.Is(err, store.ErrNotFound) {
		return nil, notThere
	}
	if err != nil {
		return nil, err
	}
	mayEdit := rank[workspace.Role] >= rank[store.RoleEditor]
	if agent.Changes(tool) && !mayEdit {
		return nil, onlyViews
	}
	var head int64
	answer, err := s.core.Run(c.Context(), s.callOf(user, token, workspace, where, tool, args, &head))
	if err := s.toldOf(c.Context(), workspace.ID, tool, answer, err); err != nil {
		return nil, err
	}
	if len(answer.Entries) > 0 {
		switch {
		case !mayEdit:
			return nil, onlyViews
		case !token.MayChange:
			return nil, onlyReads
		}
		if err := s.writeForAgent(c, workspace.ID, user.ID, token.ID, head, answer.Entries); err != nil {
			return nil, err
		}
	}
	if answer.View != "" || tool == "open_view" {
		where.view = cmp.Or(answer.View, where.view, overview)
		return at(where, answer.Value)
	}
	return answer.Value, nil
}

// callOf is a tool to run on what a workspace's log has then; head is the number of its newest entry, once it is read.
func (s *server) callOf(user store.User, token store.AccessToken, workspace store.Workspace, where diagram, tool string, args json.RawMessage, head *int64) core.Call {
	own := ""
	if tool == "move_history" {
		own = ownChange
	}
	return core.Call{
		Person: user.ID, Name: workspace.Name, View: where.view, Tool: tool, Args: args, At: time.Now(), Own: own,
		Titles: func() json.RawMessage { return s.icons.known().titles },
		Give:   func(ctx context.Context, want core.Want) (any, error) { return s.give(ctx, user, workspace, want) },
		Other:  s.others(user),
		Log: func(ctx context.Context) ([]json.RawMessage, error) {
			entries, err := s.store.LogWithin(ctx, workspace.ID, s.cfg.AgentWork.LogBytes)
			if err != nil {
				return nil, err
			}
			if len(entries) > 0 {
				*head = entries[len(entries)-1].Seq
			}
			if own != "" {
				return vouched(entries, ownBy(entries, token.ID))
			}
			return vouched(entries, nameOf)
		},
	}
}

// toldOf is what an agent is told where the core did not do what it was asked; nil where it did.
func (s *server) toldOf(ctx context.Context, workspace, tool string, answer core.Answer, err error) error {
	switch {
	case errors.Is(err, core.ErrBusy):
		return refusal("The server is busy with other calls. Try again in a moment, one call after the other.")
	case errors.Is(err, core.ErrTooLong) && (tool == "gather_workspaces" || tool == "update_from_sources"):
		return refusal("This took too long, so it was stopped: the workspaces to gather from are large, or many." + nothingChanged + " Gather fewer of them at once. " + inTheBrowser)
	case errors.Is(err, core.ErrTooLong):
		return refusal("This took too long, so it was stopped: the workspace is large." + nothingChanged + " " + inTheBrowser)
	case errors.Is(err, core.ErrSources):
		return tooMuchToGather
	case errors.Is(err, store.ErrTooLarge), errors.Is(err, core.ErrNoRoom):
		return s.tooLarge(ctx, workspace, err)
	case errors.Is(err, core.ErrNoModule):
		return refusal("This server was built without what reads a diagram. " + inTheBrowser)
	case errors.Is(err, core.ErrUnread):
		return refusal("This workspace holds a change of a later version of Drillgram, which this server cannot read.")
	case err != nil:
		return err
	case answer.NotOwn:
		return notOwn
	case answer.Needs:
		return refusal("The server cannot do this by itself: " + answer.Refused + ". " + inTheBrowser)
	case answer.Value == nil:
		return refusal(answer.Refused)
	}
	return nil
}

// give gives a tool what it wants of its client: the app's icons, and what this person has now.
func (s *server) give(ctx context.Context, user store.User, workspace store.Workspace, want core.Want) (any, error) {
	switch want.Want {
	case "iconUrls":
		return s.icons.urls(want.Names), nil
	case "appIcons":
		if list := s.icons.known().list; list != nil {
			return list, nil
		}
		return nil, noIcons
	case "iconSets":
		sets, err := s.spaceIcons(ctx, user, workspace)
		if sets == nil || err != nil {
			return []any{}, err
		}
		return []any{map[string]any{"place": "space", "sets": sets}}, nil
	case "iconPicture":
		return s.spaceIcon(ctx, user, workspace, want.Prefix, want.Name)
	case "workspaces":
		all, err := s.store.Workspaces(ctx, user.ID)
		type other struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		}
		others := []other{}
		for _, one := range all {
			if one.ID != workspace.ID {
				others = append(others, other{one.ID, one.Name})
			}
		}
		return others, err
	}
	return nil, nil
}

const noIcons = refusal("This server has no list of the app's icons, which comes with the build of the web app, so it cannot look one up." + nothingChanged + " Custom icons can be brought in with import_icons.")

// librarySet is a set of a library as the core takes it.
type librarySet struct {
	Prefix  string   `json:"prefix"`
	Name    string   `json:"name"`
	Licence string   `json:"licence"`
	Author  string   `json:"author,omitempty"`
	Names   []string `json:"names"`
}

// inItsSpace says whether a person is a member of the space a workspace is in, as reading its icons through
// the API asks for: who is a member of the workspace alone may not see them.
func (s *server) inItsSpace(ctx context.Context, user store.User, workspace store.Workspace) (string, error) {
	if workspace.SpaceID == nil {
		return "", nil
	}
	space, err := s.store.Space(ctx, user.ID, *workspace.SpaceID)
	if errors.Is(err, store.ErrNotFound) {
		return "", nil
	}
	return space.ID, err
}

// spaceIcons are the sets of the library of a workspace's space; none for who is no member of that.
func (s *server) spaceIcons(ctx context.Context, user store.User, workspace store.Workspace) ([]librarySet, error) {
	space, err := s.inItsSpace(ctx, user, workspace)
	if space == "" || err != nil {
		return nil, err
	}
	held, err := s.store.IconSets(ctx, space)
	sets := make([]librarySet, len(held))
	for i, set := range held {
		sets[i] = librarySet{Prefix: set.Prefix, Name: set.Name, Licence: set.Licence, Author: set.Author, Names: set.Names}
	}
	return sets, err
}

// spaceIcon is the picture of an icon of that library, by its whole name; null for one that is gone.
func (s *server) spaceIcon(ctx context.Context, user store.User, workspace store.Workspace, prefix, name string) (map[string]*string, error) {
	picture := map[string]*string{prefix + ":" + name: nil}
	space, err := s.inItsSpace(ctx, user, workspace)
	if space == "" || err != nil {
		return picture, err
	}
	held, err := s.store.Icons(ctx, space, prefix, []string{name})
	if errors.Is(err, store.ErrNotFound) {
		return picture, nil
	}
	if svg, is := held[name]; is {
		picture[prefix+":"+name] = &svg
	}
	return picture, err
}

// tooLarge says how long the history of a workspace is that the server has no room for, and what is left to do.
func (s *server) tooLarge(ctx context.Context, workspace string, why error) error {
	size, err := s.store.LogSize(ctx, workspace)
	if err != nil {
		return err
	}
	most := fmt.Sprintf("it takes at most %d MB of history", s.cfg.AgentWork.LogBytes>>20)
	if errors.Is(why, core.ErrNoRoom) {
		most = "this one does not fit into the memory it has for a call"
	}
	return refusal(fmt.Sprintf("This workspace is too large for the server to work in by itself: its history, every change ever made in it, has %.1f MB, and %s.%s Trying again does not help. %s",
		float64(size)/(1<<20), most, nothingChanged, inTheBrowser))
}

// others reads the logs of other workspaces for a landscape. Whether this person may open one is asked right
// before it is read, and one they may not open is answered as one that is not there.
func (s *server) others(user store.User) func(context.Context, string) ([]json.RawMessage, error) {
	left := s.cfg.AgentWork.SourceBytes
	return func(ctx context.Context, id string) ([]json.RawMessage, error) {
		if _, err := s.store.Workspace(ctx, user.ID, id); err != nil {
			if errors.Is(err, store.ErrNotFound) {
				return nil, core.ErrNotThere
			}
			return nil, err
		}
		log, err := s.store.LogWithin(ctx, id, left)
		if errors.Is(err, store.ErrTooLarge) {
			return nil, tooMuchToGather
		}
		entries := make([]json.RawMessage, len(log))
		for i, one := range log {
			left -= int64(len(one.Entry))
			entries[i], log[i].Entry = one.Entry, nil
		}
		return entries, err
	}
}

const tooMuchToGather = refusal("The workspaces to gather from are too large together for the server to read by itself." + nothingChanged + " Gather fewer of them at once. " + inTheBrowser)

// writeForAgent writes what a tool changed to the end of the log, all of it or nothing, and tells who has the
// workspace open.
func (s *server) writeForAgent(c fiber.Ctx, workspace, user, token string, after int64, entries []json.RawMessage) error {
	weight := int64(0)
	for _, entry := range entries {
		weight += int64(len(entry))
	}
	if weight > s.cfg.AgentWork.ChangeBytes || len(entries) > maxEntries {
		return refusal("This change is too large." + nothingChanged + " Make it in parts.")
	}
	head, kept, err := s.store.AppendWithToken(c.Context(), workspace, user, token, after, entries)
	if errors.Is(err, store.ErrNoRight) {
		return refusal("The right to change this workspace was taken away while this ran." + nothingChanged)
	}
	if err != nil {
		return err
	}
	if kept < head {
		s.live.kept(c.Context(), s.store, workspace, kept)
	}
	return nil
}

// takeDiagram takes `diagram` out of a tool's arguments: the tool itself knows nothing of it.
func takeDiagram(tool string, args json.RawMessage) (diagram, json.RawMessage, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(args, &fields); err != nil {
		return diagram{}, nil, err
	}
	var said string
	_ = json.Unmarshal(fields["diagram"], &said)
	where, ok := diagramOf(said)
	if !ok {
		return diagram{}, nil, wrongArguments(tool, "diagram is what open_workspace answered as diagram. Call open_workspace first.")
	}
	delete(fields, "diagram")
	rest, err := json.Marshal(fields)
	return where, rest, err
}

// at adds to a tool's answer the diagram the next calls are to name, where it is another than they named.
func at(where diagram, value json.RawMessage) (any, error) {
	fields := map[string]json.RawMessage{}
	if err := json.Unmarshal(value, &fields); err != nil {
		return nil, err
	}
	named, err := json.Marshal(where.String())
	fields["diagram"] = named
	return fields, err
}

// ownChange is who made a change, for the core, where it is the agent's own: no account is called so.
const ownChange = "\x00own"

// ownBy says ownChange of the changes made with a token and of no other. A label typed right after a line is
// drawn joins the line's change, which stays the one's who drew it: before a label of somebody else's, no
// line is the token's own. That refuses nothing else: to go back over such a label is refused anyway.
func ownBy(entries []store.LogEntry, token string) func(store.LogEntry) string {
	kind := func(one store.LogEntry) string {
		var change struct {
			Event struct {
				Type string `json:"type"`
			} `json:"event"`
		}
		_ = json.Unmarshal(one.Entry, &change) // What is no change has no kind.
		return change.Event.Type
	}
	labelled := int64(0)
	for _, one := range entries {
		if one.Token != token && kind(one) == "connectionLabelled" {
			labelled = one.Seq
		}
	}
	return func(one store.LogEntry) string {
		if one.Token != token || one.Seq < labelled && kind(one) == "connected" {
			return ""
		}
		return ownChange
	}
}

// fromGit is who made a change that came from git, for an agent.
const fromGit = "git repository"

// nameOf is who made a change, as an agent reads it.
func nameOf(one store.LogEntry) string {
	if one.FromGit {
		return fromGit
	}
	return one.Name
}

// vouched gives the entries of a log with the server's word on who made each change, whatever the entry
// says of itself: as the app does with the log it reads (`vouched` of the web app's workspaceLog.ts).
// The rest of an entry is the core's to read.
func vouched(entries []store.LogEntry, by func(store.LogEntry) string) ([]json.RawMessage, error) {
	said := make([]json.RawMessage, len(entries))
	for i, one := range entries {
		entries[i].Entry = nil // Each is in memory once: a log may be large.
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(one.Entry, &fields); err != nil {
			return nil, err
		}
		if string(fields["type"]) != `"change"` {
			said[i] = one.Entry
			continue
		}
		delete(fields, "who")
		if name := by(one); name != "" {
			who, err := json.Marshal(name)
			if err != nil {
				return nil, err
			}
			fields["who"] = who
		}
		entry, err := json.Marshal(fields)
		if err != nil {
			return nil, err
		}
		said[i] = entry
	}
	return said, nil
}
