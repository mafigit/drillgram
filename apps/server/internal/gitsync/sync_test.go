package gitsync_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/gitsync"
	"github.com/mafigit/drillgram/apps/server/internal/store"
	"github.com/mafigit/drillgram/apps/server/internal/testdb"
	"github.com/mafigit/drillgram/apps/server/internal/testgit"
)

const file = "shop.drillgram.json"

// compiled is where the module is kept compiled, for all tests: each has a Syncer of its own.
var compiled string

func TestMain(m *testing.M) {
	var err error
	if compiled, err = os.MkdirTemp("", "drillgram-module-"); err != nil {
		panic(err)
	}
	failed := m.Run()
	_ = os.RemoveAll(compiled)
	os.Exit(failed)
}

// bench is a git host, a server's database with a workspace, and what syncs the two.
type bench struct {
	t    *testing.T
	host *testgit.Host
	db   *store.Store
	sql  *pgx.Conn
	sync *gitsync.Syncer
	cfg  config.Git
	user string
	id   string
	// told is what the open pages were told: after which entry the log has more.
	told []int64
}

func begin(t *testing.T, change ...func(*config.Git)) *bench {
	t.Helper()
	ctx := context.Background()
	b := &bench{t: t, host: testgit.New(t)}
	url := testdb.URL(t)
	var err error
	b.db, err = store.Open(ctx, url)
	b.ok(err)
	t.Cleanup(b.db.Close)
	b.ok(b.db.Migrate(ctx))
	b.sql, err = pgx.Connect(ctx, url)
	b.ok(err)
	t.Cleanup(func() { _ = b.sql.Close(ctx) })
	user, err := b.db.CreateUser(ctx, store.NewUser{Email: "ada@example.org", Name: "Ada", Role: "user"})
	b.ok(err)
	b.user = user.ID
	b.id = b.workspace("Shop")
	b.cfg = config.Git{Secret: []byte(strings.Repeat("s", 32)), PrivateAddresses: []*net.IPNet{network("127.0.0.1/32")}, AuthorEmail: "drillgram@noreply.invalid", CacheDir: compiled}
	for _, edit := range change {
		edit(&b.cfg)
	}
	b.sync = b.syncer(b.cfg)
	return b
}

func network(text string) *net.IPNet {
	_, network, err := net.ParseCIDR(text)
	if err != nil {
		panic(err)
	}
	return network
}

func (b *bench) syncer(cfg config.Git) *gitsync.Syncer {
	b.t.Helper()
	syncer, err := gitsync.New(cfg, b.db, func(_ string, after int64) { b.told = append(b.told, after) })
	b.ok(err)
	b.t.Cleanup(syncer.Close)
	return syncer
}

func (b *bench) ok(err error) {
	b.t.Helper()
	if err != nil {
		b.t.Fatal(err)
	}
}

func (b *bench) exec(sql string, args ...any) {
	b.t.Helper()
	_, err := b.sql.Exec(context.Background(), sql, args...)
	b.ok(err)
}

func (b *bench) workspace(name string) string {
	b.t.Helper()
	workspace, err := b.db.CreateWorkspace(context.Background(), b.user, name, "")
	b.ok(err)
	return workspace.ID
}

// entry is a change as the editor writes it; what is changed is given as JSON without its braces.
func entry(id, event string) string {
	return fmt.Sprintf(`{"id":%q,"type":"change","at":"2026-01-01T09:00:00.000Z","event":{%s}}`, id, event)
}

func box(id, name string) string {
	return entry(id, fmt.Sprintf(`"type":"objectAdded","view":"landscape","kind":"box","name":%q`, name))
}

func renamed(id, object, name string) string {
	return entry(id, fmt.Sprintf(`"type":"objectRenamed","object":%q,"name":%q`, object, name))
}

func gone(id, object string) string {
	return entry(id, fmt.Sprintf(`"type":"objectsRemoved","objects":[%q]`, object))
}

// draw is what somebody does in the app.
func (b *bench) draw(id string, entries ...string) {
	b.t.Helper()
	log, err := b.db.LogForGit(context.Background(), id)
	b.ok(err)
	_, _, err = b.db.Append(context.Background(), id, b.user, log.Head, raw(entries))
	b.ok(err)
}

func raw(entries []string) []json.RawMessage {
	all := make([]json.RawMessage, len(entries))
	for i, entry := range entries {
		all[i] = json.RawMessage(entry)
	}
	return all
}

// next is "Next": the key and the host's fingerprint.
func (b *bench) next(id, address, file string) store.Git {
	b.t.Helper()
	ctx := context.Background()
	place, err := b.sync.Place(ctx, address, "main", file)
	b.ok(err)
	print, err := b.sync.HostKey(ctx, place)
	b.ok(err)
	key, err := b.sync.NewKey(id)
	b.ok(err)
	git, err := b.db.PrepareGit(ctx, id, place, print, key)
	b.ok(err)
	return git
}

func (b *bench) connect(id string) {
	b.t.Helper()
	b.host.LetIn(gitsync.PublicLine(b.next(id, b.host.Address(), file).PublicKey))
	b.synced(id)
	b.host.Commands()
	b.told = nil
}

func (b *bench) synced(id string) {
	b.t.Helper()
	b.ok(b.sync.Sync(context.Background(), id))
	if state := b.state(id); !state.Connected || state.Error != "" || state.Commit != b.host.Tip() {
		b.t.Fatalf("after a sync: %+v; the branch is at %s", state, b.host.Tip())
	}
}

func (b *bench) state(id string) store.Git {
	b.t.Helper()
	state, err := b.db.Git(context.Background(), id)
	b.ok(err)
	return state
}

func isFailure(t *testing.T, err error, code string) *gitsync.Failure {
	t.Helper()
	var failure *gitsync.Failure
	if !errors.As(err, &failure) || failure.Code != code {
		t.Fatalf("%v, want %s", err, code)
	}
	if said := gitsync.Say(failure.Code, failure.Words, "ssh://git@example.org/x"); said == "" || strings.Contains(said, "%") {
		t.Fatalf("%s is said as %q", code, said)
	}
	return failure
}

// fails is a sync that must not come through; the state says the same.
func (b *bench) fails(id, code string) *gitsync.Failure {
	b.t.Helper()
	failure := isFailure(b.t, b.sync.Sync(context.Background(), id), code)
	if state := b.state(id); state.Error != code || state.ErrorWords != failure.Words {
		b.t.Fatalf("the state after %s: %+v", code, state)
	}
	return failure
}

// logged is the ids of a workspace's log, "*" after those that came from git; a mark for what was
// left out has an id too.
func (b *bench) logged(id string) string {
	b.t.Helper()
	_, entries, err := b.db.Log(context.Background(), id, 0)
	b.ok(err)
	return ids(entries, func(one store.LogEntry) (json.RawMessage, bool) { return one.Entry, one.FromGit })
}

func ids[T any](entries []T, of func(T) (json.RawMessage, bool)) string {
	said := []string{}
	for _, one := range entries {
		var entry struct{ ID, Type string }
		text, fromGit := of(one)
		if err := json.Unmarshal(text, &entry); err != nil {
			return err.Error()
		}
		if entry.ID == "" {
			entry.ID = entry.Type
		}
		if fromGit {
			entry.ID += "*"
		}
		said = append(said, entry.ID)
	}
	return strings.Join(said, " ")
}

type logFile struct {
	Format  string            `json:"format"`
	Version int               `json:"version"`
	Name    string            `json:"name"`
	Entries []json.RawMessage `json:"entries"`
}

func read(text string) logFile {
	var file logFile
	if err := json.Unmarshal([]byte(text), &file); err != nil {
		panic(err)
	}
	return file
}

func (f logFile) ids() string {
	return ids(f.Entries, func(entry json.RawMessage) (json.RawMessage, bool) { return entry, false })
}

// adding is a change of the file: more entries at its end.
func adding(entries ...string) func(string) string {
	return func(text string) string {
		file := read(text)
		file.Entries = append(file.Entries, raw(entries)...)
		return written(file)
	}
}

func written(file logFile) string {
	text, err := json.Marshal(file)
	if err != nil {
		panic(err)
	}
	return string(text)
}

func (b *bench) inFile() string { b.t.Helper(); return read(b.host.Read(file)).ids() }

func (b *bench) is(what, got, want string) {
	b.t.Helper()
	if got != want {
		b.t.Fatalf("%s: %s, want %s", what, got, want)
	}
}

func (b *bench) commits(want int) {
	b.t.Helper()
	if got := b.host.Commits(); got != want {
		b.t.Fatalf("%d commits, want %d", got, want)
	}
}

// ran is which commands the host ran: r for one that reads, w for one that writes.
func (b *bench) ran(want string) {
	b.t.Helper()
	got := ""
	for _, command := range b.host.Commands() {
		got += map[string]string{"git-upload-pack": "r", "git-receive-pack": "w"}[command]
	}
	b.is("the host ran", got, want)
}

func (b *bench) notices(id string) []string {
	b.t.Helper()
	rows, err := b.sql.Query(context.Background(), "SELECT notice->>'title' || CASE WHEN file IS NULL THEN '' ELSE ', with a file' END FROM workspace_git_left WHERE workspace_id = $1 ORDER BY at", id)
	b.ok(err)
	all, err := pgx.CollectRows(rows, pgx.RowTo[string])
	b.ok(err)
	return all
}

func TestTheWholeLogIsTheFirstCommitAndEachChangeOneMore(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"), box("a2", "Orders"))
	b.connect(b.id)
	b.commits(1)
	b.is("the commit", b.host.Last("%an <%ae> %cn <%ce> %s"), "Drillgram <drillgram@noreply.invalid> Drillgram <drillgram@noreply.invalid> Add Shop")
	now := read(b.host.Read(file))
	b.is("the file", fmt.Sprintf("%s %d %s: %s", now.Format, now.Version, now.Name, now.ids()), "drillgram-workspace 2 Shop: a1 a2")

	// Nothing new: the host is asked where the branch is, and that is all.
	b.synced(b.id)
	b.ran("r")
	b.commits(1)

	b.draw(b.id, box("a3", "Stock"))
	b.synced(b.id)
	b.commits(2)
	b.is("the commit", b.host.Last("%s"), "Update Shop")
	b.is("the file", b.inFile(), "a1 a2 a3")
	if len(b.told) != 0 {
		t.Fatalf("the open pages were told of their own changes: %v", b.told)
	}
}

// jsonb gives the fields of an entry back in an order of its own, and others write the file as they
// like: what counts is what the two logs say.
func TestTheSameLogMakesNoCommitWhateverTheOrderOfItsFields(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"), box("a2", "Orders"))
	b.connect(b.id)
	turned := func(text string) string {
		file := read(text)
		out := fmt.Sprintf("{\n  \"entries\": [\n")
		for i, entry := range file.Entries {
			var fields struct {
				ID    string `json:"id"`
				Event struct{ Type, View, Kind, Name string }
			}
			if err := json.Unmarshal(entry, &fields); err != nil {
				panic(err)
			}
			if i > 0 {
				out += ","
			}
			out += fmt.Sprintf(` {"event" : {"view": %q, "type": %q, "name": %q, "kind": %q}, "type": "change", "id": %q, "at": "2026-01-01T09:00:00.000Z"}`+"\n",
				fields.Event.View, fields.Event.Type, fields.Event.Name, fields.Event.Kind, fields.ID)
		}
		return out + fmt.Sprintf("], \"version\": 2, \"name\": %q, \"format\": %q }\n", file.Name, file.Format)
	}
	b.host.Commit(file, turned)
	theirs := b.host.Read(file)
	for range 2 {
		b.synced(b.id)
		b.commits(2)
	}
	b.is("the log", b.logged(b.id), "a1 a2")

	// The same with a change of theirs, fields in their order: it comes in, and nothing goes back.
	b.host.Commit(file, func(text string) string { return turned(adding(box("b1", "Payments"))(text)) })
	for range 2 {
		b.synced(b.id)
		b.commits(3)
	}
	b.is("the log", b.logged(b.id), "a1 a2 b1*")
	if b.host.Read(file) == theirs {
		t.Fatal("nothing was changed")
	}
	// A change here writes the file once, in our order, and then all is still.
	b.draw(b.id, box("a3", "Stock"))
	for range 3 {
		b.synced(b.id)
		b.commits(4)
	}
	b.is("the file", b.inFile(), "a1 a2 b1 a3")
}

func TestWhatBothSidesDidIsBroughtTogetherAndThenAllIsStill(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	b.host.Commit(file, adding(box("b1", "Payments")))
	b.draw(b.id, box("a2", "Orders"))
	b.synced(b.id)
	b.commits(3)
	b.is("the log", b.logged(b.id), "a1 a2 b1*")
	b.is("the file", b.inFile(), "a1 a2 b1")
	if !slices.Equal(b.told, []int64{2}) {
		t.Fatalf("the open pages were told %v", b.told)
	}
	b.synced(b.id)
	b.commits(3)
	if all := b.notices(b.id); len(all) != 0 {
		t.Fatalf("notices of nothing: %v", all)
	}
}

func TestWhatDoesNotFitIsToldOnceWithTheOtherSidesFile(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	b.host.Commit(file, adding(renamed("b1", "Shop", "Web shop"), box("b2", "Payments")))
	theirs := b.host.Read(file)
	b.draw(b.id, gone("a2", "Shop"))
	for range 3 {
		b.synced(b.id)
		b.commits(3)
	}
	b.is("the log", b.logged(b.id), "a1 a2 left b1* b2*")
	if all := b.notices(b.id); !slices.Equal(all, []string{"1 change was left out, with a file"}) {
		t.Fatalf("notices: %v", all)
	}
	var kept string
	b.ok(b.sql.QueryRow(context.Background(), "SELECT file FROM workspace_git_left").Scan(&kept))
	b.is("the file kept", kept, theirs)
}

// Nothing of the other side comes in, and the file is written without it: it is told before that, and
// not again where the file is not taken.
func TestWhatIsLeftOutIsToldOnceThoughNothingComesInAndThePushFails(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	b.host.Commit(file, adding(renamed("b1", "Shop", "Web shop")))
	theirs := b.host.Read(file)
	b.draw(b.id, gone("a2", "Shop"))
	b.host.Hook("pre-receive", "exit 1")
	for range 2 {
		b.fails(b.id, "refused")
		if all := b.notices(b.id); !slices.Equal(all, []string{"1 change was left out, with a file"}) {
			t.Fatalf("notices: %v", all)
		}
	}
	b.commits(2)
	b.host.Hook("pre-receive", "exit 0")
	b.synced(b.id)
	b.synced(b.id)
	b.commits(3)
	b.is("the log", b.logged(b.id), "a1 a2 left b1*")
	if all := b.notices(b.id); len(all) != 1 {
		t.Fatalf("notices: %v", all)
	}
	var kept string
	b.ok(b.sql.QueryRow(context.Background(), "SELECT file FROM workspace_git_left").Scan(&kept))
	b.is("the file kept", kept, theirs)
}

// Started over here, while the file has something new: it is not written over. New is also an entry that
// says something else under the same id.
func TestStartingOverHereTakesNothingAwayThatIsNew(t *testing.T) {
	for what, change := range map[string]func(string) string{
		"one more":      adding(box("b1", "Payments")),
		"one rewritten": func(text string) string { return strings.Replace(text, `"Orders"`, `"Payments"`, 1) },
	} {
		b := begin(t)
		b.draw(b.id, box("a1", "Shop"), box("a2", "Orders"))
		b.connect(b.id)
		b.host.Commit(file, change)
		theirs := b.host.Read(file)
		if !strings.Contains(theirs, "Payments") {
			t.Fatal(theirs)
		}
		_, err := b.db.ClearLog(context.Background(), b.id, b.user)
		b.ok(err)
		if err := b.sync.Sync(context.Background(), b.id); err == nil {
			t.Errorf("%s: it was taken away without a word; notices: %v; the file: %s", what, b.notices(b.id), b.inFile())
			continue
		}
		b.fails(b.id, "apart")
		b.is(what+": the file", b.host.Read(file), theirs)
		b.is(what+": the log", b.logged(b.id), "cleared")
	}
}

// Everybody who opens the workspace gets the notice, and others make it as long as they like.
func TestANoticeIsShortWhateverWasLeftOut(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	theirs := []string{}
	for i := range 150 {
		theirs = append(theirs, renamed(fmt.Sprintf("s%d", i), "Shop", fmt.Sprintf("Shop %d", i)))
	}
	b.host.Commit(file, adding(theirs...))
	b.draw(b.id, gone("a2", "Shop"))
	b.synced(b.id)
	var said string
	b.ok(b.sql.QueryRow(context.Background(), "SELECT notice->>'title' || ': ' || json_array_length(notice->'leftOut') || ' from ' || (notice->'leftOut'->0->>'entry') FROM workspace_git_left").Scan(&said))
	b.is("the notice", said, "150 changes were left out: 100 from s0")

	long := strings.Repeat("é", 2000)
	short, err := gitsync.ShortNotice(fmt.Sprintf(`{"title":"T","says":"S","open":"O","leftOut":[%s],"overwritten":{"title":"W","says":[%s]}}`,
		strings.Repeat(fmt.Sprintf(`{"entry":"1%[1]s","says":"2%[1]s","why":"3%[1]s"},`, long), 120)+`{"entry":"last"}`, strings.Repeat(`"4`+long+`",`, 120)+`"last"`))
	b.ok(err)
	cut := strings.Repeat("é", store.LongestGitWords-2) + "…"
	b.is("the short one", short, fmt.Sprintf(`{"title":"T","says":"S","leftOut":[%s],"open":"O","overwritten":{"title":"W","says":[%s]}}`,
		strings.TrimSuffix(strings.Repeat(fmt.Sprintf(`{"entry":"1%[1]s","says":"2%[1]s","why":"3%[1]s"},`, cut), 100), ","), strings.TrimSuffix(strings.Repeat(`"4`+cut+`",`, 100), ",")))
}

func TestWhatWasWrittenOverIsToldWithoutAFile(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	b.host.Commit(file, adding(renamed("b1", "Shop", "Web shop")))
	b.draw(b.id, renamed("a2", "Shop", "Store"))
	b.synced(b.id)
	if all := b.notices(b.id); !slices.Equal(all, []string{"1 value was written over"}) {
		t.Fatalf("notices: %v", all)
	}
}

// What others write into the file is refused as a whole, before anything of it is anywhere.
func TestAFileThatCannotBeKeptIsRefusedAsAWhole(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	good := b.host.Read(file)
	odd := func(name string) func(string) string {
		return func(string) string {
			return adding(box("b1", "Good"), strings.Replace(box("b2", "NAME"), "NAME", name, 1))(good)
		}
	}
	commits := 1
	for what, change := range map[string]func(string) string{
		"NUL in a name":            odd(`a\u0000b`),
		"NUL in a field's name":    func(string) string { return adding(`{"id":"b1","type":"change","a\u0000":1}`)(good) },
		"half a sign":              odd(`a\ud800b`),
		"marks of a conflict":      func(string) string { return "<<<<<<< HEAD\n" + good },
		"no UTF-8":                 func(string) string { return strings.Replace(good, "Shop", "Sh\xffp", 1) },
		"another file":             func(string) string { return `{"name":"x"}` },
		"a version still to come":  func(string) string { return strings.Replace(good, `"version":2`, `"version":3`, 1) },
		"an entry that is no more": func(string) string { return adding("7")(good) },
	} {
		b.host.Commit(file, change)
		commits++
		// In words of ours, and not the file's.
		if words := b.fails(b.id, "unreadable").Words; strings.Contains(words, "b1") || !strings.HasSuffix(words, ".") {
			t.Errorf("%s: %q", what, words)
		}
		b.commits(commits)
		b.is(what+": the log", b.logged(b.id), "a1")
		if all := b.notices(b.id); len(all) != 0 {
			t.Fatalf("%s: notices %v", what, all)
		}
	}
	// Mended, it goes on by itself.
	b.host.Commit(file, func(string) string { return adding(box("b9", `a \u0000`))(good) })
	b.synced(b.id)
	b.is("the log", b.logged(b.id), "a1 b9*")
}

// A change of a newer version is kept like any other, and nothing is put beside it by guessing.
func TestAChangeThisVersionDoesNotKnow(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	b.host.Commit(file, adding(entry("b1", `"type":"somethingNew"`)))
	b.synced(b.id)
	b.is("the log", b.logged(b.id), "a1 b1*")

	b.host.Commit(file, adding(entry("b2", `"type":"somethingNew"`)))
	b.draw(b.id, box("a2", "Orders"))
	b.fails(b.id, "unreadable")
	b.is("the log", b.logged(b.id), "a1 b1* a2")
}

func TestSomebodyWhoIsFasterIsBroughtInToo(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	// Somebody pushes between the look at the branch and the push.
	b.draw(b.id, box("a2", "Orders"))
	once := true
	b.host.Before(func(command string) {
		if command == "git-receive-pack" && once {
			once = false
			b.host.Commit(file, adding(box("b1", "Payments")))
		}
	})
	b.synced(b.id)
	b.commits(3)
	b.is("the log", b.logged(b.id), "a1 a2 b1*")
	b.is("the file", b.inFile(), "a1 a2 b1")

	// Somebody draws between the look at the log and what is brought in.
	b.host.Commit(file, adding(box("b2", "Billing")))
	drawn := false
	gitsync.Moment(t, func() {
		if !drawn {
			drawn = true
			b.draw(b.id, box("a3", "Stock"))
		}
	})
	b.synced(b.id)
	b.is("the log", b.logged(b.id), "a1 a2 b1* a3 b2*")
	b.is("the file", b.inFile(), "a1 a2 b1 a3 b2")
}

func TestWhoeverStartsOverIsFollowed(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	_, err := b.db.ClearLog(context.Background(), b.id, b.user)
	b.ok(err)
	b.draw(b.id, box("a2", "Anew"))
	b.synced(b.id)
	b.is("the file", b.inFile(), "cleared a2")
	b.is("the log", b.logged(b.id), "cleared a2")

	b.host.Commit(file, func(text string) string {
		file := read(text)
		file.Entries = raw([]string{`{"type":"cleared","at":"2026-01-02T09:00:00.000Z"}`, box("b1", "Theirs")})
		return written(file)
	})
	b.synced(b.id)
	b.commits(3)
	b.is("the log", b.logged(b.id), "cleared* b1*")
	// The numbers go on, so that an open page reads all of it.
	if !slices.Equal(b.told, []int64{3}) {
		t.Fatalf("the open pages were told %v", b.told)
	}
}

func TestTwoWorkspacesStayTwo(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	was := b.host.Read(file)
	b.exec("DELETE FROM workspace_git")

	other := b.workspace("Other")
	b.draw(other, box("o1", "Desk"))
	b.host.LetIn(gitsync.PublicLine(b.next(other, b.host.Address(), file).PublicKey))
	b.is("whose file it is", b.fails(other, "another").Words, "Shop")
	b.is("the file", b.host.Read(file), was)
	b.is("the log", b.logged(other), "o1")
	if b.state(other).Connected {
		t.Fatal("connected all the same")
	}

	// One with nothing in it takes the file: how a second server gets the workspace.
	empty := b.workspace("Mine")
	b.host.LetIn(gitsync.PublicLine(b.next(empty, b.host.Address(), file).PublicKey))
	b.synced(empty)
	b.is("the log", b.logged(empty), "a1*")
	b.commits(1)
}

func TestTheNameGoesOutWithTheNextSyncAndNeverComesIn(t *testing.T) {
	b := begin(t)
	ctx := context.Background()
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	b.ok(b.db.RenameWorkspace(ctx, b.id, "Web shop"))
	for range 2 {
		b.synced(b.id)
		b.commits(2)
	}
	b.is("the name", read(b.host.Read(file)).Name, "Web shop")

	// A name changed there is left as it is, so that two servers with one file do not go on for ever.
	b.host.Commit(file, func(text string) string {
		file := read(text)
		file.Name = "Theirs"
		return written(file)
	})
	b.synced(b.id)
	b.commits(3)
	log, err := b.db.LogForGit(ctx, b.id)
	b.ok(err)
	b.is("the workspace", log.Name, "Web shop")
}

func TestAFileThatIsGoneIsNotWrittenAnew(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	was := b.host.Read(file)
	b.host.Commit(file, func(string) string { return "" })
	b.draw(b.id, box("a2", "Orders"))
	b.fails(b.id, "gone")
	b.commits(2)
	b.host.Commit(file, func(string) string { return was })
	b.synced(b.id)
	b.is("the file", b.inFile(), "a1 a2")
}

func TestAHostWithAnotherKeyGetsNothing(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	accepted := b.host.Fingerprint()
	b.host.ChangeKey()
	b.draw(b.id, box("a2", "Orders"))
	b.fails(b.id, "hostKey")
	b.ran("")
	if state := b.state(b.id); state.HostKey != accepted || state.OtherHostKey != b.host.Fingerprint() {
		t.Fatalf("%+v; the host shows %s", state, b.host.Fingerprint())
	}
	b.exec("UPDATE workspace_git SET host_key = other_host_key")
	b.synced(b.id)
	b.is("the file", b.inFile(), "a1 a2")
}

func TestAKeyThatIsNotLetInConnectsNothing(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	key := b.next(b.id, b.host.Address(), file).PublicKey
	b.fails(b.id, "notLetIn")
	b.commits(0)
	if b.state(b.id).Connected {
		t.Fatal("connected all the same")
	}
	b.host.LetIn(gitsync.PublicLine(key))
	b.synced(b.id)
	b.commits(1)
}

// The other side's words are anybody's: they are made a text of one line, and not a long one.
func TestTheWordsOfARefusalAreMadeFitToShow(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	b.host.Hook("pre-receive", `printf 'Not on \033[31mmain\033[0m\000, <b>please</b>\377\r\n' >&2; head -c 5000 /dev/zero | tr '\0' 'x' >&2; exit 1`)
	b.draw(b.id, box("a2", "Orders"))
	words := b.fails(b.id, "refused").Words
	if !utf8.ValidString(words) || strings.ContainsFunc(words, func(r rune) bool { return r < ' ' || r == 0x7f }) || utf8.RuneCountInString(words) > store.LongestGitWords {
		t.Fatalf("%d: %q", utf8.RuneCountInString(words), words)
	}
	if !strings.Contains(words, "Not on") || !strings.Contains(words, "<b>please</b>") {
		t.Fatalf("%q", words)
	}
	b.commits(1)
}

func TestWhatIsNotThereIsSaid(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.host.LetIn(gitsync.PublicLine(b.next(b.id, b.host.Address()+"x", file).PublicKey))
	if words := b.fails(b.id, "noRepository").Words; !strings.Contains(words, "no such repository") {
		t.Fatalf("%q", words)
	}
	// A repository that has branches, and not this one.
	b.next(b.id, b.host.Address(), file)
	b.synced(b.id)
	b.exec("DELETE FROM workspace_git")
	b.host.LetIn(gitsync.PublicLine(b.next(b.id, b.host.Address(), file).PublicKey))
	b.exec("UPDATE workspace_git SET branch = 'docs'")
	b.fails(b.id, "noBranch")
	// A folder at the file's place.
	b.host.Commit("notes.txt", func(string) string { return "x" })
	b.next(b.id, b.host.Address(), "notes.txt/shop.json")
	b.fails(b.id, "notAFile")
}

func TestAHostThatSaysNothingIsNotWaitedForForEver(t *testing.T) {
	b := begin(t)
	gitsync.Silence(t, 300*time.Millisecond)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	b.ok(err)
	defer listener.Close()
	place := store.GitPlace{Address: "ssh://git@" + listener.Addr().String() + "/x.git", Branch: "main", File: file}
	began := time.Now()
	_, err = b.sync.HostKey(context.Background(), place)
	isFailure(t, err, "noAnswer")
	_ = listener.Close()
	_, err = b.sync.HostKey(context.Background(), place)
	isFailure(t, err, "noAnswer")
	if took := time.Since(began); took > 10*time.Second {
		t.Fatalf("it took %s", took)
	}
}

func TestASyncOfWhatWasDisconnectedMeanwhileWritesNothing(t *testing.T) {
	for what, sql := range map[string]string{"disconnected": "DELETE FROM workspace_git", "taken up by another server": "UPDATE workspace_git SET leased_by = gen_random_uuid()"} {
		b := begin(t)
		b.draw(b.id, box("a1", "Shop"))
		b.connect(b.id)
		b.draw(b.id, box("a2", "Orders"))
		gitsync.Moment(t, func() { b.exec(sql) })
		// Once with something to send, once with something to bring in too.
		for commits := 1; commits <= 2; commits++ {
			if err := b.sync.Sync(context.Background(), b.id); !errors.Is(err, store.ErrGitLeaseLost) && !errors.Is(err, store.ErrNotFound) {
				t.Fatalf("%s: %v", what, err)
			}
			b.commits(commits)
			b.is(what+": the log", b.logged(b.id), "a1 a2")
			if commits == 1 {
				b.host.Commit(file, adding(box("b1", "Payments")))
				b.exec("UPDATE workspace_git SET leased_until = NULL")
			}
		}
	}
}

func TestWhatTakesTooLongIsGivenUp(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	b.host.Commit(file, adding(box("b1", "Payments")))
	gitsync.Within(t, 2*time.Second)
	gitsync.Moment(t, func() { time.Sleep(2100 * time.Millisecond) })
	b.fails(b.id, "tooLong")
	b.is("the log", b.logged(b.id), "a1")
}

func TestAKeySealedWithAnotherSecret(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	changed := b.cfg
	changed.Secret = []byte(strings.Repeat("n", 32))
	b.sync = b.syncer(changed)
	b.fails(b.id, "secret")
	b.ran("")
	// With the old one beside it, it opens, and from then on without.
	changed.SecretOld = b.cfg.Secret
	b.sync = b.syncer(changed)
	b.synced(b.id)
	changed.SecretOld = nil
	b.sync = b.syncer(changed)
	b.synced(b.id)
}

func TestAWorkspaceTooLargeForAFileIsNotSent(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	gitsync.LargestFile(t, 1000)
	b.draw(b.id, box("a2", strings.Repeat("x", 1000)))
	b.fails(b.id, "tooLarge")
	b.commits(1)
}

// Only syncs wait for syncs: one slow host does not keep everybody else from connecting.
func TestWhereToIsAskedWhileASyncIsHeld(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	held, goOn := make(chan struct{}), make(chan struct{})
	first := true
	b.host.Before(func(string) {
		if first {
			first = false
			close(held)
			<-goOn
		}
	})
	ended := make(chan error, 1)
	go func() { ended <- b.sync.Sync(context.Background(), b.id) }()
	<-held
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	place, err := b.sync.Place(ctx, b.host.Address(), "main", "other.json")
	if err == nil {
		_, err = b.sync.HostKey(ctx, place)
	}
	short, end := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer end()
	_, waits := b.sync.File(short, b.id)
	close(goOn)
	b.ok(<-ended)
	b.ok(err)
	if !errors.Is(waits, context.DeadlineExceeded) {
		t.Fatalf("a file, which may be large, is read beside a sync: %v", waits)
	}
}

// A sync that did not begin leaves a word too: who asked for it may have their answer by then.
func TestWhyASyncDidNotBeginIsKept(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	other := b.workspace("Orders")
	b.next(other, b.host.Address(), file)
	b.fails(other, "taken")
	if state := b.state(other); state.Connected || state.FailingSince == nil {
		t.Fatalf("%+v", state)
	}
	if said := gitsync.Say("taken", "", b.host.Address()); said != "Another workspace of this server is kept in this file already." {
		t.Fatal(said)
	}
	b.commits(1)

	// Another server is at it, and longer than anybody waits.
	b.next(other, b.host.Address(), "other.json")
	b.exec("UPDATE workspace_git SET leased_by = gen_random_uuid(), leased_until = now() + interval '1 minute' WHERE workspace_id = $1", other)
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	isFailure(t, b.sync.Sync(ctx, other), "crowded")
	if state := b.state(other); state.Error != "" {
		t.Fatalf("noted beside the one that works on it: %+v", state)
	}
	b.exec("UPDATE workspace_git SET leased_until = now() - interval '1 minute' WHERE workspace_id = $1", other)
	held, goOn := make(chan struct{}), make(chan struct{})
	first := true
	b.host.Before(func(string) {
		if first {
			first = false
			close(held)
			<-goOn
		}
	})
	ended := make(chan error, 1)
	go func() { ended <- b.sync.Sync(context.Background(), b.id) }()
	<-held
	ctx, end := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer end()
	err := b.sync.Sync(ctx, other)
	state := b.state(other)
	close(goOn)
	b.ok(<-ended)
	isFailure(t, err, "crowded")
	if state.Error != "crowded" || state.Connected {
		t.Fatalf("%+v", state)
	}
	// The server ends: nobody's failure.
	ctx, stop := context.WithCancel(context.Background())
	stop()
	b.next(other, b.host.Address(), "other.json")
	if err := b.sync.Sync(ctx, other); !errors.Is(err, context.Canceled) || b.state(other).Error != "" {
		t.Fatalf("%v: %+v", err, b.state(other))
	}
}

// The module is ours, and what it says is checked all the same: a panic would end the server.
func TestAnAnswerThatIsNoneIsAnError(t *testing.T) {
	word := func(text string) string { return string([]byte{byte(len(text)), 0, 0, 0}) + text }
	for what, answer := range map[string]string{
		"nothing":            "",
		"half a length":      word("tip") + "\x01\x00",
		"a word cut short":   "\x04\x00\x00\x00tip",
		"a length too large": word("tip") + "\xff\xff\xff\xffabc",
		"a tip of nothing":   word("tip"),
		"no file said":       word("fetched") + word("c1"),
		"no file":            word("fetched") + word("c1") + word("file"),
		"done, and no word":  word("done"),
	} {
		if words, err := gitsync.Answered([]byte(answer)); err == nil {
			t.Errorf("%s: %q", what, words)
		}
	}
	if words, err := gitsync.Answered([]byte(word("fetched") + word("c1") + word("file") + word("{}"))); err != nil || len(words) != 4 {
		t.Fatal(words, err)
	}
}

func TestAFileCanBeHadWithoutConnecting(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	other := b.workspace("Orders")
	ctx := context.Background()
	if _, err := b.sync.File(ctx, other); !errors.Is(err, store.ErrNotFound) {
		t.Fatal(err)
	}
	line := gitsync.PublicLine(b.next(other, b.host.Address(), file).PublicKey)
	_, err := b.sync.File(ctx, other)
	isFailure(t, err, "notLetIn")
	b.host.LetIn(line)
	_, err = b.sync.File(ctx, other)
	isFailure(t, err, "gone")
	b.connect(b.id)
	got, err := b.sync.File(ctx, other)
	b.ok(err)
	b.is("the file", got, b.host.Read(file))
	b.host.Commit(file, func(string) string { return "{}" })
	_, err = b.sync.File(ctx, other)
	isFailure(t, err, "unreadable")
	b.ran("rr") // Since it was connected.
	if state := b.state(other); state.Connected || state.Error != "" {
		t.Fatalf("it left %+v", state)
	}
}

func TestAKeyThatWasNeverConnectedGoesByItself(t *testing.T) {
	b := begin(t)
	other := b.workspace("Orders")
	b.next(b.id, b.host.Address(), file)
	b.next(other, b.host.Address(), file)
	b.exec("UPDATE workspace_git SET asked_at = now() - interval '8 days' WHERE workspace_id = $1", b.id)
	ctx, stop := context.WithCancel(context.Background())
	ended := make(chan struct{})
	go func() {
		defer close(ended)
		b.sync.Run(ctx)
	}()
	for deadline := time.Now().Add(20 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		if _, err := b.db.Git(ctx, b.id); errors.Is(err, store.ErrNotFound) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the old key stays")
		}
	}
	stop()
	<-ended
	b.state(other)
}

func TestWhatIsDueIsSyncedByItself(t *testing.T) {
	b := begin(t)
	b.draw(b.id, box("a1", "Shop"))
	b.connect(b.id)
	gitsync.Tick(t, 20*time.Millisecond)
	ctx, stop := context.WithCancel(context.Background())
	ended := make(chan struct{})
	go func() {
		defer close(ended)
		b.sync.Run(ctx)
	}()
	b.draw(b.id, box("a2", "Orders"))
	time.Sleep(200 * time.Millisecond)
	b.commits(1) // It waits for more.
	b.exec("UPDATE workspace_git SET next_at = now()")
	for deadline := time.Now().Add(20 * time.Second); b.host.Commits() != 2; time.Sleep(20 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("no commit: %+v", b.state(b.id))
		}
	}
	stop()
	select {
	case <-ended:
	case <-time.After(20 * time.Second):
		t.Fatal("it does not end with the server")
	}
}
