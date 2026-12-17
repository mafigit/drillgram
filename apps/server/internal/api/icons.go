package api

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/gofiber/fiber/v3"

	"github.com/mafigit/drillgram/apps/server/internal/icons"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// Custom icon sets (#104): a space keeps a library of icon sets for all its workspaces, under
// /api/spaces/<id>/icons. Its members read it, its owners and editors add and remove sets; for
// anybody else it is not there (404), as the space. Each picture must be in the narrow form the
// web app sanitises it into (internal/icons): the server checks and never sanitises. A workspace
// that uses an icon copies it into its own log, so nothing here is needed to show a workspace.
// The library is given out as JSON with nosniff: never a page of this origin to open.

// iconCaps are what a space's library holds at most (the issue's numbers). A test lowers them (export_test.go).
var iconCaps = struct{ SetIcons, SetBytes, SpaceBytes int }{SetIcons: 10_000, SetBytes: 16 << 20, SpaceBytes: 64 << 20}

const (
	// iconRequestLimit: a larger set comes in pieces, under Fiber's 4 MB body.
	iconRequestLimit = 1 << 20
	// maxIconsAsked: the pictures asked for at once (the picker shows 72).
	maxIconsAsked = 100
	maxIconPrefix = 40
	maxIconName   = 80
	maxIconWords  = 120
)

// builtInIconSets are the keys of the app's own sets (BUILT_IN_ICON_SETS in packages/model): no
// custom set takes them as its prefix.
var builtInIconSets = []string{"brands", "community", "aws", "azure", "gcp", "k8s", "cloudflare"}

type iconSetView struct {
	Prefix  string   `json:"prefix"`
	Name    string   `json:"name"`
	Licence string   `json:"licence"`
	Author  string   `json:"author,omitempty"`
	Names   []string `json:"names"`
}

func viewIconSet(set store.IconSet) iconSetView {
	names := set.Names
	if names == nil {
		names = []string{}
	}
	return iconSetView{Prefix: set.Prefix, Name: set.Name, Licence: set.Licence, Author: set.Author, Names: names}
}

// asData marks an answer of the library as data alone: a browser never takes it for a page.
func asData(c fiber.Ctx) { c.Set("X-Content-Type-Options", "nosniff") }

func (s *server) listIconSets(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleViewer)
	if err != nil {
		return err
	}
	sets, err := s.store.IconSets(c.Context(), space.ID)
	if err != nil {
		return err
	}
	views := make([]iconSetView, len(sets))
	for i, set := range sets {
		views[i] = viewIconSet(set)
	}
	asData(c)
	return c.JSON(fiber.Map{"sets": views})
}

func (s *server) getIcons(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleViewer)
	if err != nil {
		return err
	}
	var names []string
	for _, name := range strings.Split(c.Query("names"), ",") {
		if name = strings.TrimSpace(name); name != "" {
			names = append(names, name)
		}
	}
	if len(names) == 0 || len(names) > maxIconsAsked {
		return refuse(fiber.StatusBadRequest, fmt.Sprintf("Ask for 1 to %d icons by name.", maxIconsAsked))
	}
	pictures, err := s.store.Icons(c.Context(), space.ID, c.Params("prefix"), names)
	if err != nil {
		return err
	}
	asData(c)
	return c.JSON(fiber.Map{"icons": pictures})
}

func (s *server) addIcons(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleEditor)
	if err != nil {
		return err
	}
	if len(c.Body()) > iconRequestLimit {
		return refuse(fiber.StatusRequestEntityTooLarge, "Send at most 1 MB of icons at a time.")
	}
	prefix := c.Params("prefix")
	if !icons.Part(prefix) || len(prefix) > maxIconPrefix {
		return refuse(fiber.StatusBadRequest, fmt.Sprintf("%q is no prefix of an icon set: lower-case letters, digits and hyphens.", prefix))
	}
	if slices.Contains(builtInIconSets, prefix) {
		return refuse(fiber.StatusBadRequest, fmt.Sprintf("The prefix %q is that of one of the app's own sets.", prefix))
	}
	var sent struct {
		Name    string            `json:"name"`
		Licence string            `json:"licence"`
		Author  string            `json:"author"`
		Icons   map[string]string `json:"icons"`
	}
	if err := body(c, &sent); err != nil {
		return err
	}
	set := store.IconSet{Prefix: prefix, Name: strings.TrimSpace(sent.Name), Licence: strings.TrimSpace(sent.Licence), Author: strings.TrimSpace(sent.Author)}
	if set.Name == "" {
		return refuse(fiber.StatusBadRequest, "An icon set needs a name.")
	}
	for _, words := range []string{set.Name, set.Licence, set.Author} {
		if utf8.RuneCountInString(words) > maxIconWords {
			return refuse(fiber.StatusBadRequest, fmt.Sprintf("What the set %q says of itself is too long.", set.Name))
		}
	}
	if len(sent.Icons) == 0 {
		return refuse(fiber.StatusBadRequest, "Send at least one icon.")
	}
	names := make([]string, 0, len(sent.Icons))
	for name := range sent.Icons {
		names = append(names, name)
	}
	slices.Sort(names)
	for _, name := range names {
		if !icons.Part(name) || len(name) > maxIconName {
			return refuse(fiber.StatusBadRequest, fmt.Sprintf("%q is no name of an icon: lower-case letters, digits and hyphens.", name))
		}
	}
	for _, name := range names {
		if !icons.Sanitised(sent.Icons[name]) {
			return refuse(fiber.StatusUnprocessableEntity, fmt.Sprintf("The icon %s:%s is no cleaned SVG.", prefix, name))
		}
	}

	added, err := s.store.AddIcons(c.Context(), space.ID, set, sent.Icons, store.IconCaps(iconCaps))
	var other *store.OtherIconSetError
	var picture *store.OtherPictureError
	var over *store.IconCapError
	switch {
	case errors.As(err, &other):
		return refuse(fiber.StatusConflict, fmt.Sprintf("The space holds another set with the prefix %q: %s.", prefix, setInWords(other.Held)))
	case errors.As(err, &picture):
		return refuse(fiber.StatusConflict, fmt.Sprintf("The space holds another picture under the name %s.", picture.Name))
	case errors.As(err, &over):
		return refuse(fiber.StatusRequestEntityTooLarge, capInWords(over))
	case err != nil:
		return err
	}
	asData(c)
	return c.JSON(viewIconSet(added))
}

func (s *server) removeIconSet(c fiber.Ctx) error {
	space, err := s.space(c, c.Params("id"), store.RoleEditor)
	if err != nil {
		return err
	}
	if err := s.store.RemoveIconSet(c.Context(), space.ID, c.Params("prefix")); err != nil {
		return err
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// setInWords says a set as the web app does: "Acme symbols, Own work, by Acme Ltd".
func setInWords(set store.IconSet) string {
	licence := set.Licence
	if licence == "" {
		licence = "no licence said"
	}
	words := set.Name + ", " + licence
	if set.Author != "" {
		words += ", by " + set.Author
	}
	return words
}

func capInWords(over *store.IconCapError) string {
	switch over.Cap {
	case "set icons":
		return fmt.Sprintf("A set holds at most %s icons.", thousands(over.Limit))
	case "set bytes":
		return fmt.Sprintf("A set holds at most %s of icons.", bytesInWords(over.Limit))
	default:
		return fmt.Sprintf("The icons of a space are at most %s together.", bytesInWords(over.Limit))
	}
}

// thousands writes a number with a comma between its thousands: 10,000.
func thousands(n int) string {
	digits := fmt.Sprint(n)
	for at := len(digits) - 3; at > 0; at -= 3 {
		digits = digits[:at] + "," + digits[at:]
	}
	return digits
}

func bytesInWords(n int) string {
	switch {
	case n >= 1<<20 && n%(1<<20) == 0:
		return fmt.Sprintf("%d MB", n>>20)
	case n >= 1<<10 && n%(1<<10) == 0:
		return fmt.Sprintf("%d KB", n>>10)
	default:
		return thousands(n) + " bytes"
	}
}
