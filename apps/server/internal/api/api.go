// Package api is the server's HTTP side: sign-in, users, workspaces and their change logs,
// all under /api, in JSON; the relay of an agent's MCP calls to the tab that shares (/mcp,
// /api/agent/socket) and the meeting point of shared sessions (/signal/<room>).
package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/url"
	"strings"

	"github.com/gofiber/fiber/v3"

	"github.com/mafigit/drillgram/apps/server/internal/agent"
	"github.com/mafigit/drillgram/apps/server/internal/auth"
	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/core"
	"github.com/mafigit/drillgram/apps/server/internal/gitsync"
	"github.com/mafigit/drillgram/apps/server/internal/paint"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

type server struct {
	cfg    config.Config
	store  *store.Store
	logins *tries
	// tokens checks the tokens of a header; nil when that way of signing in is off.
	tokens *auth.Tokens
	// sso is single sign-on; nil when there is no provider.
	sso *auth.SSO
	// agents are the tabs that share their workspace with an agent (J7), meeting the rooms of
	// shared sessions (J19). Both in memory.
	agents *agent.Relay
	// core runs the tools of an agent that has an access token and no tab (J201).
	core *core.Runner
	// painter makes the PNGs of their diagrams.
	painter *paint.Painter
	// icons are the app's own, for those tools.
	icons   *techIcons
	meeting *meetingPoint
	// live are the rooms of the workspaces that somebody has open (J134), in memory too.
	live *liveRooms
	// git keeps workspaces in git repositories (J199); nil without the setting. running is the
	// server's own context, for a sync that goes on after its request.
	git      *gitsync.Syncer
	gitSyncs gitSyncs
	running  context.Context
}

// New makes the server's app over a database that is migrated, and makes the first admin when
// the configuration names one and there is no user yet. Until ctx ends it syncs the workspaces
// that are kept in git.
func New(ctx context.Context, cfg config.Config, db *store.Store) (*fiber.App, error) {
	if err := gitsync.Ready(cfg.Git, gitsync.Module()); err != nil {
		return nil, err
	}
	s := &server{
		cfg:     cfg,
		store:   db,
		logins:  newTries(cfg.LoginTriesPerMinute),
		core:    core.New(core.Limits{Wait: cfg.AgentWork.Wait, Timeout: cfg.AgentWork.Timeout}),
		painter: paint.New(paint.Limits{Bytes: cfg.AgentWork.Pictures, Kept: cfg.AgentWork.PicturesKept, Wait: cfg.AgentWork.PictureWait, Timeout: cfg.AgentWork.Timeout}),
		icons:   newTechIcons(cfg.WebDir),
		agents:  agent.NewRelay(cfg.AgentLife, cfg.AgentTimeout),
		meeting: newMeetingPoint(cfg.StunURL),
		live:    newLiveRooms(cfg.StunURL),
		running: ctx,
	}
	if cfg.JWT.Enabled {
		s.tokens = auth.NewTokens(cfg.JWT)
	}
	if cfg.OIDC.Issuer != "" {
		s.sso = auth.NewSSO(cfg.OIDC, cfg.PublicURL)
	}
	if err := s.makeFirstAdmin(ctx); err != nil {
		return nil, err
	}

	if cfg.Git.On() {
		var err error
		if s.git, err = gitsync.New(cfg.Git, db, func(workspace string, after int64) { s.live.kept(ctx, db, workspace, after) }); err != nil {
			return nil, err
		}
	}

	app := fiber.New(fiber.Config{
		AppName:      "Drillgram",
		ErrorHandler: answerError,
		// What a handler reads from a request stays its own after the handler is done.
		Immutable: true,
		// The most c.Body() reads of a request, sent with its length or in pieces.
		BodyLimit: bodyLimit,
		// A handler is asked before the body is read: who may not write to a log has the server
		// read none of a large one, and only the log's own handler reads more than bodyLimit.
		StreamRequestBody: true,
	})

	api := app.Group("/api", s.sameSite, s.identify)
	// Before the limit of all the others, for it has its own (appendLimit).
	api.Post("/workspaces/:id/log", signedIn, s.appendLog)
	app.Use(smallBody)
	api.Get("/health", s.health)
	api.Get("/auth/config", s.authConfig)
	api.Get("/session", s.session)
	api.Post("/auth/login", s.login)
	api.Post("/auth/logout", s.logout)
	api.Get("/auth/oidc/start", s.startSSO)
	api.Get("/auth/oidc/callback", s.finishSSO)

	api.Get("/me", signedIn, s.me)
	api.Patch("/me", signedIn, s.editMe)
	api.Post("/me/password", signedIn, s.changeOwnPassword)

	api.Get("/me/tokens", signedIn, s.listTokens)
	api.Post("/me/tokens", signedIn, s.createToken)
	api.Delete("/me/tokens/:id", signedIn, s.revokeToken)

	api.Get("/users", admin, s.listUsers)
	api.Post("/users", admin, s.createUser)
	api.Patch("/users/:id", admin, s.editUser)
	api.Get("/people", signedIn, s.findPeople)

	api.Get("/workspaces", signedIn, s.listWorkspaces)
	api.Post("/workspaces", signedIn, s.createWorkspace)
	api.Get("/workspaces/:id", signedIn, s.getWorkspace)
	api.Patch("/workspaces/:id", signedIn, s.renameWorkspace)
	api.Delete("/workspaces/:id", signedIn, s.deleteWorkspace)
	api.Post("/workspaces/:id/opened", signedIn, s.markOpened)
	api.Put("/workspaces/:id/starred", signedIn, s.star)
	api.Get("/workspaces/:id/members", signedIn, s.listMembers)
	api.Post("/workspaces/:id/members", signedIn, s.addMember)
	api.Put("/workspaces/:id/members/:user", signedIn, s.setMemberRole)
	api.Delete("/workspaces/:id/members/:user", signedIn, s.removeMember)
	api.Get("/workspaces/:id/log", signedIn, s.readLog)
	api.Delete("/workspaces/:id/log", signedIn, s.clearLog)
	api.Get("/workspaces/:id/live", signedIn, s.enterLive)
	api.Put("/workspaces/:id/space", signedIn, s.moveWorkspace)
	api.Get("/workspaces/:id/links", signedIn, s.listLinks)
	api.Post("/workspaces/:id/links", signedIn, s.makeLink)
	api.Patch("/workspaces/:id/links/:kind", signedIn, s.setLinkRole)
	api.Delete("/workspaces/:id/links/:kind", signedIn, s.dropLink)
	api.Post("/links/:token", signedIn, s.followLink)

	api.Get("/workspaces/:id/git", signedIn, s.getGit)
	api.Put("/workspaces/:id/git", signedIn, s.prepareGit)
	api.Delete("/workspaces/:id/git", signedIn, s.disconnectGit)
	api.Post("/workspaces/:id/git/sync", signedIn, s.syncGit)
	api.Post("/workspaces/:id/git/host-key", signedIn, s.acceptHostKey)
	api.Post("/workspaces/:id/git/file", signedIn, s.fetchGitFile)
	api.Get("/workspaces/:id/git/notices", signedIn, s.listGitNotices)
	api.Get("/workspaces/:id/git/notices/:notice/file", signedIn, s.getGitNoticeFile)

	api.Get("/spaces", signedIn, s.listSpaces)
	api.Post("/spaces", signedIn, s.createSpace)
	api.Get("/spaces/:id", signedIn, s.getSpace)
	api.Patch("/spaces/:id", signedIn, s.renameSpace)
	api.Delete("/spaces/:id", signedIn, s.deleteSpace)
	api.Get("/spaces/:id/members", signedIn, s.listSpaceMembers)
	api.Post("/spaces/:id/members", signedIn, s.addSpaceMember)
	api.Put("/spaces/:id/members/:user", signedIn, s.setSpaceMemberRole)
	api.Delete("/spaces/:id/members/:user", signedIn, s.removeSpaceMember)
	api.Get("/spaces/:id/icons", signedIn, s.listIconSets)
	api.Get("/spaces/:id/icons/:prefix", signedIn, s.getIcons)
	api.Put("/spaces/:id/icons/:prefix", signedIn, s.addIcons)
	api.Delete("/spaces/:id/icons/:prefix", signedIn, s.removeIconSet)

	api.Get("/agent/socket", signedIn, s.agentSocket)
	api.Get("/agent/help", s.agentHelp)

	api.Use(func(fiber.Ctx) error {
		return fiber.NewError(fiber.StatusNotFound, "There is no such address in the API.")
	})
	// An agent's MCP client has an access token, knows the token of a tab, or the proxy names its user; a room asks
	// who is there itself.
	app.All("/mcp", s.mcpByToken, s.identify, s.mcp)
	app.Get("/signal/:room", s.identify, s.signal)
	if cfg.WebDir != "" {
		if err := serveWeb(app, cfg.WebDir); err != nil {
			return nil, err
		}
	}
	if s.git != nil {
		go s.git.Run(ctx)
	}
	return app, nil
}

func (s *server) makeFirstAdmin(ctx context.Context) error {
	if s.cfg.AdminEmail == "" {
		return nil
	}
	email, ok := cleanEmail(s.cfg.AdminEmail)
	if !ok {
		return errors.New("DRILLGRAM_ADMIN_EMAIL is no e-mail address")
	}
	if len(s.cfg.AdminPassword) < auth.MinPasswordLength {
		return errors.New("DRILLGRAM_ADMIN_PASSWORD is too short")
	}
	hash, err := auth.HashPassword(s.cfg.AdminPassword)
	if err != nil {
		return err
	}
	made, err := s.store.CreateFirstAdmin(ctx, store.NewUser{Email: email, Name: "Admin", PasswordHash: hash})
	if made {
		slog.Info("made the first admin", "email", email)
	}
	return err
}

// answerError turns what a handler returned into the answer: {"error": "…"} with its status.
func answerError(c fiber.Ctx, err error) error {
	status, message := fiber.StatusInternalServerError, "Something went wrong on the server."
	var known *fiber.Error
	switch {
	case errors.As(err, &known):
		status, message = known.Code, known.Message
	case errors.Is(err, store.ErrNotFound):
		status, message = fiber.StatusNotFound, "There is no such thing."
	default:
		slog.Error("request failed", "method", c.Method(), "path", c.Path(), "error", err)
	}
	return c.Status(status).JSON(fiber.Map{"error": message})
}

func refuse(status int, message string) error { return fiber.NewError(status, message) }

const (
	// bodyLimit is the most bytes a request may carry, on every route but the log's.
	bodyLimit = 4 << 20
	// appendLimit is the most an append to a log may carry (16 MiB). What the app writes as one
	// request weighs 16,000,000 bytes at most (LARGEST_CHANGE of apps/web's lib/largeChange.ts): the
	// largest image a drawing may hold (8,000,000 characters) twice over. The rest is for what
	// stands around the entries.
	appendLimit = 16 << 20
	// restLimit is how much more of an append over appendLimit is read, and thrown away, so that who
	// sends it gets the answer: a connection closed on what is still being sent is, to a browser,
	// a server that does not answer.
	restLimit = 64 << 20
)

// tooLarge is the answer to a request that carries more than its route takes.
var tooLarge = fiber.NewError(fiber.StatusRequestEntityTooLarge, "This request is larger than the server takes.")

// smallBody refuses a request that says it carries more than bodyLimit before anything of it is
// read. One that does not say how much it carries is held to it as it is read (c.Body).
func smallBody(c fiber.Ctx) error {
	if c.Request().Header.ContentLength() > bodyLimit {
		return tooLarge
	}
	return c.Next()
}

// body reads the JSON a request carries.
func body(c fiber.Ctx, into any) error {
	text := c.Body()
	if c.Response().StatusCode() == fiber.StatusRequestEntityTooLarge {
		return tooLarge
	}
	return readJSON(text, into)
}

// largeBody reads the JSON of a request that may carry up to limit bytes. It is for a route that
// has found by then that whoever asks may write there.
func largeBody(c fiber.Ctx, limit int64, into any) error {
	stream := c.Request().BodyStream()
	if stream == nil {
		return body(c, into)
	}
	// Not made as large as the request says it is: that is only said.
	text, err := io.ReadAll(io.LimitReader(stream, limit+1))
	if err != nil {
		return refuse(fiber.StatusBadRequest, "The request ended before all of it was there.")
	}
	if int64(len(text)) > limit {
		_, _ = io.Copy(io.Discard, io.LimitReader(stream, restLimit))
		return tooLarge
	}
	return readJSON(text, into)
}

func readJSON(text []byte, into any) error {
	if err := json.Unmarshal(text, into); err != nil {
		return refuse(fiber.StatusBadRequest, "The request carries no JSON that can be read.")
	}
	return nil
}

// sameSite refuses a request that changes something and comes from a page of another site: a
// browser sends the session cookie along with it. A browser says itself whether page and
// request are of one site (Sec-Fetch-Site), and no page can change that. One that does not
// (over plain HTTP) says where the page is from (Origin): that must be an address of this
// server. A request that says neither is from no browser.
func (s *server) sameSite(c fiber.Ctx) error {
	switch c.Method() {
	case fiber.MethodGet, fiber.MethodHead, fiber.MethodOptions:
		return c.Next()
	}
	const refusal = "This request comes from another site."
	if from := c.Get("Sec-Fetch-Site"); from != "" {
		if from != "same-origin" && from != "none" {
			return refuse(fiber.StatusForbidden, refusal)
		}
		return c.Next()
	}
	if origin := c.Get("Origin"); origin != "" && !s.isOwnOrigin(c, origin) {
		return refuse(fiber.StatusForbidden, refusal)
	}
	return c.Next()
}

// isOwnOrigin says whether a page's origin is an address of this server: the one it is told
// people reach it at, the host the request names, or the host the proxy in front says the
// request named. A page of another site cannot make a browser send either header as it likes.
func (s *server) isOwnOrigin(c fiber.Ctx, origin string) bool {
	from, err := url.Parse(origin)
	if err != nil || from.Host == "" {
		return false
	}
	if public, err := url.Parse(s.cfg.PublicURL); err == nil && s.cfg.PublicURL != "" {
		if strings.EqualFold(from.Scheme, public.Scheme) && strings.EqualFold(from.Host, public.Host) {
			return true
		}
		// The same host over another scheme is another origin.
		if strings.EqualFold(from.Host, public.Host) {
			return false
		}
	}
	return strings.EqualFold(from.Host, c.Host()) || strings.EqualFold(from.Host, c.Get("X-Forwarded-Host"))
}

func (s *server) health(c fiber.Ctx) error {
	if err := s.store.Ping(c.Context()); err != nil {
		return refuse(fiber.StatusServiceUnavailable, "The database does not answer.")
	}
	return c.JSON(fiber.Map{"status": "ok"})
}
