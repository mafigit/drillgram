package gitsync

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tetratelabs/wazero"
	"golang.org/x/crypto/ssh"

	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/seal"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

const (
	dialWithin = 10 * time.Second
	askWithin  = time.Minute
	// noteWithin: to note how it went there is time also when the sync had none left.
	noteWithin = 10 * time.Second
	// renewEvery is less than half of the lease (internal/store).
	renewEvery = 30 * time.Second
	// rounds is how often a sync begins again as somebody else was faster.
	rounds = 5
)

// syncWithin is the longest a sync may take: others wait for it, and a file may be made so that it would take hours.
var syncWithin = 5 * time.Minute

// largestFile is the most bytes the file may have: the git client reads and sends no larger one.
var largestFile = 32 << 20

// logRead is told that the log was read and nothing is written yet: a test draws there.
var logRead = func() {}

var longest = struct{ Address, Branch, File int }{store.LongestGitAddress, store.LongestGitBranch, store.LongestGitFile}

// Syncer keeps workspaces and their files in git the same.
type Syncer struct {
	cfg    config.Git
	store  *store.Store
	box    *seal.Box
	kept   func(workspace string, after int64)
	engine engine
	// syncs: a sync takes much memory for a moment, so there is one at a time. asks: what a person
	// waits for that takes little, so that it does not wait for others' syncs.
	syncs, asks slot
}

// New makes a Syncer. kept is told, after something came from git into a workspace, after which
// entry its log has more. The module is compiled when the first host is asked.
func New(cfg config.Git, db *store.Store, kept func(workspace string, after int64)) (*Syncer, error) {
	box, err := seal.New(cfg.Secret, cfg.SecretOld)
	if err != nil {
		return nil, err
	}
	s := &Syncer{cfg: cfg, store: db, box: box, kept: kept, syncs: make(slot, 1), asks: make(slot, 1)}
	if cfg.CacheDir != "" {
		if s.engine.cache, err = wazero.NewCompilationCacheWithDir(cfg.CacheDir); err != nil {
			return nil, fmt.Errorf("DRILLGRAM_GIT_CACHE_DIR: %w", err)
		}
	}
	return s, nil
}

// Close gives back what the module holds. No sync may be under way.
func (s *Syncer) Close() { s.engine.close() }

// slot is held by one at a time.
type slot chan struct{}

// alone waits until nobody else has the slot; the function it gives lets the next one in.
func (s slot) alone(ctx context.Context) (func(), error) {
	select {
	case s <- struct{}{}:
		return func() { <-s }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// FieldError says which field of a place cannot be used, and why, for a person.
type FieldError struct {
	Field   string
	Message string
}

func (e *FieldError) Error() string { return e.Field + ": " + e.Message }

// Place checks where a workspace is to be kept, and gives it in the form it is kept in: a
// *FieldError where it cannot be. Nothing is connected to. What a branch and a file may be called
// the git client says, which checks it again before it sends anything.
func (s *Syncer) Place(ctx context.Context, repository, branch, file string) (store.GitPlace, error) {
	address, err := ParseAddress(repository)
	if err != nil {
		return store.GitPlace{}, &FieldError{"repository", "Give the SSH address, like git@example.org:team/diagrams.git."}
	}
	place := store.GitPlace{Address: address.String(), Branch: strings.TrimSpace(branch), File: strings.TrimSpace(file)}
	for _, one := range []struct {
		field, text string
		longest     int
	}{{"branch", place.Branch, longest.Branch}, {"file", place.File, longest.File}} {
		if len(one.text) > one.longest {
			return store.GitPlace{}, &FieldError{one.field, "This is too long."}
		}
	}
	done, err := s.asks.alone(ctx)
	if err != nil {
		return store.GitPlace{}, err
	}
	defer done()
	i, err := s.engine.start(ctx)
	if err != nil {
		return store.GitPlace{}, err
	}
	defer i.close()
	wrong, err := i.wrongName(address.Path, place.Branch, place.File)
	if err != nil {
		return store.GitPlace{}, err
	}
	switch wrong {
	case "":
		return place, nil
	case "repository":
		return store.GitPlace{}, &FieldError{wrong, "Give the SSH address, like git@example.org:team/diagrams.git."}
	case "branch":
		return store.GitPlace{}, &FieldError{wrong, "This is no name of a branch."}
	default:
		return store.GitPlace{}, &FieldError{"file", "Give the path of a file in the repository, like diagrams/shop.drillgram.json."}
	}
}

// HostKey asks a host for the fingerprint of its key, for a person to compare. Nothing is signed.
func (s *Syncer) HostKey(ctx context.Context, place store.GitPlace) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, askWithin)
	defer cancel()
	done, err := s.asks.alone(ctx)
	if err != nil {
		return "", err
	}
	defer done()
	i, err := s.engine.start(ctx)
	if err != nil {
		return "", err
	}
	defer i.close()
	err = s.connect(i, place.Address, make([]byte, ed25519.PublicKeySize), "")
	var failure *Failure
	if errors.As(err, &failure) && failure.Code == "hostKey" {
		return failure.OtherHostKey, nil
	}
	if err == nil {
		err = errors.New("a host was let in without a key that was accepted")
	}
	return "", inTime(ctx, err)
}

// NewKey makes a key pair for a workspace.
func (s *Syncer) NewKey(workspaceID string) (store.GitKey, error) {
	public, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return store.GitKey{}, err
	}
	return store.GitKey{Public: public, Private: s.box.Seal(workspaceID, private.Seed())}, nil
}

// PublicLine is a public key as a host takes it. It names neither a person nor the workspace.
func PublicLine(public []byte) string {
	key, err := ssh.NewPublicKey(ed25519.PublicKey(public))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(ssh.MarshalAuthorizedKey(key))) + " drillgram"
}

func (s *Syncer) connect(i *instance, address string, public []byte, accepted string) error {
	read, err := ParseAddress(address)
	if err != nil {
		return err
	}
	dialer := &net.Dialer{Timeout: min(dialWithin, silence), Control: onlyAllowed(s.cfg.PrivateAddresses)}
	if err := i.dial(dialer, net.JoinHostPort(read.Host, strconv.Itoa(read.Port))); err != nil {
		return err
	}
	_, err = i.git("connect", read.User, string(public), accepted)
	return err
}

// Sync brings one workspace and its file together now: the first time, which connects it, or as
// somebody asked for it. A *Failure is kept as well, also of one that did not begin: who asked may
// have their answer by then. It waits where another sync is under way, as long as ctx lets it.
func (s *Syncer) Sync(ctx context.Context, workspaceID string) error {
	done, err := s.syncs.alone(ctx)
	if err != nil {
		return s.notBegun(ctx, workspaceID, err)
	}
	defer done()
	for {
		job, err := s.store.LeaseGit(ctx, workspaceID)
		if err == nil {
			// Begun, it goes to its end, whether or not somebody still waits for it.
			return s.work(context.WithoutCancel(ctx), job)
		}
		if !errors.Is(err, store.ErrGitBusy) {
			return s.notBegun(ctx, workspaceID, err)
		}
		// Another server's.
		select {
		case <-time.After(500 * time.Millisecond):
		case <-ctx.Done():
			return s.notBegun(ctx, workspaceID, ctx.Err())
		}
	}
}

// notBegun notes why a sync did not begin, where that is for a person to know.
func (s *Syncer) notBegun(ctx context.Context, workspaceID string, err error) error {
	var failure *Failure
	switch {
	case errors.Is(err, store.ErrGitFileTaken):
		// Not which workspace, nor whose: who asks may not be allowed to know.
		failure = fails("taken", "")
	case errors.Is(err, context.DeadlineExceeded):
		failure = fails("crowded", "")
	default:
		return err
	}
	note, end := context.WithTimeout(context.WithoutCancel(ctx), noteWithin)
	defer end()
	if err := s.store.GitNotBegun(note, workspaceID, failure.Code); err != nil {
		return err
	}
	return failure
}

// work does a sync and notes how it went.
func (s *Syncer) work(ctx context.Context, job store.GitJob) error {
	within, cancel := context.WithTimeout(ctx, syncWithin)
	defer cancel()
	within, lost := context.WithCancelCause(within)
	defer lost(nil)
	go func() {
		for {
			select {
			case <-within.Done():
				return
			case <-time.After(renewEvery):
				if err := s.store.RenewGit(within, job); errors.Is(err, store.ErrGitLeaseLost) {
					lost(err)
				}
			}
		}
	}()
	synced, err := s.bring(within, job)
	note, end := context.WithTimeout(context.WithoutCancel(ctx), noteWithin)
	defer end()
	if err == nil {
		return s.store.GitDone(note, job, synced)
	}
	// Disconnected meanwhile, or another server's: nothing to note.
	if errors.Is(err, store.ErrGitLeaseLost) || errors.Is(err, store.ErrNotFound) {
		return store.ErrGitLeaseLost
	}
	if ctx.Err() != nil {
		return err
	}
	err = inTime(within, err)
	var failure *Failure
	if !errors.As(err, &failure) {
		slog.Error("a workspace was not synced with git", "workspace", job.WorkspaceID, "error", err)
		failure = &Failure{Code: "failed"}
	} else {
		slog.Warn("a workspace was not synced with git", "workspace", job.WorkspaceID, "why", failure.Code)
	}
	if err := s.store.GitFailed(note, job, store.GitFailure{Code: failure.Code, Words: failure.Words, OtherHostKey: failure.OtherHostKey}); err != nil {
		return err
	}
	return failure
}

// inTime says of an error at the end of the time there was what it was: a host that is waited for says so itself.
func inTime(ctx context.Context, err error) error {
	if errors.Is(err, context.DeadlineExceeded) && errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return fails("tooLong", "")
	}
	return err
}

// key is the private key of a job; old: it is sealed with the secret before this one.
func (s *Syncer) key(job store.GitJob) (key ed25519.PrivateKey, old bool, err error) {
	seed, old, err := s.box.Open(job.WorkspaceID, job.Private)
	if err != nil || len(seed) != ed25519.SeedSize {
		return nil, false, fails("secret", "")
	}
	return ed25519.NewKeyFromSeed(seed), old, nil
}

// enter connects to the host of a job with its key, and gives the place there as the git client asks for it.
func (s *Syncer) enter(i *instance, job store.GitJob, key ed25519.PrivateKey) ([]string, error) {
	address, err := ParseAddress(job.Address)
	if err != nil {
		return nil, err
	}
	i.key = key
	if err := s.connect(i, job.Address, job.Public, job.HostKey); err != nil {
		return nil, err
	}
	return []string{address.Path, job.Branch, job.File}, nil
}

// File is the file as it is in the repository now, one that can be read. Nothing is noted, and the
// workspace need not be connected: the file may be another workspace's.
func (s *Syncer) File(ctx context.Context, workspaceID string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, askWithin)
	defer cancel()
	job, err := s.store.GitToRead(ctx, workspaceID)
	if err != nil {
		return "", err
	}
	key, _, err := s.key(job)
	if err != nil {
		return "", err
	}
	done, err := s.syncs.alone(ctx)
	if err != nil {
		return "", err
	}
	defer done()
	i, err := s.engine.start(ctx)
	if err != nil {
		return "", err
	}
	defer i.close()
	place, err := s.enter(i, job, key)
	if err != nil {
		return "", inTime(ctx, err)
	}
	there, err := i.fetch(place)
	if err != nil {
		return "", inTime(ctx, err)
	}
	if there.file == nil {
		return "", fails("gone", "")
	}
	return string(there.file), nil
}

// bring is one sync: what the branch has, the log, the two brought together, and each written
// where it lacks something. Where somebody else was faster, it begins again.
func (s *Syncer) bring(ctx context.Context, job store.GitJob) (store.GitSynced, error) {
	none := store.GitSynced{}
	key, old, err := s.key(job)
	if err != nil {
		return none, err
	}
	if old {
		if err := s.store.ResealGit(ctx, job, s.box.Seal(job.WorkspaceID, key.Seed())); err != nil {
			return none, err
		}
	}
	i, err := s.engine.start(ctx)
	if err != nil {
		return none, err
	}
	defer i.close()
	place, err := s.enter(i, job, key)
	if err != nil {
		return none, err
	}

	// Most of the time nothing is new.
	if job.Commit != "" {
		tip, err := i.git(append([]string{"tip"}, place...)...)
		if err != nil {
			return none, err
		}
		head, name, err := s.store.GitHead(ctx, job.WorkspaceID)
		if err != nil {
			return none, err
		}
		if tip[1] == job.Commit && head == job.Head && name == job.Name {
			return store.GitSynced{Head: head}, nil
		}
	}

	var there theirs
	fetched := false
	for range rounds {
		if !fetched {
			if there, err = i.fetch(place); err != nil {
				return none, err
			}
			fetched = true
		}
		if there.file == nil && job.Commit != "" {
			return none, fails("gone", "")
		}
		log, err := s.store.LogForGit(ctx, job.WorkspaceID)
		if err != nil {
			return none, err
		}
		logRead()
		log, writes, err := s.together(ctx, i, job, log, there)
		if errors.Is(err, store.ErrStale) {
			continue
		}
		if err != nil {
			return none, err
		}
		synced := store.GitSynced{Commit: there.commit, Name: log.Name, Head: log.Head}
		if there.file != nil {
			synced.File = string(there.file)
		}
		// A new name is a change of ours; one that is only another there is not, or two servers with
		// one file would write it in turns.
		if !writes && (job.Name == "" || job.Name == log.Name) {
			return synced, nil
		}
		if synced.File, err = i.write(log); err != nil {
			return none, err
		}
		what := "Update "
		if there.file == nil {
			what = "Add "
		}
		// What is sent is this one's to send: not after another server took the sync up, nor once disconnected.
		if err := s.store.RenewGit(ctx, job); err != nil {
			return none, err
		}
		pushed, err := i.git("push", synced.File, "Drillgram", s.cfg.AuthorEmail, what+fit(log.Name), strconv.FormatInt(time.Now().Unix(), 10))
		if err != nil {
			return none, err
		}
		switch pushed[0] {
		case "done":
			synced.Commit = pushed[1]
			return synced, nil
		case "same":
			return synced, nil
		}
		fetched = false
	}
	return none, fails("busy", "")
}

// theirs is what the branch has: no file where there is none yet.
type theirs struct {
	commit  string
	file    []byte
	name    string
	entries []json.RawMessage
}

func (i *instance) fetch(place []string) (theirs, error) {
	said, err := i.git(append(append([]string{"fetch"}, place...), strconv.Itoa(largestFile), "")...)
	if err != nil {
		return theirs{}, err
	}
	there := theirs{commit: said[1]}
	if said[2] == "none" {
		return there, nil
	}
	there.file = []byte(said[3])
	there.name, there.entries, err = i.read(there.file)
	return there, err
}

// read reads a file. One that others wrote is refused as a whole where anything in it cannot be
// read or kept, before anything of it is anywhere.
func (i *instance) read(file []byte) (string, []json.RawMessage, error) {
	if !utf8.Valid(file) {
		return "", nil, fails("unreadable", "The file is not in UTF-8.")
	}
	var read struct {
		Name                     string
		Entries                  []json.RawMessage
		Refused, Unported, Error string
	}
	if err := i.rule("log_file", map[string]string{"op": "read", "text": string(file)}, &read); err != nil {
		return "", nil, err
	}
	switch {
	case read.Refused != "":
		return "", nil, fails("unreadable", read.Refused)
	case read.Unported != "":
		return "", nil, fails("unreadable", "The file holds something this version cannot read: half a sign, a number too large, or values too deep in others.")
	case read.Error != "":
		return "", nil, errors.New("log_file: " + read.Error)
	}
	for _, entry := range read.Entries {
		if hasNUL(entry) {
			return "", nil, fails("unreadable", "The file holds the character U+0000, which cannot be kept.")
		}
	}
	return read.Name, read.Entries, nil
}

// hasNUL says whether a text of JSON has U+0000, which PostgreSQL takes into no jsonb: only ever
// written as \u0000, and not after a backslash that is itself one.
func hasNUL(entry []byte) bool {
	for at := 0; ; at += 2 {
		next := bytes.IndexByte(entry[at:], '\\')
		if next < 0 {
			return false
		}
		at += next
		if bytes.HasPrefix(entry[at:], []byte(`\u0000`)) {
			return true
		}
		if at+2 > len(entry) {
			return false
		}
	}
}

// write is the file of a log.
func (i *instance) write(log store.GitLog) (string, error) {
	var written struct{ Text, Refused, Unported, Error string }
	if err := i.rule("log_file", struct {
		Op      string            `json:"op"`
		Name    string            `json:"name"`
		Entries []json.RawMessage `json:"entries"`
	}{"write", log.Name, some(log.Entries)}, &written); err != nil {
		return "", err
	}
	if written.Text == "" {
		return "", fmt.Errorf("log_file: %s%s%s", written.Refused, written.Unported, written.Error)
	}
	return written.Text, nil
}

// some is a list that is [] in JSON where it is empty.
func some(entries []json.RawMessage) []json.RawMessage {
	if entries == nil {
		return []json.RawMessage{}
	}
	return entries
}

// together brings the log and the file together and writes into the log what it lacks. It gives the
// log as it is then, and whether the file lacks something. ErrStale: somebody wrote meanwhile.
func (s *Syncer) together(ctx context.Context, i *instance, job store.GitJob, log store.GitLog, there theirs) (store.GitLog, bool, error) {
	if there.file == nil {
		return log, true, nil
	}
	asked := struct {
		First  []json.RawMessage `json:"first"`
		Second []json.RawMessage `json:"second"`
		Synced []json.RawMessage `json:"synced,omitempty"`
	}{First: some(log.Entries), Second: some(there.entries)}
	if last, err := s.store.GitSyncedFile(ctx, job.WorkspaceID); err != nil {
		return log, false, err
	} else if last != "" {
		if _, asked.Synced, err = i.read([]byte(last)); err != nil {
			return log, false, err
		}
	}
	var both struct {
		Fits        bool
		Entries     []json.RawMessage
		Write       struct{ First, Second bool }
		StartedOver string
		LeftOut     []json.RawMessage
		Overwritten []json.RawMessage
		Misfit      struct{ Reason string }
		Unported    string
		Error       string
	}
	if err := i.rule("bring_together", asked, &both); err != nil {
		return log, false, err
	}
	switch {
	case both.Error != "":
		return log, false, errors.New("bring_together: " + both.Error)
	case both.Unported != "" || both.Misfit.Reason == "unreadable":
		return log, false, fails("unreadable", "The file holds a change this version does not know.")
	case both.Misfit.Reason == "noSharedStart":
		return log, false, fails("another", there.name)
	case !both.Fits:
		return log, false, fails("apart", "")
	case !both.Write.First:
		// Nobody is told anything here, and there is nothing to tell: whatever is left out leaves a mark
		// in the log, and only an entry that comes in writes a value over, so both write the first side.
		// Where the log was started over here, the file is as it was synced last, entry by entry, or the
		// two do not fit. bringTogetherAny.spec.ts holds that for any two logs.
		return log, both.Write.Second, nil
	case len(both.Entries) < len(log.Entries) && both.StartedOver != "second":
		return log, false, errors.New("bring_together: the log has fewer entries than before")
	}
	from := store.FromGit{Entries: both.Entries, Replace: both.StartedOver == "second"}
	if !from.Replace {
		from.Entries = both.Entries[len(log.Entries):]
	}
	var err error
	if from.Notice, from.File, err = i.notice(asked.Second, both.LeftOut, both.Overwritten, there.file); err != nil {
		return log, false, err
	}
	after := log.Head
	if log.Head, err = s.store.BringFromGit(ctx, job, after, from); err != nil {
		return log, false, err
	}
	log.Entries = both.Entries
	s.kept(job.WorkspaceID, after)
	return log, both.Write.Second, nil
}

// longestList is how many of what was left out or written over a notice names. Its title counts all.
const longestList = 100

// told is a notice as the core says it (brought_notice).
type told struct {
	Title       string       `json:"title"`
	Says        string       `json:"says"`
	LeftOut     []toldLeft   `json:"leftOut"`
	Open        string       `json:"open,omitempty"`
	Overwritten *toldWritten `json:"overwritten,omitempty"`
}

type toldLeft struct {
	Entry string `json:"entry"`
	Says  string `json:"says,omitempty"`
	Why   string `json:"why"`
}

type toldWritten struct {
	Title string   `json:"title"`
	Says  []string `json:"says"`
}

// short is a notice that can be shown: every page that opens the workspace gets it, and what is
// named in it others wrote, as many and as long as they like.
func (t told) short() (json.RawMessage, error) {
	t.LeftOut = t.LeftOut[:min(len(t.LeftOut), longestList)]
	for i, one := range t.LeftOut {
		t.LeftOut[i] = toldLeft{fit(one.Entry), fit(one.Says), fit(one.Why)}
	}
	if t.Overwritten != nil {
		t.Overwritten.Says = t.Overwritten.Says[:min(len(t.Overwritten.Says), longestList)]
		for i, says := range t.Overwritten.Says {
			t.Overwritten.Says[i] = fit(says)
		}
	}
	return json.Marshal(t)
}

const wordless = `{"title":"Changes were left out or written over","says":"This version cannot say which. The copy of the other side has all of them.","leftOut":[],"open":"Open as a workspace"}`

// notice is what a person is told of what was left out or written over, and the other side's file
// where that has something the workspace has not.
func (i *instance) notice(second, leftOut, overwritten []json.RawMessage, file []byte) (json.RawMessage, string, error) {
	if len(leftOut) == 0 && len(overwritten) == 0 {
		return nil, "", nil
	}
	var said json.RawMessage
	if err := i.rule("brought_notice", map[string]any{"second": some(second), "leftOut": some(leftOut), "overwritten": some(overwritten)}, &said); err != nil {
		return nil, "", err
	}
	if string(said) == "null" {
		return nil, "", nil
	}
	var notice struct {
		told
		Unported, Error string
	}
	if err := json.Unmarshal(said, &notice); err != nil {
		return nil, "", err
	}
	if notice.Title == "" {
		// A change it has no words for: that something was left out is told all the same.
		slog.Error("what git brought is not told in words", "error", notice.Unported+notice.Error)
		return json.RawMessage(wordless), string(file), nil
	}
	said, err := notice.short()
	if err != nil || notice.Open == "" {
		return said, "", err
	}
	return said, string(file), nil
}
