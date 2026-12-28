package api_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/mafigit/drillgram/apps/server/internal/api"
	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/testgit"
)

// J199: a workspace kept in a git repository, as its dialog asks for it. What a sync does is tested
// in internal/gitsync; here, who may and what is said.

type gitView struct {
	Available bool   `json:"available"`
	With      string `json:"with"`
	Git       *struct {
		Repository   string `json:"repository"`
		Branch       string `json:"branch"`
		File         string `json:"file"`
		PublicKey    string `json:"publicKey"`
		HostKey      string `json:"hostKey"`
		OtherHostKey string `json:"otherHostKey"`
		Connected    bool   `json:"connected"`
		Syncing      bool   `json:"syncing"`
		SyncedAgo    *int   `json:"syncedAgo"`
		Commit       string `json:"commit"`
		Error        *struct {
			Code     string `json:"code"`
			Message  string `json:"message"`
			Words    string `json:"words"`
			SinceAgo *int   `json:"sinceAgo"`
		} `json:"error"`
	} `json:"git"`
}

type gitNotice struct {
	ID     string `json:"id"`
	Ago    *int   `json:"ago"`
	File   string `json:"file"`
	Notice struct {
		Title string `json:"title"`
	} `json:"notice"`
}

const gitFile = "shop.drillgram.json"

// compiled is where the git client stays compiled for all tests.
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

func withGit(cfg *config.Config) {
	cfg.Git.Secret = []byte(strings.Repeat("s", 32))
	cfg.Git.CacheDir = compiled
	cfg.Git.PrivateAddresses = []*net.IPNet{{IP: net.IPv4(127, 0, 0, 1).To4(), Mask: net.CIDRMask(32, 32)}}
}

func gitPath(workspace string) string { return "/api/workspaces/" + workspace + "/git" }

func gitState(c *client, workspace string) gitView {
	c.s.t.Helper()
	return viewOf(c.get(gitPath(workspace)))
}

func viewOf(got *reply) gitView {
	got.t.Helper()
	var view gitView
	got.is(http.StatusOK).into(&view)
	return view
}

func toRepository(host *testgit.Host) obj {
	return obj{"repository": host.Address(), "branch": "main", "file": gitFile}
}

// connects is the way through the dialog; the key is let in in between.
func connects(c *client, workspace string, host *testgit.Host) {
	c.s.t.Helper()
	host.LetIn(viewOf(c.put(gitPath(workspace), toRepository(host))).Git.PublicKey)
	syncs(c, workspace, host)
}

// syncs presses "Sync now", or "Connect", which has to come through.
func syncs(c *client, workspace string, host *testgit.Host) {
	c.s.t.Helper()
	view := viewOf(c.post(gitPath(workspace)+"/sync", nil))
	if view.With != "key" || view.Git == nil || !view.Git.Connected || view.Git.Syncing || view.Git.Error != nil || view.Git.Commit != host.Tip() {
		c.s.t.Fatalf("after a sync: %+v; the branch is at %s", view.Git, host.Tip())
	}
}

func gitEntry(id, event string) obj {
	return obj{"id": id, "type": "change", "at": "2026-01-01T09:00:00.000Z", "event": json.RawMessage("{" + event + "}")}
}

func drawn(id, name string) obj {
	return gitEntry(id, fmt.Sprintf(`"type":"objectAdded","view":"landscape","kind":"box","name":%q`, name))
}

func draws(c *client, workspace string, entries ...obj) {
	c.s.t.Helper()
	head := c.get("/api/workspaces/" + workspace).is(http.StatusOK).field("head")
	c.post("/api/workspaces/"+workspace+"/log", obj{"after": head, "entries": entries}).is(http.StatusOK)
}

// adds is what somebody who has the repository alone writes into the file.
func adds(host *testgit.Host, entries ...obj) {
	host.Commit(gitFile, func(text string) string {
		var file map[string]any
		if err := json.Unmarshal([]byte(text), &file); err != nil {
			return err.Error()
		}
		for _, entry := range entries {
			file["entries"] = append(file["entries"].([]any), entry)
		}
		now, _ := json.Marshal(file)
		return string(now)
	})
}

// leavesOut has the other side give the box "Shop" another name while it is deleted here: a notice.
func leavesOut(c *client, workspace string, host *testgit.Host) {
	c.s.t.Helper()
	adds(host, gitEntry("theirs", `"type":"objectRenamed","object":"Shop","name":"Web Shop"`))
	draws(c, workspace, gitEntry("ours", `"type":"objectsRemoved","objects":["Shop"]`))
	syncs(c, workspace, host)
}

func gitNotices(c *client, workspace string) []gitNotice {
	c.s.t.Helper()
	var all []gitNotice
	c.get(gitPath(workspace) + "/notices").is(http.StatusOK).into(&all)
	return all
}

// disconnects presses "Disconnect" with these notices before one.
func disconnects(c *client, workspace string, before ...gitNotice) *reply {
	c.s.t.Helper()
	seen := []string{}
	for _, one := range before {
		seen = append(seen, one.ID)
	}
	return c.call(http.MethodDelete, gitPath(workspace), obj{"seen": seen})
}

func TestAnOwnerConnectsAWorkspaceWithARepository(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	draws(ada, id, drawn("a1", "Shop"))
	if got := gitState(ada, id); !got.Available || got.With != "key" || got.Git != nil {
		t.Fatalf("a workspace that is not connected: %+v", got)
	}
	ada.post(gitPath(id)+"/sync", nil).is(http.StatusNotFound)

	// "Next": the key to let in and the fingerprint to compare. Nothing runs at the host.
	first := viewOf(ada.put(gitPath(id), toRepository(host))).Git
	if first.Repository != host.Address() || first.Branch != "main" || first.File != gitFile || first.HostKey != host.Fingerprint() ||
		!strings.HasPrefix(first.PublicKey, "ssh-ed25519 ") || !strings.HasSuffix(first.PublicKey, " drillgram") || first.Connected || first.SyncedAgo != nil || first.Error != nil {
		t.Fatalf("before it is connected: %+v", first)
	}
	if ran := host.Commands(); len(ran) != 0 {
		t.Fatalf("the host ran %v", ran)
	}
	// "Next" again shows the same key.
	if again := viewOf(ada.put(gitPath(id), toRepository(host))).Git; again.PublicKey != first.PublicKey {
		t.Fatalf("another key: %q, then %q", first.PublicKey, again.PublicKey)
	}

	// Not let in yet: said, and to be pressed again.
	failed := viewOf(ada.post(gitPath(id)+"/sync", nil)).Git
	if failed.Connected || failed.Error == nil || failed.Error.Code != "notLetIn" || !strings.Contains(failed.Error.Message, "127.0.0.1 did not let the key in") || failed.Error.SinceAgo == nil {
		t.Fatalf("with a key that is not let in: %+v, %+v", failed, failed.Error)
	}
	host.LetIn(first.PublicKey)
	syncs(ada, id, host)
	if got := gitState(ada, id).Git; got.SyncedAgo == nil || *got.SyncedAgo < 0 || *got.SyncedAgo > 60 {
		t.Fatalf("connected: %+v", got)
	}

	draws(ada, id, drawn("a2", "Orders"))
	syncs(ada, id, host)
	syncs(ada, id, host)
	if got := host.Commits(); got != 2 {
		t.Fatalf("%d commits, want 2", got)
	}
	ada.put(gitPath(id), toRepository(host)).is(http.StatusConflict)
}

func TestWhatCannotBeUsedIsSaidAtItsField(t *testing.T) {
	s := start(t, withGit)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	silent, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	nobody := silent.Addr().String()
	_ = silent.Close()
	for _, one := range []struct{ repository, branch, file, field, says string }{
		{"https://example.org/team/diagrams.git", "main", gitFile, "repository", "Give the SSH address"},
		{"ssh://git@127.0.0.2/x.git", "main", gitFile, "repository", "does not connect to private addresses"},
		{"ssh://git@" + nobody + "/x.git", "main", gitFile, "repository", "127.0.0.1 did not answer."},
		{"git@example.org:x.git", "a..b", gitFile, "branch", "no name of a branch"},
		{"git@example.org:x.git", "main", "../x", "file", "path of a file"},
		{"git@example.org:x.git", "main", strings.Repeat("x", 1001), "file", "too long"},
	} {
		got := ada.put(gitPath(id), obj{"repository": one.repository, "branch": one.branch, "file": one.file}).is(http.StatusBadRequest)
		if said, _ := got.field("error").(string); got.field("field") != one.field || !strings.Contains(said, one.says) {
			t.Fatalf("%+v: %s", one, got.body)
		}
	}
	if got := gitState(ada, id); got.Git != nil {
		t.Fatalf("something was kept: %+v", got.Git)
	}
}

func TestOnlyMembersKnowWhereAWorkspaceIsKeptAndOnlyOwnersChangeIt(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada, ben, cleo, dora, guest, eve := s.user("ada@example.org"), s.user("ben@example.org"), s.user("cleo@example.org"), s.user("dora@example.org"), s.user("guest@example.org"), s.user("eve@example.org")
	space := newSpace(t, ada, "Team").ID
	id := newIn(t, ada, space, "Shop").ID
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "editor"}).is(http.StatusCreated)
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "cleo@example.org", "role": "viewer"}).is(http.StatusCreated)
	ada.post("/api/spaces/"+space+"/members", obj{"email": "dora@example.org", "role": "viewer"}).is(http.StatusCreated)
	var link linkView
	ada.post("/api/workspaces/"+id+"/links", obj{"kind": "view"}).is(http.StatusCreated).into(&link)
	guest.post("/api/links/"+link.Token, nil).is(http.StatusOK)

	draws(ada, id, drawn("a1", "Shop"))
	key := viewOf(ada.put(gitPath(id), toRepository(host))).Git.PublicKey
	// What an owner is about to do is not said yet.
	for name, member := range map[string]*client{"an editor": ben, "a viewer": cleo, "a member of the space": dora} {
		if got := gitState(member, id); !got.Available || got.Git != nil {
			t.Fatalf("%s, before it is connected: %+v", name, got.Git)
		}
	}
	host.LetIn(key)
	syncs(ada, id, host)
	leavesOut(ada, id, host)
	kept := gitNotices(ada, id)
	if len(kept) != 1 {
		t.Fatalf("the notices are %+v", kept)
	}
	copied := gitPath(id) + "/notices/" + kept[0].ID + "/file"

	for name, member := range map[string]*client{"an editor": ben, "a viewer": cleo, "a member of the space": dora} {
		if got := gitState(member, id).Git; got == nil || got.Repository != host.Address() || !got.Connected {
			t.Fatalf("%s sees %+v", name, got)
		}
		if got := gitNotices(member, id); len(got) != 1 {
			t.Fatalf("%s sees the notices %+v", name, got)
		}
		member.get(copied).is(http.StatusOK)
	}
	// Who came by a link sees the workspace, and no word of the repository: as if there were none.
	guest.get("/api/workspaces/" + id).is(http.StatusOK)
	if got := guest.get(gitPath(id)).is(http.StatusOK).body; got != `{"available":false}` {
		t.Fatalf("a guest is told %s", got)
	}
	if got := guest.get(gitPath(id) + "/notices").is(http.StatusOK).body; got != `[]` {
		t.Fatalf("a guest is told of the notices %s", got)
	}
	guest.get(copied).is(http.StatusNotFound)
	for _, path := range []string{"", "/notices", "/notices/" + kept[0].ID + "/file"} {
		eve.get(gitPath(id) + path).is(http.StatusNotFound)
	}
	// Another workspace of one's own does not open the copy of this one.
	eve.get(gitPath(workspaces(eve)[0].ID) + "/notices/" + kept[0].ID + "/file").is(http.StatusNotFound)

	for _, one := range []struct {
		who    *client
		status int
	}{{ben, http.StatusForbidden}, {cleo, http.StatusForbidden}, {dora, http.StatusForbidden}, {guest, http.StatusForbidden}, {eve, http.StatusNotFound}} {
		one.who.put(gitPath(id), toRepository(host)).is(one.status)
		one.who.post(gitPath(id)+"/sync", nil).is(one.status)
		one.who.post(gitPath(id)+"/host-key", obj{"accept": host.Fingerprint()}).is(one.status)
		one.who.post(gitPath(id)+"/file", nil).is(one.status)
		one.who.delete(gitPath(id)).is(one.status)
	}
	s.client().get(gitPath(id)).is(http.StatusUnauthorized)
	syncs(ada, id, host)
}

func TestAFileThatIsTakenIsRefusedWithoutSayingByWhom(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada, eve := s.user("ada@example.org"), s.user("eve@example.org")
	hers, his := workspaces(ada)[0].ID, workspaces(eve)[0].ID
	draws(ada, hers, drawn("a1", "Shop"))
	connects(ada, hers, host)
	host.LetIn(viewOf(eve.put(gitPath(his), toRepository(host))).Git.PublicKey)
	eve.post(gitPath(his)+"/sync", nil).is(http.StatusOK)
	// It stands there for the next look too, where the answer went out before it was known.
	body := eve.get(gitPath(his)).is(http.StatusOK).body
	got := gitState(eve, his).Git
	if got.Connected || got.Error == nil || got.Error.Code != "taken" || got.Error.Message != "Another workspace of this server is kept in this file already." || got.Error.Words != "" ||
		strings.Contains(body, hers) || strings.Contains(body, "ada") {
		t.Fatalf("Eve is told %s", body)
	}
}

func TestWhatGitBroughtIsHeardByWhoHasTheWorkspaceOpen(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	address := s.listen()
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	draws(ada, id, drawn("a1", "Shop"))
	connects(ada, id, host)
	socket := ada.enter(t, address, id)
	hears(t, socket, `{"type":"welcome"}`)
	adds(host, drawn("b1", "Payments"))
	syncs(ada, id, host)
	hears(t, socket, `{"type":"kept","head":2,"entries":[{"seq":2,"by":"","name":"","git":true,"entry":{"id":"b1"}}]}`)

	// Somebody who is called so is not taken for it.
	ada.patch("/api/me", obj{"name": "git"}).is(http.StatusOK)
	draws(ada, id, drawn("a2", "Orders"))
	var log struct {
		Entries []map[string]any `json:"entries"`
	}
	ada.get("/api/workspaces/" + id + "/log").is(http.StatusOK).into(&log)
	if len(log.Entries) != 3 || log.Entries[0]["git"] != nil || log.Entries[1]["git"] != true || log.Entries[2]["git"] != nil || log.Entries[2]["name"] != "git" {
		t.Fatalf("the log is %+v", log.Entries)
	}
}

func TestAnotherHostKeyIsAcceptedAsItWasSeen(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	draws(ada, id, drawn("a1", "Shop"))
	connects(ada, id, host)
	accept := func(seen string) *reply { return ada.post(gitPath(id)+"/host-key", obj{"accept": seen}) }
	accept(host.Fingerprint()).is(http.StatusConflict)

	before := host.Fingerprint()
	host.ChangeKey()
	seen := host.Fingerprint()
	draws(ada, id, drawn("a2", "Orders"))
	got := viewOf(ada.post(gitPath(id)+"/sync", nil)).Git
	if !got.Connected || got.Error == nil || got.Error.Code != "hostKey" || got.HostKey != before || got.OtherHostKey != seen {
		t.Fatalf("with another key: %+v", got)
	}
	// By the time it is accepted, the host shows a third one: what nobody saw is not accepted.
	host.ChangeKey()
	viewOf(ada.post(gitPath(id)+"/sync", nil))
	accept(seen).is(http.StatusConflict)
	accept("").is(http.StatusConflict)
	if got := gitState(ada, id).Git; got.HostKey != before || got.OtherHostKey != host.Fingerprint() || host.Commits() != 1 {
		t.Fatalf("after a key that is not shown any more: %+v", got)
	}
	// Accepted, what waited goes out at once.
	got = viewOf(accept(host.Fingerprint())).Git
	if got.Error != nil || got.HostKey != host.Fingerprint() || got.OtherHostKey != "" || got.Commit != host.Tip() || host.Commits() != 2 {
		t.Fatalf("accepted: %+v", got)
	}
}

func TestAKeyThatChangesBeforeTheFirstSyncIsAcceptedToo(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	draws(ada, id, drawn("a1", "Shop"))
	ada.post(gitPath(id)+"/host-key", obj{"accept": "x"}).is(http.StatusNotFound)
	host.LetIn(viewOf(ada.put(gitPath(id), toRepository(host))).Git.PublicKey)
	host.ChangeKey()
	if got := viewOf(ada.post(gitPath(id)+"/sync", nil)).Git; got.Connected || got.OtherHostKey != host.Fingerprint() {
		t.Fatalf("with another key: %+v", got)
	}
	if got := viewOf(ada.post(gitPath(id)+"/host-key", obj{"accept": host.Fingerprint()})).Git; !got.Connected || got.Commit != host.Tip() {
		t.Fatalf("accepted: %+v", got)
	}
}

func TestDisconnectedTheFileStaysAndTheNoticesGo(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	draws(ada, id, drawn("a1", "Shop"))
	connects(ada, id, host)
	leavesOut(ada, id, host)
	commits := host.Commits()
	disconnects(ada, id, gitNotices(ada, id)...).is(http.StatusNoContent)
	if got := gitState(ada, id); !got.Available || got.Git != nil || len(gitNotices(ada, id)) != 0 {
		t.Fatalf("disconnected: %+v", got.Git)
	}
	draws(ada, id, drawn("a3", "Orders"))
	ada.post(gitPath(id)+"/sync", nil).is(http.StatusNotFound)
	ada.delete(gitPath(id)).is(http.StatusNotFound)
	if host.Commits() != commits || host.Read(gitFile) == "" {
		t.Fatal("the repository was touched")
	}
	// Connected again, it has another key.
	connects(ada, id, host)
}

// A sync that somebody else asked for, or nobody, may leave something out while an owner has the question before them.
func TestDisconnectTakesNoNoticeAwayThatNobodySaw(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	draws(ada, id, drawn("a1", "Shop"), drawn("a2", "Orders"))
	connects(ada, id, host)
	leavesOut(ada, id, host)
	before := gitNotices(ada, id)
	adds(host, gitEntry("b2", `"type":"objectRenamed","object":"Orders","name":"Order Desk"`))
	draws(ada, id, gitEntry("a4", `"type":"objectsRemoved","objects":["Orders"]`))
	syncs(ada, id, host)

	// A page that does not say what it showed counts as one that showed nothing.
	for what, got := range map[string]*reply{"with the first alone": disconnects(ada, id, before...), "without a word of them": ada.delete(gitPath(id)), "with none": disconnects(ada, id)} {
		if said := got.is(http.StatusConflict).field("error"); said != "A sync left something out that you have not seen yet. Look at it, then disconnect." {
			t.Fatalf("%s: %v", what, said)
		}
	}
	now := gitNotices(ada, id)
	if got := gitState(ada, id); len(now) != 2 || now[0].File != "kept" || now[1].ID != before[0].ID || !got.Git.Connected || got.Git.Error != nil {
		t.Fatalf("refused, it has %+v and %+v", got.Git, now)
	}
	ada.get(gitPath(id) + "/notices/" + now[0].ID + "/file").is(http.StatusOK)
	syncs(ada, id, host)

	disconnects(ada, id, now...).is(http.StatusNoContent)
	if got := gitState(ada, id); got.Git != nil || len(gitNotices(ada, id)) != 0 {
		t.Fatalf("disconnected: %+v", got.Git)
	}
}

func TestTheNoticesSayWhetherTheOtherSidesFileIsThere(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	draws(ada, id, drawn("a1", "Shop"), drawn("a2", "Orders"))
	connects(ada, id, host)
	// Both give one box a name: written over, and nothing is missing.
	adds(host, gitEntry("b1", `"type":"objectRenamed","object":"Shop","name":"Web Shop"`))
	draws(ada, id, gitEntry("a3", `"type":"objectRenamed","object":"Shop","name":"Our Shop"`))
	syncs(ada, id, host)
	// She deletes what he renames.
	adds(host, gitEntry("b2", `"type":"objectRenamed","object":"Orders","name":"Order Desk"`))
	theirs := host.Read(gitFile)
	draws(ada, id, gitEntry("a4", `"type":"objectsRemoved","objects":["Orders"]`))
	syncs(ada, id, host)

	got := gitNotices(ada, id)
	if len(got) != 2 || got[0].Notice.Title != "1 change was left out" || got[0].File != "kept" || got[0].Ago == nil || got[1].Notice.Title != "1 value was written over" || got[1].File != "" {
		t.Fatalf("the notices are %+v", got)
	}
	file := ada.get(gitPath(id) + "/notices/" + got[0].ID + "/file").is(http.StatusOK)
	if file.body != theirs || file.header.Get("X-Content-Type-Options") != "nosniff" || !strings.HasPrefix(file.header.Get("Content-Type"), "application/json") {
		t.Fatalf("the other side's file: %v %s", file.header, file.body)
	}
	ada.get(gitPath(id) + "/notices/" + got[1].ID + "/file").is(http.StatusNotFound)
	ada.get(gitPath(id) + "/notices/none/file").is(http.StatusNotFound)
	// Larger ones since took its place.
	if _, err := s.database().Exec(context.Background(), "UPDATE workspace_git_left SET file = NULL"); err != nil {
		t.Fatal(err)
	}
	if now := gitNotices(ada, id); now[0].File != "gone" || now[1].File != "" {
		t.Fatalf("without the file: %+v", now)
	}
	ada.get(gitPath(id) + "/notices/" + got[0].ID + "/file").is(http.StatusNotFound)
}

func TestAFileOfAnotherWorkspaceIsLeftAloneAndCanBeHad(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada, eve := s.user("ada@example.org"), s.user("eve@example.org")
	hers, his := workspaces(ada)[0].ID, workspaces(eve)[0].ID
	draws(ada, hers, drawn("a1", "Shop"))
	connects(ada, hers, host)
	name := workspaces(ada)[0].Name
	ada.delete(gitPath(hers)).is(http.StatusNoContent)

	draws(eve, his, drawn("e1", "Orders"))
	eve.post(gitPath(his)+"/file", nil).is(http.StatusNotFound)
	key := viewOf(eve.put(gitPath(his), toRepository(host))).Git.PublicKey
	if said, _ := eve.post(gitPath(his)+"/file", nil).is(http.StatusConflict).field("error").(string); !strings.Contains(said, "did not let the key in") {
		t.Fatalf("with a key that is not let in: %q", said)
	}
	host.LetIn(key)
	if got := viewOf(eve.post(gitPath(his)+"/sync", nil)).Git; got.Connected || got.Error == nil || got.Error.Message != `This file is another workspace, "`+name+`".` {
		t.Fatalf("a file of another workspace: %+v", got.Error)
	}
	// As it is now, not as it was when it was refused.
	adds(host, drawn("a2", "Payments"))
	commits := host.Commits()
	if got := eve.post(gitPath(his)+"/file", nil).is(http.StatusOK); got.body != host.Read(gitFile) || got.header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("the file is %s", got.body)
	}
	if host.Commits() != commits || gitState(eve, his).Git.Connected {
		t.Fatal("having the file did more than that")
	}
}

func TestALongSyncIsAnsweredBeforeItsEnd(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	draws(ada, id, drawn("a1", "Shop"))
	connects(ada, id, host)
	draws(ada, id, drawn("a2", "Orders"))
	host.Commands()

	answers, asks := *api.GitAnswersWithin, *api.GitAsksWithin
	*api.GitAnswersWithin, *api.GitAsksWithin = 200*time.Millisecond, 200*time.Millisecond
	t.Cleanup(func() { *api.GitAnswersWithin, *api.GitAsksWithin = answers, asks })
	goOn := make(chan struct{})
	var once sync.Once
	release := func() { once.Do(func() { close(goOn) }) }
	t.Cleanup(release)
	host.Before(func(string) { <-goOn })
	// Pressed twice: it is one sync.
	for range 2 {
		if got := viewOf(ada.post(gitPath(id)+"/sync", nil)).Git; !got.Syncing || !got.Connected {
			t.Fatalf("while it lasts: %+v", got)
		}
	}
	if !gitState(ada, id).Git.Syncing {
		t.Fatal("nothing says that a sync is under way")
	}
	// Somebody else's "Next" does not wait for it. A file does, which may be large, and not for ever.
	eve := s.user("eve@example.org")
	his := workspaces(eve)[0].ID
	*api.GitAsksWithin = 5 * time.Second
	eve.put(gitPath(his), toRepository(host)).is(http.StatusOK)
	*api.GitAsksWithin = 200 * time.Millisecond
	eve.post(gitPath(his)+"/file", nil).is(http.StatusServiceUnavailable)
	release()
	for end := time.Now().Add(10 * time.Second); gitState(ada, id).Git.Syncing; time.Sleep(20 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("the sync does not end")
		}
	}
	if got := gitState(ada, id).Git; got.Error != nil || got.Commit != host.Tip() || host.Commits() != 2 {
		t.Fatalf("after it: %+v", got)
	}
	if ran := strings.Join(host.Commands(), " "); ran != "git-upload-pack git-upload-pack git-receive-pack" {
		t.Fatalf("the host ran %s", ran)
	}
}

func TestTheServerSyncsWhatIsDueByItself(t *testing.T) {
	s, host := start(t, withGit), testgit.New(t)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	draws(ada, id, drawn("a1", "Shop"))
	connects(ada, id, host)
	draws(ada, id, drawn("a2", "Orders"))
	if _, err := s.database().Exec(context.Background(), "UPDATE workspace_git SET next_at = now()"); err != nil {
		t.Fatal(err)
	}
	startWith(t, s.cfg)
	for end := time.Now().Add(15 * time.Second); host.Commits() != 2; time.Sleep(50 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("what was due did not go out")
		}
	}
}

func TestAServerWithoutTheSettingKeepsNothingInGit(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")
	id := workspaces(ada)[0].ID
	if got := ada.get(gitPath(id)).is(http.StatusOK).body; got != `{"available":false}` {
		t.Fatalf("it says %s", got)
	}
	if got := ada.get(gitPath(id) + "/notices").is(http.StatusOK).body; got != `[]` {
		t.Fatalf("it has the notices %s", got)
	}
	ada.put(gitPath(id), obj{"repository": "git@example.org:x.git", "branch": "main", "file": gitFile}).is(http.StatusNotFound)
	ada.post(gitPath(id)+"/sync", nil).is(http.StatusNotFound)
	ada.post(gitPath(id)+"/host-key", obj{"accept": "x"}).is(http.StatusNotFound)
	ada.post(gitPath(id)+"/file", nil).is(http.StatusNotFound)
	ada.delete(gitPath(id)).is(http.StatusNotFound)
}
