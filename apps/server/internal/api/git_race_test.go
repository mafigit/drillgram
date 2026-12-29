package api_test

import (
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/mafigit/drillgram/apps/server/internal/testgit"
)

// Somebody presses "Disconnect" while another person's sync is under way (J199), on the same server or on
// another one with the same database. Whenever that is: what the sync left out is told and stays, or
// nothing was brought and the file in the repository still has it.
//
// Every second press comes as the sync is about to push, with the log written: there each of them lost the
// change before "Disconnect" asked what was seen. The others are spread over the sync's length.
// DRILLGRAM_RACE_TRIES makes it more than the few of every run.
func TestADisconnectAtAnyMomentOfASyncLosesNothing(t *testing.T) {
	tries := 16
	if asked := os.Getenv("DRILLGRAM_RACE_TRIES"); asked != "" {
		var err error
		if tries, err = strconv.Atoi(asked); err != nil {
			t.Fatal(err)
		}
	}
	one := start(t, withGit)
	two := startWith(t, one.cfg)
	one.user("ada@example.org")
	one.user("ben@example.org")
	const password = "a long enough password"
	for name, at := range map[string]*server{"one server": one, "two servers on one database": two} {
		t.Run(name, func(t *testing.T) {
			ada, ben := at.signedIn("ada@example.org", password), one.signedIn("ben@example.org", password)
			// apart is a workspace whose file has another name for a box that was deleted here, and one box more.
			apart := func() (string, *testgit.Host) {
				host := testgit.New(t)
				var made struct {
					ID string `json:"id"`
				}
				ada.post("/api/workspaces", obj{"name": "Shop"}).is(http.StatusCreated).into(&made)
				ada.post("/api/workspaces/"+made.ID+"/members", obj{"email": "ben@example.org", "role": "owner"}).is(http.StatusCreated)
				draws(ada, made.ID, drawn("a1", "Shop"))
				connects(ada, made.ID, host)
				adds(host, gitEntry("theirs", `"type":"objectRenamed","object":"Shop","name":"Web Shop"`), drawn("b1", "Payments"))
				draws(ada, made.ID, gitEntry("ours", `"type":"objectsRemoved","objects":["Shop"]`))
				return made.ID, host
			}
			id, host := apart()
			began := time.Now()
			syncs(ben, id, host)
			length := time.Since(began)

			refused := 0
			for try := range tries {
				id, host := apart()
				// The push waits until the press was answered.
				pushes, answered := make(chan struct{}), make(chan struct{})
				var first sync.Once
				if try%2 == 0 {
					host.Before(func(command string) {
						if command == "git-receive-pack" {
							first.Do(func() { close(pushes) })
							<-answered
						}
					})
				}
				ended := make(chan struct{})
				go func() {
					defer close(ended)
					ben.post(gitPath(id)+"/sync", nil)
				}()
				if try%2 == 0 {
					select {
					case <-pushes:
					case <-ended:
						t.Fatalf("press %d: the sync ended without a push", try)
					}
				} else {
					time.Sleep(length * time.Duration(try) / time.Duration(tries))
				}
				pressed := disconnects(ada, id)
				close(answered)
				<-ended

				brought := strings.Contains(ada.get("/api/workspaces/"+id+"/log").is(http.StatusOK).body, `"Payments"`)
				notices := gitNotices(ada, id)
				told := len(notices) == 1 && strings.Contains(ada.get(gitPath(id)+"/notices/"+notices[0].ID+"/file").body, "Web Shop")
				switch {
				case pressed.status == http.StatusConflict && brought && told:
					refused++
					disconnects(ada, id, notices...).is(http.StatusNoContent)
				case pressed.status == http.StatusNoContent && !brought && len(notices) == 0 && strings.Contains(host.Read(gitFile), "Web Shop"):
				default:
					t.Errorf("press %d: %d %s; brought %t, %d notices, with the other side's file %t", try, pressed.status, pressed.body, brought, len(notices), told)
				}
				if got := gitState(ada, id); got.Git != nil {
					t.Errorf("press %d: it is connected still: %+v", try, got.Git)
				}
			}
			if refused < tries/2 {
				t.Errorf("%d of %d presses were refused: they came too early to say anything", refused, tries)
			}
		})
	}
}
