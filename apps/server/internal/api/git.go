package api

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"time"

	"github.com/gofiber/fiber/v3"

	"github.com/mafigit/drillgram/apps/server/internal/gitsync"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// A workspace kept in a git repository as well (J199): what its dialog and its notices ask for. An
// owner changes it, a member sees it, and nobody else knows of it: a repository's address is private.

// gitWaitsWithin is how long a sync somebody asked for waits for others before it is given up.
const gitWaitsWithin = 10 * time.Minute

// gitAsksWithin is how long "Next" and the file of a host may take, waiting for others too.
var gitAsksWithin = 45 * time.Second

// gitAnswersWithin is how long the answer to "Sync now" waits for the sync, which goes on after it:
// a proxy in front gives up on a request that takes a minute.
var gitAnswersWithin = 25 * time.Second

type gitView struct {
	Repository string `json:"repository"`
	Branch     string `json:"branch"`
	File       string `json:"file"`
	PublicKey  string `json:"publicKey"`
	// HostKey is the fingerprint an owner accepted, or is to compare before "Connect"; OtherHostKey
	// another one that the host shows since.
	HostKey      string `json:"hostKey"`
	OtherHostKey string `json:"otherHostKey"`
	Connected    bool   `json:"connected"`
	Syncing      bool   `json:"syncing"`
	// SyncedAgo is how many seconds ago the last sync came through: no time, as a browser's clock may be wrong.
	SyncedAgo *int      `json:"syncedAgo"`
	Commit    string    `json:"commit"`
	Error     *gitError `json:"error"`
}

type gitError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	// Words are the other side's own, to show as text and as theirs.
	Words    string `json:"words"`
	SinceAgo *int   `json:"sinceAgo"`
}

func ago(at *time.Time) *int {
	if at == nil {
		return nil
	}
	seconds := max(0, int(time.Since(*at).Seconds()))
	return &seconds
}

var (
	errNoGit       = refuse(fiber.StatusNotFound, "This server keeps no workspace in git.")
	errNotInGit    = refuse(fiber.StatusNotFound, "This workspace is not connected with a repository.")
	errGitBusy     = refuse(fiber.StatusServiceUnavailable, "The server is busy with other repositories. Try it again in a moment.")
	errNoOtherCopy = refuse(fiber.StatusNotFound, "The copy of the other side is not there any more.")
)

// gitWorkspace is the workspace of a request of an owner that changes something of its repository.
func (s *server) gitWorkspace(c fiber.Ctx) (string, error) {
	workspace, _, err := s.workspace(c, store.RoleOwner)
	if err != nil {
		return "", err
	}
	if s.git == nil {
		return "", errNoGit
	}
	return workspace.ID, nil
}

// gitMember says whether who asks may know of a workspace's repository. Who came by a view link
// (J137) may not, and is answered as where there is nothing to know.
func (s *server) gitMember(c fiber.Ctx) (store.Workspace, bool, error) {
	workspace, asking, err := s.workspace(c, store.RoleViewer)
	if err != nil || s.git == nil {
		return workspace, false, err
	}
	member, err := s.store.IsMember(c.Context(), workspace.ID, asking.user.ID)
	return workspace, member, err
}

// getGit is GET /api/workspaces/:id/git: how a workspace stands with its repository.
func (s *server) getGit(c fiber.Ctx) error {
	workspace, member, err := s.gitMember(c)
	if err != nil {
		return err
	}
	if !member {
		return c.JSON(fiber.Map{"available": false})
	}
	return s.answerGit(c, workspace.ID, workspace.Role == store.RoleOwner)
}

func (s *server) answerGit(c fiber.Ctx, workspaceID string, owner bool) error {
	// Asked first: a sync that ends in between has written what is read then.
	syncing := s.gitSyncs.underWay(workspaceID)
	git, err := s.store.Git(c.Context(), workspaceID)
	// Before it is connected it is only what an owner is about to do.
	if errors.Is(err, store.ErrNotFound) || err == nil && !git.Connected && !owner {
		return c.JSON(fiber.Map{"available": true, "with": "key", "git": nil})
	}
	if err != nil {
		return err
	}
	view := gitView{
		Repository: git.Address, Branch: git.Branch, File: git.File, PublicKey: gitsync.PublicLine(git.PublicKey),
		HostKey: git.HostKey, OtherHostKey: git.OtherHostKey, Connected: git.Connected, Syncing: syncing || git.Syncing,
		SyncedAgo: ago(git.SyncedAt), Commit: git.Commit,
	}
	if git.Error != "" {
		view.Error = &gitError{Code: git.Error, Message: gitsync.Say(git.Error, git.ErrorWords, git.Address), Words: git.ErrorWords, SinceAgo: ago(git.FailingSince)}
	}
	return c.JSON(fiber.Map{"available": true, "with": "key", "git": view})
}

// prepareGit is PUT /api/workspaces/:id/git, the dialog's "Next": where to, and the answer has the
// key to let in and the host's fingerprint. Nothing is sent to the repository.
func (s *server) prepareGit(c fiber.Ctx) error {
	id, err := s.gitWorkspace(c)
	if err != nil {
		return err
	}
	var sent struct {
		Repository string `json:"repository"`
		Branch     string `json:"branch"`
		File       string `json:"file"`
	}
	if err := body(c, &sent); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), gitAsksWithin)
	defer cancel()
	place, err := s.git.Place(ctx, sent.Repository, sent.Branch, sent.File)
	var wrong *gitsync.FieldError
	if errors.As(err, &wrong) {
		return wrongField(c, wrong.Field, wrong.Message)
	}
	if err != nil {
		return gitRefusal(err)
	}
	hostKey, err := s.git.HostKey(ctx, place)
	var failure *gitsync.Failure
	if errors.As(err, &failure) {
		return wrongField(c, "repository", gitsync.Say(failure.Code, failure.Words, place.Address))
	}
	if err != nil {
		return gitRefusal(err)
	}
	key, err := s.git.NewKey(id)
	if err != nil {
		return err
	}
	if _, err := s.store.PrepareGit(c.Context(), id, place, hostKey, key); err != nil {
		return gitRefusal(err)
	}
	return s.answerGit(c, id, true)
}

func wrongField(c fiber.Ctx, field, message string) error {
	return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": message, "field": field})
}

// gitRefusal is what is said of an error of the store or of a sync that did not begin.
func gitRefusal(err error) error {
	switch {
	case errors.Is(err, store.ErrNotFound):
		return errNotInGit
	case errors.Is(err, store.ErrExists):
		return refuse(fiber.StatusConflict, "This workspace is connected already. Disconnect it first.")
	case errors.Is(err, store.ErrGitUnseen):
		return refuse(fiber.StatusConflict, "A sync left something out that you have not seen yet. Look at it, then disconnect.")
	case errors.Is(err, context.DeadlineExceeded):
		return errGitBusy
	}
	return err
}

// syncGit is POST /api/workspaces/:id/git/sync, "Connect" and "Sync now". A sync that failed is no
// failed request: the answer is how it stands, with why.
func (s *server) syncGit(c fiber.Ctx) error {
	id, err := s.gitWorkspace(c)
	if err != nil {
		return err
	}
	return s.syncAndAnswer(c, id)
}

func (s *server) syncAndAnswer(c fiber.Ctx, id string) error {
	one := s.gitSyncs.start(id, func() error {
		ctx, cancel := context.WithTimeout(s.running, gitWaitsWithin)
		defer cancel()
		return s.git.Sync(ctx, id)
	})
	select {
	case <-one.ended:
		var failure *gitsync.Failure
		// Disconnected meanwhile is how it stands, too.
		if one.err != nil && !errors.As(one.err, &failure) && !errors.Is(one.err, store.ErrGitLeaseLost) {
			return gitRefusal(one.err)
		}
	case <-time.After(gitAnswersWithin):
	}
	return s.answerGit(c, id, true)
}

// gitSyncs are the syncs somebody asked for, from when they were until they end: whoever asks again
// meanwhile waits for the same one.
type gitSyncs struct {
	mu    sync.Mutex
	under map[string]*gitSync
}

type gitSync struct {
	ended chan struct{}
	err   error // Once ended.
}

func (g *gitSyncs) start(workspaceID string, does func() error) *gitSync {
	g.mu.Lock()
	defer g.mu.Unlock()
	if one := g.under[workspaceID]; one != nil {
		return one
	}
	one := &gitSync{ended: make(chan struct{})}
	if g.under == nil {
		g.under = map[string]*gitSync{}
	}
	g.under[workspaceID] = one
	go func() {
		one.err = does()
		g.mu.Lock()
		delete(g.under, workspaceID)
		g.mu.Unlock()
		close(one.ended)
	}()
	return one
}

func (g *gitSyncs) underWay(workspaceID string) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.under[workspaceID] != nil
}

// acceptHostKey is POST /api/workspaces/:id/git/host-key: an owner accepts the host's new key, with
// the fingerprint they saw. Then what waited goes out.
func (s *server) acceptHostKey(c fiber.Ctx) error {
	id, err := s.gitWorkspace(c)
	if err != nil {
		return err
	}
	var sent struct {
		Accept string `json:"accept"`
	}
	if err := body(c, &sent); err != nil {
		return err
	}
	err = s.store.AcceptGitHostKey(c.Context(), id, sent.Accept)
	if errors.Is(err, store.ErrStale) {
		return refuse(fiber.StatusConflict, "The host does not show this key any more. Compare the one it shows now.")
	}
	if err != nil {
		return gitRefusal(err)
	}
	return s.syncAndAnswer(c, id)
}

// disconnectGit is DELETE /api/workspaces/:id/git. The file stays in the repository; the key, the
// notices and their files go. The page says which notices it shows; one that does not shows none.
func (s *server) disconnectGit(c fiber.Ctx) error {
	id, err := s.gitWorkspace(c)
	if err != nil {
		return err
	}
	var sent struct {
		Seen []string `json:"seen"`
	}
	if len(c.Body()) > 0 {
		if err := body(c, &sent); err != nil {
			return err
		}
	}
	if err := s.store.DisconnectGit(c.Context(), id, sent.Seen); err != nil {
		return gitRefusal(err)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// fetchGitFile is POST /api/workspaces/:id/git/file: the file as it is in the repository now, for a
// workspace of its own where it is another one's.
func (s *server) fetchGitFile(c fiber.Ctx) error {
	id, err := s.gitWorkspace(c)
	if err != nil {
		return err
	}
	git, err := s.store.Git(c.Context(), id)
	if err != nil {
		return gitRefusal(err)
	}
	ctx, cancel := context.WithTimeout(c.Context(), gitAsksWithin)
	defer cancel()
	file, err := s.git.File(ctx, id)
	var failure *gitsync.Failure
	if errors.As(err, &failure) {
		return refuse(fiber.StatusConflict, gitsync.Say(failure.Code, failure.Words, git.Address))
	}
	if err != nil {
		return gitRefusal(err)
	}
	return giveFile(c, file)
}

// giveFile gives out what others wrote: as data, never as a page of this origin.
func giveFile(c fiber.Ctx, file string) error {
	asData(c)
	c.Set(fiber.HeaderContentType, fiber.MIMEApplicationJSONCharsetUTF8)
	return c.SendString(file)
}

type gitNoticeView struct {
	ID string `json:"id"`
	// Ago is how many seconds ago the sync was.
	Ago    *int            `json:"ago"`
	Notice json.RawMessage `json:"notice"`
	// File: "kept"; "gone" where it made room for newer ones; "" where nothing is missing.
	File string `json:"file"`
}

// listGitNotices is GET /api/workspaces/:id/git/notices: the last ones, the newest first.
func (s *server) listGitNotices(c fiber.Ctx) error {
	workspace, member, err := s.gitMember(c)
	if err != nil {
		return err
	}
	views := []gitNoticeView{}
	if !member {
		return c.JSON(views)
	}
	notices, err := s.store.GitNotices(c.Context(), workspace.ID)
	if err != nil {
		return err
	}
	for _, one := range notices {
		view := gitNoticeView{ID: one.ID, Ago: ago(&one.At), Notice: one.Notice}
		switch {
		case one.HasFile:
			view.File = "kept"
		case one.HadFile:
			view.File = "gone"
		}
		views = append(views, view)
	}
	return c.JSON(views)
}

// getGitNoticeFile is GET /api/workspaces/:id/git/notices/:notice/file: the other side's file of then.
func (s *server) getGitNoticeFile(c fiber.Ctx) error {
	workspace, member, err := s.gitMember(c)
	if err != nil {
		return err
	}
	if !member {
		return errNoOtherCopy
	}
	file, err := s.store.GitNoticeFile(c.Context(), workspace.ID, c.Params("notice"))
	if errors.Is(err, store.ErrNotFound) {
		return errNoOtherCopy
	}
	if err != nil {
		return err
	}
	return giveFile(c, file)
}
