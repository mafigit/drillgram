package api_test

import (
	"encoding/hex"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/mafigit/drillgram/apps/server/internal/config"
)

// J201: an agent works in the workspaces of a person without an open tab. The person makes it an
// access token: with their rights, for a time, and theirs to take back.

type tokenView struct {
	ID         string     `json:"id"`
	Name       string     `json:"name"`
	Token      string     `json:"token"`
	MayChange  bool       `json:"mayChange"`
	CreatedAt  time.Time  `json:"createdAt"`
	ExpiresAt  time.Time  `json:"expiresAt"`
	LastUsedAt *time.Time `json:"lastUsedAt"`
}

func tokens(c *client) []tokenView {
	c.s.t.Helper()
	var all []tokenView
	c.get("/api/me/tokens").is(http.StatusOK).into(&all)
	return all
}

func makeToken(c *client, name string) tokenView {
	c.s.t.Helper()
	var made tokenView
	c.post("/api/me/tokens", obj{"name": name, "days": 30}).is(http.StatusCreated).into(&made)
	return made
}

func TestAPersonMakesAnAccessTokenAndTakesItBack(t *testing.T) {
	s := start(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	if got := tokens(ada); len(got) != 0 {
		t.Fatalf("somebody new has the tokens %+v", got)
	}

	made := makeToken(ada, "  Laptop ")
	if made.Name != "Laptop" || made.MayChange || made.LastUsedAt != nil || !regexp.MustCompile(`^drillgram_[a-f0-9]{64}$`).MatchString(made.Token) {
		t.Fatalf("the token is %+v", made)
	}
	if left := time.Until(made.ExpiresAt); left < 29*24*time.Hour || left > 30*24*time.Hour+time.Minute {
		t.Fatalf("it ends in %v", left)
	}

	// It is shown once: neither the list nor the database has it.
	list := ada.get("/api/me/tokens").is(http.StatusOK)
	if strings.Contains(list.body, made.Token) {
		t.Fatalf("the list shows the token: %s", list.body)
	}
	if got := tokens(ada); len(got) != 1 || got[0].ID != made.ID || got[0].Name != "Laptop" {
		t.Fatalf("the tokens are %+v", got)
	}
	var row string
	if err := s.database().QueryRow(t.Context(), "SELECT a::text FROM access_tokens a").Scan(&row); err != nil {
		t.Fatal(err)
	}
	secret := strings.TrimPrefix(made.Token, "drillgram_")
	if strings.Contains(row, secret) || strings.Contains(row, hex.EncodeToString([]byte(made.Token))) || !strings.Contains(row, sha(made.Token)) {
		t.Fatalf("the database has %s", row)
	}

	// It is nobody else's: not to see, and not to take back.
	if got := tokens(ben); len(got) != 0 {
		t.Fatalf("Ben sees %+v", got)
	}
	ben.delete("/api/me/tokens/" + made.ID).is(http.StatusNotFound)
	ada.delete("/api/me/tokens/no-id").is(http.StatusNotFound)
	ada.delete("/api/me/tokens/" + made.ID).is(http.StatusNoContent)
	ada.delete("/api/me/tokens/" + made.ID).is(http.StatusNotFound)
	if got := tokens(ada); len(got) != 0 {
		t.Fatalf("taken back, it is still there: %+v", got)
	}

	nobody := s.client()
	nobody.get("/api/me/tokens").is(http.StatusUnauthorized)
	nobody.post("/api/me/tokens", obj{"name": "Laptop", "days": 30}).is(http.StatusUnauthorized)
}

func TestAnAccessTokenHasANameAndAnEnd(t *testing.T) {
	s := start(t)
	ada := s.user("ada@example.org")
	for name, sent := range map[string]obj{
		"no name":     {"name": "  ", "days": 30},
		"a long name": {"name": strings.Repeat("é", 201), "days": 30},
		"no end":      {"name": "Laptop"},
		"ended":       {"name": "Laptop", "days": 0},
		"too long":    {"name": "Laptop", "days": 366},
		// Until an agent can change something, no token says that it may.
		"may change": {"name": "Laptop", "days": 30, "mayChange": true},
	} {
		if got := ada.post("/api/me/tokens", sent); got.status != http.StatusBadRequest {
			t.Errorf("%s: %d %s", name, got.status, got.body)
		}
	}
	ada.post("/api/me/tokens", obj{"name": strings.Repeat("é", 200), "days": 365}).is(http.StatusCreated)
	for range 49 {
		makeToken(ada, "Laptop")
	}
	ada.post("/api/me/tokens", obj{"name": "One more", "days": 30}).is(http.StatusConflict)
	if got := tokens(ada); len(got) != 50 {
		t.Fatalf("%d tokens", len(got))
	}
}

// refusedToken: /mcp does not know the token.
func refusedToken(t *testing.T, address, token string) {
	t.Helper()
	got := postMCP(t, address, token, nil, ping)
	if got.status != http.StatusUnauthorized || got.header.Get("WWW-Authenticate") != "Bearer" || got.body != "This access token is not valid. It may have ended or been revoked: make a new one in Drillgram, under Account." {
		t.Fatalf("%d %q", got.status, got.body)
	}
}

func TestAnAgentComesInWithAnAccessTokenAndNoTab(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada := s.user("ada@example.org")
	made := makeToken(ada, "Laptop")

	if got := postMCP(t, address, made.Token, nil, ping); got.status != http.StatusOK {
		t.Fatalf("%d %s", got.status, got.body)
	}
	if used := tokens(ada)[0].LastUsedAt; used == nil || time.Since(*used) > time.Minute {
		t.Fatalf("it was last used at %v", used)
	}
	if got := postMCP(t, address, made.Token, map[string]string{"Origin": "https://elsewhere.example.org"}, ping); got.status != http.StatusForbidden {
		t.Fatalf("a page of another site: %d %s", got.status, got.body)
	}

	// It opens /mcp and nothing else.
	with := s.client()
	with.headers["Authorization"] = "Bearer " + made.Token
	with.get("/api/me").is(http.StatusUnauthorized)
	with.get("/api/workspaces").is(http.StatusUnauthorized)

	refusedToken(t, address, "drillgram_"+strings.Repeat("0", 64))
	ada.delete("/api/me/tokens/" + made.ID).is(http.StatusNoContent)
	refusedToken(t, address, made.Token)
}

func TestAnAccessTokenThatEndedIsWorthNothing(t *testing.T) {
	s := start(t)
	address := s.listen()
	ada := s.user("ada@example.org")
	made := makeToken(ada, "Laptop")
	if _, err := s.database().Exec(t.Context(), "UPDATE access_tokens SET expires_at = now() - interval '1 second'"); err != nil {
		t.Fatal(err)
	}
	refusedToken(t, address, made.Token)
	// The list still says what became of it.
	if got := tokens(ada); len(got) != 1 || got[0].ExpiresAt.After(time.Now()) {
		t.Fatalf("the tokens are %+v", got)
	}
}

// Who is disabled has no way in, and an account that an admin gives a new password may have been
// somebody else's for a while: what was made then ends. One's own new password ends no token.
func TestAnAccessTokenGoesWithTheAccount(t *testing.T) {
	s := start(t)
	address := s.listen()
	admin := s.admin()
	ada := s.user("ada@example.org")
	var me struct {
		ID string `json:"id"`
	}
	ada.get("/api/me").into(&me)
	made := makeToken(ada, "Laptop")

	ada.post("/api/me/password", obj{"current": "a long enough password", "new": "another long password"}).is(http.StatusNoContent)
	if got := postMCP(t, address, made.Token, nil, ping); got.status != http.StatusOK {
		t.Fatalf("after one's own new password: %d %s", got.status, got.body)
	}

	admin.patch("/api/users/"+me.ID, obj{"disabled": true}).is(http.StatusOK)
	refusedToken(t, address, made.Token)
	admin.patch("/api/users/"+me.ID, obj{"disabled": false}).is(http.StatusOK)
	if got := postMCP(t, address, made.Token, nil, ping); got.status != http.StatusOK {
		t.Fatalf("let in again: %d %s", got.status, got.body)
	}

	admin.patch("/api/users/"+me.ID, obj{"password": "given by the admin"}).is(http.StatusOK)
	refusedToken(t, address, made.Token)
}

// Where a JWT comes in Authorization, an access token is still one, and is held to be no JWT.
func TestAnAccessTokenWinsOverTheOtherWaysIn(t *testing.T) {
	s := start(t, behindProxy(loopback), func(cfg *config.Config) {
		cfg.JWT.Enabled = true
		cfg.JWT.Header = "Authorization"
		cfg.JWT.JWKSURL = "http://127.0.0.1:1/keys"
	})
	address := s.listen()
	made := makeToken(s.user("ada@example.org"), "Laptop")
	if got := postMCP(t, address, made.Token, namedBy("ben@example.org"), ping); got.status != http.StatusOK {
		t.Fatalf("%d %s", got.status, got.body)
	}
	// One that is worth nothing does not fall back to whom the proxy names.
	refusedToken(t, address, "drillgram_"+strings.Repeat("0", 64))
}
