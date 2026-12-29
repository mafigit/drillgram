package api

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/gofiber/fiber/v3"

	"github.com/mafigit/drillgram/apps/server/internal/core"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// The tools of an agent without a tab (J201) that read a diagram: the core runs them on the log.

const inTheBrowser = "Open the workspace in a browser and let the agent work in that tab (\"Connect agent\") for this."

// runOnLog runs a tool on the diagram its arguments name, for a person who may open that.
func (s *server) runOnLog(c fiber.Ctx, user store.User, tool string, args json.RawMessage) (any, error) {
	where, args, err := takeDiagram(tool, args)
	if err != nil {
		return nil, err
	}
	workspace, err := s.store.Workspace(c.Context(), user.ID, where.workspace)
	if errors.Is(err, store.ErrNotFound) {
		return nil, notThere
	}
	if err != nil {
		return nil, err
	}
	answer, err := s.core.Run(c.Context(), core.Call{
		Person: user.ID, Name: workspace.Name, View: where.view, Tool: tool, Args: args, At: time.Now(),
		Log: func(ctx context.Context) ([]json.RawMessage, error) {
			entries, err := s.store.LogWithin(ctx, workspace.ID, s.cfg.AgentWork.LogBytes)
			if err != nil {
				return nil, err
			}
			return vouched(entries)
		},
	})
	switch {
	case errors.Is(err, core.ErrBusy):
		return nil, refusal("The server is busy with other calls. Try again in a moment, one call after the other.")
	case errors.Is(err, core.ErrTooLong):
		return nil, refusal("This took too long, so it was stopped: the workspace is large. " + inTheBrowser)
	case errors.Is(err, store.ErrTooLarge):
		return nil, refusal("This workspace is too large for the server to read by itself. " + inTheBrowser)
	case errors.Is(err, core.ErrNoModule):
		return nil, refusal("This server was built without what reads a diagram. " + inTheBrowser)
	case errors.Is(err, core.ErrUnread):
		return nil, refusal("This workspace holds a change of a later version of Drillgram, which this server cannot read.")
	case err != nil:
		return nil, err
	case answer.Needs:
		return nil, refusal("The server cannot do this by itself: " + answer.Refused + ". " + inTheBrowser)
	case answer.Value == nil:
		return nil, refusal(answer.Refused)
	case answer.Changes:
		return nil, refusal("This would change the workspace, and this access token only reads.")
	}
	if tool == "open_view" {
		return nowAt(where, answer.Value)
	}
	return answer.Value, nil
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

// nowAt adds to the answer of open_view the diagram the next calls are to name.
func nowAt(where diagram, value json.RawMessage) (any, error) {
	var opened struct {
		View struct {
			ID string `json:"id"`
		} `json:"view"`
	}
	fields := map[string]json.RawMessage{}
	if err := errors.Join(json.Unmarshal(value, &opened), json.Unmarshal(value, &fields)); err != nil {
		return nil, err
	}
	where.view = opened.View.ID
	at, err := json.Marshal(where.String())
	fields["diagram"] = at
	return fields, err
}

// fromGit is who made a change that came from git, for an agent.
const fromGit = "git repository"

// vouched gives the entries of a log with the server's word on who made each change, whatever the entry
// says of itself: as the app does with the log it reads (`vouched` of the web app's workspaceLog.ts).
// The rest of an entry is the core's to read.
func vouched(entries []store.LogEntry) ([]json.RawMessage, error) {
	said := make([]json.RawMessage, len(entries))
	for i, one := range entries {
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(one.Entry, &fields); err != nil {
			return nil, err
		}
		if string(fields["type"]) != `"change"` {
			said[i] = one.Entry
			continue
		}
		name := one.Name
		if one.FromGit {
			name = fromGit
		}
		delete(fields, "who")
		if name != "" {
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
