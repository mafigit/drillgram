package config

import (
	"net"
	"strings"
	"testing"
	"time"
)

func env(values map[string]string) func(string) string {
	return func(name string) string { return values[name] }
}

// gitSecret and oldGitSecret are 32 bytes, as `openssl rand -base64 32` writes them: made up here.
const (
	gitSecret    = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
	oldGitSecret = "Hx4dHBsaGRgXFhUUExIREA8ODQwLCgkIBwYFBAMCAQA="
)

func TestTheDatabaseIsAllTheServerNeeds(t *testing.T) {
	cfg, err := FromEnv(env(map[string]string{"DRILLGRAM_DATABASE_URL": "postgres://db/drillgram"}))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Listen != ":8080" || !cfg.Password.Enabled || cfg.OIDC.Issuer != "" || cfg.Proxy.Enabled || cfg.JWT.Enabled || cfg.SessionLife != 30*24*time.Hour {
		t.Fatalf("the defaults are %+v", cfg)
	}
	if _, err := FromEnv(env(nil)); err == nil {
		t.Fatal("a server without a database started")
	}
}

func TestEverySettingIsRead(t *testing.T) {
	cfg, err := FromEnv(env(map[string]string{
		"DRILLGRAM_DATABASE_URL":            "postgres://db/drillgram",
		"DRILLGRAM_PUBLIC_URL":              "https://drillgram.example.org",
		"DRILLGRAM_SESSION_LIFE":            "12h",
		"DRILLGRAM_AUTH_PASSWORD_ENABLED":   "false",
		"DRILLGRAM_AUTH_OIDC_ISSUER":        "https://id.example.org",
		"DRILLGRAM_AUTH_OIDC_CLIENT_ID":     "drillgram",
		"DRILLGRAM_AUTH_OIDC_SCOPES":        "openid email, groups",
		"DRILLGRAM_AUTH_PROXY_ENABLED":      "true",
		"DRILLGRAM_AUTH_PROXY_TRUSTED":      "192.0.2.7, 198.51.100.0/24 2001:db8::1",
		"DRILLGRAM_AUTH_PROXY_AUTO_SIGN_UP": "false",
		"DRILLGRAM_AUTH_JWT_ENABLED":        "true",
		"DRILLGRAM_AUTH_JWT_JWKS_URL":       "https://id.example.org/keys",
		"DRILLGRAM_AUTH_JWT_EMAIL_CLAIM":    "upn",
	}))
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.Secure() || cfg.SessionLife != 12*time.Hour || cfg.Password.Enabled {
		t.Fatalf("read %+v", cfg)
	}
	if strings.Join(cfg.OIDC.Scopes, " ") != "openid email groups" || cfg.OIDC.ClientID != "drillgram" {
		t.Fatalf("single sign-on is %+v", cfg.OIDC)
	}
	if !cfg.Proxy.Enabled || cfg.Proxy.AutoSignUp || len(cfg.Proxy.Trusted) != 3 || cfg.Proxy.Header != "X-WEBAUTH-USER" {
		t.Fatalf("the proxy is %+v", cfg.Proxy)
	}
	if !cfg.Proxy.Trusted[0].Contains(net.ParseIP("192.0.2.7")) || cfg.Proxy.Trusted[0].Contains(net.ParseIP("192.0.2.8")) || !cfg.Proxy.Trusted[1].Contains(net.ParseIP("198.51.100.200")) {
		t.Fatalf("the trusted addresses are %v", cfg.Proxy.Trusted)
	}
	if !cfg.JWT.Enabled || cfg.JWT.EmailClaim != "upn" || cfg.JWT.NameClaim != "name" {
		t.Fatalf("the token is %+v", cfg.JWT)
	}
}

func TestWhatCannotWorkIsRefusedAtTheStart(t *testing.T) {
	base := map[string]string{"DRILLGRAM_DATABASE_URL": "postgres://db/drillgram"}
	for name, more := range map[string]map[string]string{
		"a header anybody may send":           {"DRILLGRAM_AUTH_PROXY_ENABLED": "true"},
		"a token nobody can check":            {"DRILLGRAM_AUTH_JWT_ENABLED": "true"},
		"single sign-on with nowhere back":    {"DRILLGRAM_AUTH_OIDC_ISSUER": "https://id.example.org", "DRILLGRAM_AUTH_OIDC_CLIENT_ID": "drillgram"},
		"single sign-on without a client":     {"DRILLGRAM_AUTH_OIDC_ISSUER": "https://id.example.org", "DRILLGRAM_PUBLIC_URL": "https://d.example.org"},
		"a public address that is none":       {"DRILLGRAM_PUBLIC_URL": "drillgram.example.org"},
		"a switch that is neither on nor off": {"DRILLGRAM_AUTH_PASSWORD_ENABLED": "maybe"},
		"a range that is none":                {"DRILLGRAM_AUTH_PROXY_ENABLED": "true", "DRILLGRAM_AUTH_PROXY_TRUSTED": "the proxy"},
		"a life that is no duration":          {"DRILLGRAM_SESSION_LIFE": "long"},
		"a STUN server that is none":          {"DRILLGRAM_STUN_URL": "https://stun.example.org"},
		"a secret that is no base64":          {"DRILLGRAM_GIT_SECRET": "not a secret!"},
		"a secret too short":                  {"DRILLGRAM_GIT_SECRET": "c2hvcnQ="},
		"an old secret too short":             {"DRILLGRAM_GIT_SECRET": gitSecret, "DRILLGRAM_GIT_SECRET_OLD": "c2hvcnQ="},
		"an old secret without a new one":     {"DRILLGRAM_GIT_SECRET_OLD": gitSecret},
		"private addresses that are none":     {"DRILLGRAM_GIT_SECRET": gitSecret, "DRILLGRAM_GIT_PRIVATE_ADDRESSES": "git.example.org"},
		"an author's address that is none":    {"DRILLGRAM_GIT_SECRET": gitSecret, "DRILLGRAM_GIT_AUTHOR_EMAIL": "Drillgram"},
		"an author's address with more in it": {"DRILLGRAM_GIT_SECRET": gitSecret, "DRILLGRAM_GIT_AUTHOR_EMAIL": "a@example.org> 0 +0000\ntree"},
	} {
		values := map[string]string{}
		for key, value := range base {
			values[key] = value
		}
		for key, value := range more {
			values[key] = value
		}
		if _, err := FromEnv(env(values)); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
}

func TestSharedSessionsAskNoStunServerUnlessToldOne(t *testing.T) {
	read := func(value string) string {
		t.Helper()
		values := map[string]string{"DRILLGRAM_DATABASE_URL": "postgres://db/drillgram"}
		if value != "" {
			values["DRILLGRAM_STUN_URL"] = value
		}
		cfg, err := FromEnv(env(values))
		if err != nil {
			t.Fatal(err)
		}
		return cfg.StunURL
	}
	// A server of one's own sends the browsers to nobody outside by itself.
	if got := read(""); got != "" {
		t.Errorf("by default the STUN server is %q", got)
	}
	if got := read("stun:stun.cloudflare.com:3478"); got != "stun:stun.cloudflare.com:3478" {
		t.Errorf("Cloudflare's STUN server is %q", got)
	}
	if got := read("stun:stun.example.org:3478"); got != "stun:stun.example.org:3478" {
		t.Errorf("a STUN server of one's own is %q", got)
	}
	if got := read("none"); got != "" {
		t.Errorf("no STUN server is %q", got)
	}
}

func TestTheHelpToConnectAnAgentIsTheDeploymentsOwnWhenTold(t *testing.T) {
	read := func(value string) string {
		t.Helper()
		values := map[string]string{"DRILLGRAM_DATABASE_URL": "postgres://db/drillgram", "DRILLGRAM_AGENT_HELP": value}
		cfg, err := FromEnv(env(values))
		if err != nil {
			t.Fatal(err)
		}
		return cfg.AgentHelp
	}
	// Not told: the app's own steps.
	if got := read(""); got != "" {
		t.Errorf("by default the help is %q", got)
	}
	help := "Your agent reaches Drillgram through the [MCP portal](https://portal.example.org).\n\n1. Add the portal once.\n2. Tick the box below."
	if got := read(help); got != help {
		t.Errorf("the help is %q", got)
	}
}

func TestWorkspacesInGitAreOffUntilThereIsASecret(t *testing.T) {
	base := map[string]string{"DRILLGRAM_DATABASE_URL": "postgres://db/drillgram"}
	cfg, err := FromEnv(env(base))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Git.On() || len(cfg.Git.PrivateAddresses) != 0 {
		t.Fatalf("without a word about git it is %+v", cfg.Git)
	}
	// The repository may be public: its commits name nobody's address and no host of ours.
	if cfg.Git.AuthorEmail != "drillgram@noreply.invalid" {
		t.Fatalf("a commit's author is %q", cfg.Git.AuthorEmail)
	}

	cfg, err = FromEnv(env(map[string]string{
		"DRILLGRAM_DATABASE_URL":          "postgres://db/drillgram",
		"DRILLGRAM_GIT_SECRET":            gitSecret,
		"DRILLGRAM_GIT_SECRET_OLD":        oldGitSecret,
		"DRILLGRAM_GIT_PRIVATE_ADDRESSES": "192.0.2.7, 198.51.100.0/24",
		"DRILLGRAM_GIT_AUTHOR_EMAIL":      "diagrams@example.org",
		"DRILLGRAM_GIT_CACHE_DIR":         "/var/cache/drillgram",
	}))
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.Git.On() || len(cfg.Git.Secret) != 32 || cfg.Git.Secret[1] != 1 || len(cfg.Git.SecretOld) != 32 || cfg.Git.SecretOld[0] != 31 {
		t.Fatal("the secrets were not read")
	}
	if len(cfg.Git.PrivateAddresses) != 2 || !cfg.Git.PrivateAddresses[1].Contains(net.ParseIP("198.51.100.200")) || cfg.Git.AuthorEmail != "diagrams@example.org" ||
		cfg.Git.CacheDir != "/var/cache/drillgram" {
		t.Fatalf("read %+v, %s, %s", cfg.Git.PrivateAddresses, cfg.Git.AuthorEmail, cfg.Git.CacheDir)
	}
}

func TestASecretThatIsRefusedIsNotSaid(t *testing.T) {
	_, err := FromEnv(env(map[string]string{"DRILLGRAM_DATABASE_URL": "postgres://db/drillgram", "DRILLGRAM_GIT_SECRET": "bm90LWxvbmctZW5vdWdo"}))
	if err == nil || strings.Contains(err.Error(), "bm90") || !strings.Contains(err.Error(), "DRILLGRAM_GIT_SECRET") {
		t.Fatalf("said %v", err)
	}
}
