package store_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/mafigit/drillgram/apps/server/internal/store"
	"github.com/mafigit/drillgram/apps/server/internal/testdb"
)

// kept is a database with a user and a workspace of theirs.
type kept struct {
	t    *testing.T
	db   *store.Store
	sql  *pgx.Conn
	user string
	id   string
}

var place = store.GitPlace{Address: "ssh://git@example.org/team/diagrams.git", Branch: "main", File: "shop.drillgram.json"}

func keep(t *testing.T) *kept {
	t.Helper()
	ctx := context.Background()
	url := testdb.URL(t)
	db, err := store.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if err := db.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	conn, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close(ctx) })
	user, err := db.CreateUser(ctx, store.NewUser{Email: "ada@example.org", Name: "Ada", Role: "user"})
	if err != nil {
		t.Fatal(err)
	}
	k := &kept{t: t, db: db, sql: conn, user: user.ID}
	k.id = k.workspace("Shop")
	return k
}

func (k *kept) workspace(name string) string {
	k.t.Helper()
	workspace, err := k.db.CreateWorkspace(context.Background(), k.user, name, "")
	k.ok(err)
	return workspace.ID
}

func (k *kept) ok(err error) {
	k.t.Helper()
	if err != nil {
		k.t.Fatal(err)
	}
}

func (k *kept) exec(sql string, args ...any) {
	k.t.Helper()
	_, err := k.sql.Exec(context.Background(), sql, args...)
	k.ok(err)
}

func (k *kept) state(id string) store.Git {
	k.t.Helper()
	state, err := k.db.Git(context.Background(), id)
	k.ok(err)
	return state
}

func (k *kept) next(id string, place store.GitPlace) store.Git {
	k.t.Helper()
	state, err := k.db.PrepareGit(context.Background(), id, place, "SHA256:host", store.GitKey{Public: []byte("public of " + id), Private: []byte("sealed of " + id)})
	k.ok(err)
	return state
}

func (k *kept) lease(id string) store.GitJob {
	k.t.Helper()
	job, err := k.db.LeaseGit(context.Background(), id)
	k.ok(err)
	return job
}

// connected is a workspace that was synced once.
func (k *kept) connected(id string, place store.GitPlace) {
	k.t.Helper()
	k.next(id, place)
	k.ok(k.db.GitDone(context.Background(), k.lease(id), store.GitSynced{Commit: "c1", File: "{}", Name: "Shop", Head: k.head(id)}))
}

func (k *kept) head(id string) int64 {
	k.t.Helper()
	log, err := k.db.LogForGit(context.Background(), id)
	k.ok(err)
	return log.Head
}

func (k *kept) append(id string) {
	k.t.Helper()
	_, _, err := k.db.Append(context.Background(), id, k.user, k.head(id), []json.RawMessage{json.RawMessage(fmt.Sprintf(`{"id":"e%d"}`, time.Now().UnixNano()))})
	k.ok(err)
}

// due: in how many seconds the next sync is; -1: none is.
func (k *kept) due(id string) int {
	k.t.Helper()
	var seconds int
	k.ok(k.sql.QueryRow(context.Background(), "SELECT coalesce(round(extract(epoch FROM next_at - now()))::int, -1) FROM workspace_git WHERE workspace_id = $1", id).Scan(&seconds))
	return seconds
}

func (k *kept) isDue(id string, seconds int) {
	k.t.Helper()
	if due := k.due(id); due < seconds-3 || due > seconds+3 {
		k.t.Fatalf("the next sync is in %d s, want %d", due, seconds)
	}
}

func TestAKeyThatIsNotConnectedIsShownAgainAndGoesAfterAWeek(t *testing.T) {
	ctx := context.Background()
	k := keep(t)
	first := k.next(k.id, place)
	if first.Connected || first.GitPlace != place || string(first.PublicKey) != "public of "+k.id {
		t.Fatalf("made: %+v", first)
	}
	elsewhere := store.GitPlace{Address: "ssh://git@example.net/other.git", Branch: "docs", File: "a/b.json"}
	again, err := k.db.PrepareGit(ctx, k.id, elsewhere, "SHA256:other", store.GitKey{Public: []byte("another"), Private: []byte("another")})
	k.ok(err)
	if string(again.PublicKey) != string(first.PublicKey) || again.GitPlace != elsewhere || again.HostKey != "SHA256:other" {
		t.Fatalf("asked again: %+v", again)
	}

	k.exec("UPDATE workspace_git SET asked_at = now() - interval '6 days'")
	k.ok(k.db.DeleteOldGitKeys(ctx))
	k.state(k.id)
	k.exec("UPDATE workspace_git SET asked_at = now() - interval '8 days'")
	k.ok(k.db.DeleteOldGitKeys(ctx))
	if _, err := k.db.Git(ctx, k.id); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("a key of 8 days ago: %v", err)
	}

	// One that is connected stays, and is not given another place.
	k.connected(k.id, place)
	k.exec("UPDATE workspace_git SET asked_at = now() - interval '80 days'")
	k.ok(k.db.DeleteOldGitKeys(ctx))
	if !k.state(k.id).Connected {
		t.Fatal("it is not connected")
	}
	if _, err := k.db.PrepareGit(ctx, k.id, elsewhere, "", store.GitKey{Public: []byte("x"), Private: []byte("x")}); !errors.Is(err, store.ErrExists) {
		t.Fatalf("another place for one that is connected: %v", err)
	}
}

func TestAFileHasOneWorkspace(t *testing.T) {
	ctx := context.Background()
	k := keep(t)
	other := k.workspace("Other")
	// Two may ask; the first that is connected has it.
	k.next(other, place)
	k.connected(k.id, place)
	_, err := k.db.LeaseGit(ctx, other)
	if !errors.Is(err, store.ErrGitFileTaken) {
		t.Fatalf("a second workspace for the file: %v", err)
	}
	for _, told := range []string{k.id, "Shop", "Ada", "ada@"} {
		if strings.Contains(err.Error(), told) {
			t.Fatalf("the refusal tells of the other workspace: %v", err)
		}
	}
	if state := k.state(other); state.Connected {
		t.Fatal("it is connected all the same")
	}
	// The same file of another branch is another one.
	branch := place
	branch.Branch = "docs"
	k.connected(other, branch)
}

func TestTheDatabaseTakesNoPlaceLongerThanItsIndexNorWordsWithoutEnd(t *testing.T) {
	k := keep(t)
	refused := func(what string, err error) {
		t.Helper()
		var failure *pgconn.PgError
		if !errors.As(err, &failure) || failure.Code != "23514" {
			t.Fatalf("%s: %v", what, err)
		}
	}
	prepare := func(place store.GitPlace) error {
		_, err := k.db.PrepareGit(context.Background(), k.id, place, "", store.GitKey{Public: []byte("x"), Private: []byte("x")})
		return err
	}
	// The longest that is taken fits into the index too, whatever is in it.
	longest := store.GitPlace{Address: noise(store.LongestGitAddress), Branch: noise(store.LongestGitBranch), File: noise(store.LongestGitFile)}
	k.connected(k.id, longest)
	k.exec("DELETE FROM workspace_git")
	for what, longer := range map[string]store.GitPlace{
		"address": {Address: longest.Address + "é", Branch: "b", File: "f"},
		"branch":  {Address: "a", Branch: longest.Branch + "é", File: "f"},
		"file":    {Address: "a", Branch: "b", File: longest.File + "é"},
		"nothing": {},
	} {
		refused(what, prepare(longer))
	}
	k.connected(k.id, place)
	refused("words", k.db.GitFailed(context.Background(), k.lease(k.id), store.GitFailure{Code: "refused", Words: strings.Repeat("🙂", store.LongestGitWords+1)}))
}

// noise cannot be made smaller, as PostgreSQL would before it puts it into an index.
func noise(length int) string {
	text := make([]byte, length)
	state := uint32(length)
	for i := range text {
		state = state*1664525 + 1013904223
		text[i] = '!' + byte(state>>24)%90
	}
	return string(text)
}

func TestAChangeGoesOutAfterHalfAMinuteAndAtTheLatestAfterFive(t *testing.T) {
	ctx := context.Background()
	k := keep(t)
	// Neither one that is not connected nor a key alone is ever due.
	k.append(k.id)
	k.next(k.id, place)
	k.append(k.id)
	if due := k.due(k.id); due != -1 {
		t.Fatalf("a key alone is due in %d s", due)
	}
	k.connected(k.id, place)
	k.isDue(k.id, 300)
	k.append(k.id)
	k.isDue(k.id, 30)
	// Somebody who goes on drawing puts it off, but not for ever.
	k.exec("UPDATE workspace_git SET next_at = now() + interval '2 seconds', waiting_since = now() - interval '28 seconds'")
	k.append(k.id)
	k.isDue(k.id, 30)
	k.exec("UPDATE workspace_git SET waiting_since = now() - interval '290 seconds'")
	k.append(k.id)
	k.isDue(k.id, 10)

	// A new name is in the file too, and so is a "Start over".
	k.ok(k.db.GitDone(ctx, k.lease(k.id), store.GitSynced{Head: k.head(k.id)}))
	k.isDue(k.id, 300)
	k.ok(k.db.RenameWorkspace(ctx, k.id, "Web shop"))
	k.isDue(k.id, 30)
	k.ok(k.db.GitDone(ctx, k.lease(k.id), store.GitSynced{Head: k.head(k.id)}))
	k.isDue(k.id, 30) // The new name was not in it.
	k.ok(k.db.GitDone(ctx, k.lease(k.id), store.GitSynced{Head: k.head(k.id), Name: "Web shop"}))
	k.isDue(k.id, 300)
	_, err := k.db.ClearLog(ctx, k.id, k.user)
	k.ok(err)
	k.isDue(k.id, 30)

	// A change made while a sync was under way is not in it.
	job := k.lease(k.id)
	head := k.head(k.id)
	k.append(k.id)
	k.ok(k.db.GitDone(ctx, job, store.GitSynced{Head: head}))
	k.isDue(k.id, 30)
}

func TestOneServerAtATimeSyncsAWorkspace(t *testing.T) {
	ctx := context.Background()
	k := keep(t)
	k.connected(k.id, place)
	if job, err := k.db.LeaseDueGit(ctx); err != nil || job != nil {
		t.Fatalf("nothing is due: %+v, %v", job, err)
	}
	k.exec("UPDATE workspace_git SET next_at = now()")
	job, err := k.db.LeaseDueGit(ctx)
	k.ok(err)
	if job == nil || job.WorkspaceID != k.id || job.GitPlace != place || string(job.Private) != "sealed of "+k.id || job.HostKey != "SHA256:host" || job.Commit != "c1" {
		t.Fatalf("due: %+v", job)
	}
	if second, err := k.db.LeaseDueGit(ctx); err != nil || second != nil {
		t.Fatalf("leased twice: %+v, %v", second, err)
	}
	if _, err := k.db.LeaseGit(ctx, k.id); !errors.Is(err, store.ErrGitBusy) {
		t.Fatalf("leased by hand meanwhile: %v", err)
	}
	k.ok(k.db.RenewGit(ctx, *job))

	// A server that ended in the middle: its lease runs out, and it has no say any more.
	k.exec("UPDATE workspace_git SET leased_until = now() - interval '1 second'")
	next, err := k.db.LeaseDueGit(ctx)
	k.ok(err)
	if next == nil {
		t.Fatal("not leased again after the lease ran out")
	}
	entries := []json.RawMessage{json.RawMessage(`{"id":"late"}`)}
	for what, err := range map[string]error{
		"renewed": k.db.RenewGit(ctx, *job),
		"done":    k.db.GitDone(ctx, *job, store.GitSynced{Commit: "late"}),
		"failed":  k.db.GitFailed(ctx, *job, store.GitFailure{Code: "late"}),
		"brought": func() error { _, err := k.db.BringFromGit(ctx, *job, 0, store.FromGit{Entries: entries}); return err }(),
	} {
		if !errors.Is(err, store.ErrGitLeaseLost) {
			t.Fatalf("%s by the one before: %v", what, err)
		}
	}
	if state := k.state(k.id); state.Commit != "c1" || k.head(k.id) != 0 {
		t.Fatalf("the one before wrote: %+v", state)
	}
	k.ok(k.db.GitDone(ctx, *next, store.GitSynced{Commit: "c2"}))
	// Given back: by hand it can be leased at once.
	k.lease(k.id)
}

func TestASyncAnotherServerIsJustTakingIsPassedOver(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	k := keep(t)
	k.connected(k.id, place)
	k.exec("UPDATE workspace_git SET next_at = now()")
	taking, err := k.sql.Begin(ctx)
	k.ok(err)
	defer func() { _ = taking.Rollback(context.Background()) }()
	_, err = taking.Exec(ctx, "UPDATE workspace_git SET leased_by = gen_random_uuid(), leased_until = now() + interval '1 minute'")
	k.ok(err)
	// It neither waits for the other nor takes what the other has.
	if job, err := k.db.LeaseDueGit(ctx); err != nil || job != nil {
		t.Fatalf("%+v, %v", job, err)
	}
}

func TestWhatFailsIsTriedAgainEverMoreSeldomAndAChangedHostNever(t *testing.T) {
	ctx := context.Background()
	k := keep(t)
	k.connected(k.id, place)
	for i, minutes := range []int{1, 2, 4, 8, 16, 32, 60, 60} {
		k.ok(k.db.GitFailed(ctx, k.lease(k.id), store.GitFailure{Code: "notLetIn", Words: "publickey"}))
		k.isDue(k.id, minutes*60)
		state := k.state(k.id)
		if state.Error != "notLetIn" || state.ErrorWords != "publickey" || state.Tries != i+1 || state.FailingSince == nil || !state.Connected {
			t.Fatalf("failed %d times: %+v", i+1, state)
		}
		// Drawing on does not bring it forward.
		k.append(k.id)
		k.isDue(k.id, minutes*60)
	}
	k.ok(k.db.GitDone(ctx, k.lease(k.id), store.GitSynced{Commit: "c2", Head: k.head(k.id)}))
	if state := k.state(k.id); state.Error != "" || state.ErrorWords != "" || state.Tries != 0 || state.FailingSince != nil || state.Commit != "c2" {
		t.Fatalf("after it came through: %+v", state)
	}

	k.ok(k.db.GitFailed(ctx, k.lease(k.id), store.GitFailure{Code: "hostKey", OtherHostKey: "SHA256:new"}))
	k.append(k.id)
	if state := k.state(k.id); k.due(k.id) != -1 || state.OtherHostKey != "SHA256:new" || state.HostKey != "SHA256:host" {
		t.Fatalf("another host key: %+v, due in %d s", state, k.due(k.id))
	}
	// By hand it can be asked whether the host has the key again that was accepted.
	k.ok(k.db.GitDone(ctx, k.lease(k.id), store.GitSynced{Head: k.head(k.id)}))
	if state := k.state(k.id); state.OtherHostKey != "" || state.Error != "" {
		t.Fatalf("with the accepted key again: %+v", state)
	}
	k.isDue(k.id, 300)
}

func TestAHostKeyIsAcceptedAsItWasSeen(t *testing.T) {
	ctx := context.Background()
	k := keep(t)
	if err := k.db.AcceptGitHostKey(ctx, k.id, "SHA256:new"); !errors.Is(err, store.ErrNotFound) {
		t.Fatal(err)
	}
	failed := store.GitFailure{Code: "hostKey", Words: "x", OtherHostKey: "SHA256:new"}
	accepted := func() {
		t.Helper()
		k.ok(k.db.GitFailed(ctx, k.lease(k.id), failed))
		if err := k.db.AcceptGitHostKey(ctx, k.id, "SHA256:old"); !errors.Is(err, store.ErrStale) {
			t.Fatal(err)
		}
		k.ok(k.db.AcceptGitHostKey(ctx, k.id, "SHA256:new"))
		if state := k.state(k.id); state.HostKey != "SHA256:new" || state.OtherHostKey != "" || state.Error != "" || state.ErrorWords != "" || state.Tries != 0 || state.FailingSince != nil {
			t.Fatalf("accepted: %+v", state)
		}
	}
	// Before it is connected no sync is due: "Connect" is a person's to press.
	k.next(k.id, place)
	accepted()
	if due := k.due(k.id); due != -1 {
		t.Fatalf("a sync is due in %d s", due)
	}
	k.connected(k.id, place)
	accepted()
	k.isDue(k.id, 0)
}

func TestAFirstSyncThatFailsLeavesItUnconnected(t *testing.T) {
	ctx := context.Background()
	k := keep(t)
	k.next(k.id, place)
	k.ok(k.db.GitFailed(ctx, k.lease(k.id), store.GitFailure{Code: "notLetIn"}))
	if state := k.state(k.id); state.Connected || state.Error != "notLetIn" || k.due(k.id) != -1 {
		t.Fatalf("%+v, due in %d s", state, k.due(k.id))
	}
	// Its place is free for another one.
	k.connected(k.workspace("Other"), place)

	// A server that ended in the middle of the first: another one takes it up.
	third := k.workspace("Third")
	elsewhere := place
	elsewhere.File = "third.json"
	k.next(third, elsewhere)
	k.lease(third)
	if k.state(third).Connected {
		t.Fatal("connected before anything went through")
	}
	k.exec("UPDATE workspace_git SET leased_until = now() - interval '1 second'")
	if job, err := k.db.LeaseDueGit(ctx); err != nil || job == nil || job.WorkspaceID != third {
		t.Fatalf("%+v, %v", job, err)
	}
}

func TestWhatCameFromGitIsNobodysEntryAndSaysSo(t *testing.T) {
	ctx := context.Background()
	k := keep(t)
	k.append(k.id)
	k.connected(k.id, place)
	// Somebody who is called so is not the same.
	k.exec("UPDATE users SET name = 'git'")
	job := k.lease(k.id)
	head, err := k.db.BringFromGit(ctx, job, 1, store.FromGit{Entries: []json.RawMessage{json.RawMessage(`{"id":"b1"}`), json.RawMessage(`{"id":"b2"}`)}})
	k.ok(err)
	if head != 3 {
		t.Fatalf("head %d", head)
	}
	_, entries, err := k.db.Log(ctx, k.id, 0)
	k.ok(err)
	said := []string{}
	for _, entry := range entries {
		said = append(said, fmt.Sprintf("%d %t %q %t", entry.Seq, entry.By != "", entry.Name, entry.FromGit))
	}
	if want := []string{`1 true "git" false`, `2 false "" true`, `3 false "" true`}; !slices.Equal(said, want) {
		t.Fatalf("the log says %v, want %v", said, want)
	}

	// Somebody wrote since the log was read.
	if _, err := k.db.BringFromGit(ctx, job, 2, store.FromGit{Entries: []json.RawMessage{json.RawMessage(`{"id":"b3"}`)}}); !errors.Is(err, store.ErrStale) {
		t.Fatalf("after an entry it has not seen: %v", err)
	}
	// Started over there: the log is theirs, and the numbers go on.
	head, err = k.db.BringFromGit(ctx, job, 3, store.FromGit{Entries: []json.RawMessage{json.RawMessage(`{"type":"cleared"}`), json.RawMessage(`{"id":"n1"}`)}, Replace: true})
	k.ok(err)
	_, entries, err = k.db.Log(ctx, k.id, 0)
	k.ok(err)
	if head != 5 || len(entries) != 2 || entries[0].Seq != 4 || !entries[1].FromGit {
		t.Fatalf("head %d, %+v", head, entries)
	}
}

type notice struct {
	Notice string
	Bytes  int
	File   bool
}

func (k *kept) notices() []notice {
	k.t.Helper()
	rows, err := k.sql.Query(context.Background(), "SELECT notice::text, coalesce(file_bytes, 0), file IS NOT NULL FROM workspace_git_left ORDER BY at DESC")
	k.ok(err)
	all, err := pgx.CollectRows(rows, pgx.RowToStructByPos[notice])
	k.ok(err)
	return all
}

func (k *kept) bring(job store.GitJob, notice, file string) {
	k.t.Helper()
	_, err := k.db.BringFromGit(context.Background(), job, k.head(k.id), store.FromGit{Entries: []json.RawMessage{json.RawMessage(`{"type":"leftOut"}`)}, Notice: json.RawMessage(notice), File: file})
	k.ok(err)
}

func TestTheLastTenNoticesAreKeptWithFilesOf64MegabytesTogether(t *testing.T) {
	k := keep(t)
	k.connected(k.id, place)
	job := k.lease(k.id)
	for i := range 12 {
		k.bring(job, fmt.Sprintf(`{"title":"%d"}`, i), "small")
	}
	all := k.notices()
	if len(all) != 10 || all[0] != (notice{`{"title":"11"}`, 5, true}) || all[9].Notice != `{"title":"2"}` {
		t.Fatalf("%+v", all)
	}
	// Two of the largest fill it: the files of all before go, the notices stay.
	large := strings.Repeat("x", 32<<20)
	k.bring(job, `{"title":"large"}`, large)
	k.bring(job, `{"title":"larger"}`, large)
	all = k.notices()
	if len(all) != 10 || !all[0].File || !all[1].File {
		t.Fatalf("%+v", all)
	}
	for _, old := range all[2:] {
		if old.File || old.Bytes != 5 {
			t.Fatalf("%+v", all)
		}
	}
	// One without a file, as only values were written over.
	k.bring(job, `{"title":"over"}`, "")
	if all = k.notices(); all[0] != (notice{`{"title":"over"}`, 0, false}) || !all[1].File || !all[2].File {
		t.Fatalf("%+v", all)
	}
	// They go with the connection.
	k.exec("DELETE FROM workspace_git")
	if all = k.notices(); len(all) != 0 {
		t.Fatalf("%+v", all)
	}
}

// What jsonb would refuse: the name of a box may be anything that JSON can say.
func TestANoticeIsKeptWhateverTheNamesInItAre(t *testing.T) {
	k := keep(t)
	k.connected(k.id, place)
	odd := `{"title":"a \u0000 and \ud800"}`
	k.bring(k.lease(k.id), odd, `{"name":"\u0000"}`)
	if all := k.notices(); len(all) != 1 || all[0].Notice != odd {
		t.Fatalf("%+v", all)
	}
}

// The sync writes the log and the notice at the moment somebody disconnects: that waits, and then sees the notice.
func TestDisconnectWaitsForWhatASyncIsWriting(t *testing.T) {
	k := keep(t)
	ctx := context.Background()
	k.connected(k.id, place)
	k.bring(k.lease(k.id), `{"title":"seen"}`, "")
	var seen string
	k.ok(k.sql.QueryRow(ctx, "SELECT id::text FROM workspace_git_left").Scan(&seen))

	writes, err := k.sql.Begin(ctx)
	k.ok(err)
	for _, sql := range []string{"UPDATE workspace_git SET leased_until = now() + interval '1 minute'", `INSERT INTO workspace_git_left (workspace_id, notice) SELECT workspace_id, '{"title":"new"}' FROM workspace_git`} {
		_, err := writes.Exec(ctx, sql)
		k.ok(err)
	}
	answered := make(chan error, 1)
	go func() { answered <- k.db.DisconnectGit(ctx, k.id, []string{seen}) }()
	for waiting := false; !waiting; {
		select {
		case err := <-answered:
			t.Fatalf("it did not wait: %v", err)
		default:
			k.ok(writes.QueryRow(ctx, "SELECT EXISTS (SELECT FROM pg_locks WHERE NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database()) OR NOT granted AND locktype = 'transactionid')").Scan(&waiting))
		}
	}
	k.ok(writes.Commit(ctx))
	if err := <-answered; !errors.Is(err, store.ErrGitUnseen) {
		t.Fatalf("with a notice it did not know: %v", err)
	}
	if all := k.notices(); len(all) != 2 {
		t.Fatalf("%+v", all)
	}
	var both []string
	k.ok(k.sql.QueryRow(ctx, "SELECT array_agg(id::text) FROM workspace_git_left").Scan(&both))
	k.ok(k.db.DisconnectGit(ctx, k.id, append(both, "one that is gone since")))
	if err := k.db.DisconnectGit(ctx, k.id, both); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("once more: %v", err)
	}
}
