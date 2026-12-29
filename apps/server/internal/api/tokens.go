package api

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"
	"time"

	"github.com/gofiber/fiber/v3"

	"github.com/mafigit/drillgram/apps/server/internal/agent"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// Access tokens (J201): what a person gives an agent, so that it works in their workspaces without
// an open tab. A token opens /mcp and nothing else.

// tokenPrefix tells an access token from the token of a tab, and from a JWT.
const tokenPrefix = "drillgram_"

var accessToken = regexp.MustCompile(`(?i)^Bearer (` + tokenPrefix + `.*)$`)

// maxTokenDays is how long a token may be good for.
const maxTokenDays = 365

type accessTokenView struct {
	ID         string     `json:"id"`
	Name       string     `json:"name"`
	MayChange  bool       `json:"mayChange"`
	CreatedAt  time.Time  `json:"createdAt"`
	ExpiresAt  time.Time  `json:"expiresAt"`
	LastUsedAt *time.Time `json:"lastUsedAt"`
	// Token is there once, in the answer to who made it.
	Token string `json:"token,omitempty"`
}

func viewAccessToken(token store.AccessToken) accessTokenView {
	return accessTokenView{ID: token.ID, Name: token.Name, MayChange: token.MayChange, CreatedAt: token.CreatedAt, ExpiresAt: token.ExpiresAt, LastUsedAt: token.LastUsedAt}
}

func (s *server) listTokens(c fiber.Ctx) error {
	asking, _ := asker(c)
	tokens, err := s.store.AccessTokens(c.Context(), asking.user.ID)
	if err != nil {
		return err
	}
	views := make([]accessTokenView, len(tokens))
	for i, token := range tokens {
		views[i] = viewAccessToken(token)
	}
	return c.JSON(views)
}

func (s *server) createToken(c fiber.Ctx) error {
	asking, _ := asker(c)
	var sent struct {
		Name      string `json:"name"`
		Days      int    `json:"days"`
		MayChange bool   `json:"mayChange"`
	}
	if err := body(c, &sent); err != nil {
		return err
	}
	name, ok := cleanName(sent.Name)
	if !ok || name == "" {
		return refuse(fiber.StatusBadRequest, "A token has a name of 1 to 200 characters.")
	}
	if sent.Days < 1 || sent.Days > maxTokenDays {
		return refuse(fiber.StatusBadRequest, "A token is good for 1 to 365 days.")
	}
	if sent.MayChange {
		return refuse(fiber.StatusBadRequest, "A token only reads for now.")
	}
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return err
	}
	token := tokenPrefix + hex.EncodeToString(secret)
	made, err := s.store.CreateAccessToken(c.Context(), asking.user.ID, name, token, time.Duration(sent.Days)*24*time.Hour)
	if errors.Is(err, store.ErrExists) {
		return refuse(fiber.StatusConflict, "You have 50 tokens already. Revoke one first.")
	}
	if err != nil {
		return err
	}
	view := viewAccessToken(made)
	view.Token = token
	return c.Status(fiber.StatusCreated).JSON(view)
}

func (s *server) revokeToken(c fiber.Ctx) error {
	asking, _ := asker(c)
	if err := s.store.DeleteAccessToken(c.Context(), asking.user.ID, c.Params("id")); err != nil {
		return err
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// mcpByToken answers an agent that comes with an access token by the server itself. It is asked before
// identify: the header a JWT comes in may be the same, and who brings a token is its person, whomever
// a proxy names. Without such a token it is a tab's agent (mcp).
func (s *server) mcpByToken(c fiber.Ctx) error {
	sent := accessToken.FindStringSubmatch(c.Get(fiber.HeaderAuthorization))
	if sent == nil {
		return c.Next()
	}
	if origin := c.Get(fiber.HeaderOrigin); origin != "" && !s.isOwnOrigin(c, origin) {
		return plain(c, fiber.StatusForbidden, "Origin not allowed.")
	}
	if _, err := s.store.UserOfAccessToken(c.Context(), sent[1]); errors.Is(err, store.ErrNotFound) {
		c.Set(fiber.HeaderWWWAuthenticate, "Bearer")
		return plain(c, fiber.StatusUnauthorized, "This access token is not valid. It may have ended or been revoked: make a new one in Drillgram, under Account.")
	} else if err != nil {
		return err
	}
	return answerMCP(c, func(string, json.RawMessage) func() agent.Reply {
		return func() agent.Reply {
			return agent.Reply{Error: "This tool is not there without an open tab.", Failed: true}
		}
	}, nil)
}
