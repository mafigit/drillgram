package api_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/mafigit/drillgram/apps/server/internal/api"
)

// Custom icon sets (#104): a space keeps a library of icon sets for all its workspaces. Its
// owners and editors add and remove sets, all its members read them; for anybody else it is not
// there. A picture is checked in the narrow form the web app sanitises it into, so a request made
// by hand does not get past; the library is given out as JSON, never as a page to open.

type iconSetView struct {
	Prefix  string   `json:"prefix"`
	Name    string   `json:"name"`
	Licence string   `json:"licence"`
	Author  string   `json:"author"`
	Names   []string `json:"names"`
}

func iconSVG(d string) string {
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="` + d + `"/></svg>`
}

var (
	billing  = iconSVG("M0 0h24v24H0z")
	shipping = iconSVG("M2 2h20v20H2z")
)

func acme(icons obj) obj {
	return obj{"name": "Acme symbols", "licence": "Own work", "author": "Acme Ltd", "icons": icons}
}

func librarySets(c *client, space string) []iconSetView {
	var got struct {
		Sets []iconSetView `json:"sets"`
	}
	c.get("/api/spaces/" + space + "/icons").is(http.StatusOK).into(&got)
	return got.Sets
}

// spaceWith makes Ada's space with Ben as a viewer and Cleo as an editor; Eve is in no part of it.
func spaceWith(t *testing.T, s *server) (ada, ben, cleo, eve *client, space string) {
	t.Helper()
	ada, ben, cleo, eve = s.user("ada@example.org"), s.user("ben@example.org"), s.user("cleo@example.org"), s.user("eve@example.org")
	space = newSpace(t, ada, "Platform").ID
	ada.post("/api/spaces/"+space+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	ada.post("/api/spaces/"+space+"/members", obj{"email": "cleo@example.org", "role": "editor"}).is(http.StatusCreated)
	return ada, ben, cleo, eve, space
}

func TestASpacesIconsAreReadByItsMembersAndChangedByItsOwnersAndEditors(t *testing.T) {
	s := start(t)
	ada, ben, cleo, eve, space := spaceWith(t, s)
	library := "/api/spaces/" + space + "/icons"

	if sets := librarySets(ben, space); len(sets) != 0 {
		t.Fatalf("a new space has the sets %+v", sets)
	}
	var added iconSetView
	ada.put(library+"/acme", acme(obj{"billing": billing})).is(http.StatusOK).into(&added)
	want := iconSetView{Prefix: "acme", Name: "Acme symbols", Licence: "Own work", Author: "Acme Ltd", Names: []string{"billing"}}
	if fmt.Sprint(added) != fmt.Sprint(want) {
		t.Fatalf("added %+v, want %+v", added, want)
	}
	// An editor adds to the set; the same picture again changes nothing.
	cleo.put(library+"/acme", acme(obj{"billing": billing, "shipping": shipping})).is(http.StatusOK)
	want.Names = []string{"billing", "shipping"}
	if sets := librarySets(ben, space); len(sets) != 1 || fmt.Sprint(sets[0]) != fmt.Sprint(want) {
		t.Fatalf("Ben sees %+v, want %+v", sets, want)
	}

	// The pictures come by name, as data: never a page of this origin to open.
	got := ben.get(library + "/acme?names=shipping,billing,nothing").is(http.StatusOK)
	if kind := got.header.Get("Content-Type"); !strings.HasPrefix(kind, "application/json") {
		t.Fatalf("the pictures come as %q", kind)
	}
	if sniff := got.header.Get("X-Content-Type-Options"); sniff != "nosniff" {
		t.Fatalf("X-Content-Type-Options is %q", sniff)
	}
	var pictures struct {
		Icons map[string]string `json:"icons"`
	}
	got.into(&pictures)
	if len(pictures.Icons) != 2 || pictures.Icons["billing"] != billing || pictures.Icons["shipping"] != shipping {
		t.Fatalf("the pictures are %+v", pictures.Icons)
	}
	ben.get(library + "/acme").is(http.StatusBadRequest)
	ben.get(library + "/nothing?names=billing").is(http.StatusNotFound)

	// A viewer may only read; somebody who is no member does not find the library at all.
	ben.put(library+"/acme", acme(obj{"other": billing})).is(http.StatusForbidden)
	ben.delete(library + "/acme").is(http.StatusForbidden)
	eve.get(library).is(http.StatusNotFound)
	eve.get(library + "/acme?names=billing").is(http.StatusNotFound)
	eve.put(library+"/ours", acme(obj{"billing": billing})).is(http.StatusNotFound)
	eve.delete(library + "/acme").is(http.StatusNotFound)

	// An editor removes the set from the space.
	cleo.delete(library + "/acme").is(http.StatusNoContent)
	if sets := librarySets(ada, space); len(sets) != 0 {
		t.Fatalf("after Remove, the sets %+v", sets)
	}
	cleo.delete(library + "/acme").is(http.StatusNotFound)
}

func TestASetThatIsNotSVGOrNotInItsFormIsRefused(t *testing.T) {
	s := start(t)
	ada, _, _, _, space := spaceWith(t, s)
	library := "/api/spaces/" + space + "/icons"
	refused := func(status int, path string, sent any, message string) {
		t.Helper()
		got := ada.put(path, sent).is(status)
		if said, _ := got.field("error").(string); said != message {
			t.Fatalf("it says %q, want %q", said, message)
		}
	}
	refused(http.StatusUnprocessableEntity, library+"/acme", acme(obj{"billing": "<svg><script>alert(1)</script></svg>"}), "The icon acme:billing is no cleaned SVG.")
	refused(http.StatusUnprocessableEntity, library+"/acme", acme(obj{"billing": iconSVG("M0 0h1\" onload=\"alert(1)")}), "The icon acme:billing is no cleaned SVG.")
	refused(http.StatusBadRequest, library+"/acme", acme(obj{"Billing Service": billing}), `"Billing Service" is no name of an icon: lower-case letters, digits and hyphens.`)
	refused(http.StatusBadRequest, library+"/Acme", acme(obj{"billing": billing}), `"Acme" is no prefix of an icon set: lower-case letters, digits and hyphens.`)
	refused(http.StatusBadRequest, library+"/aws", acme(obj{"billing": billing}), `The prefix "aws" is that of one of the app's own sets.`)
	refused(http.StatusBadRequest, library+"/acme", obj{"name": " ", "licence": "MIT", "icons": obj{"billing": billing}}, "An icon set needs a name.")
	refused(http.StatusBadRequest, library+"/acme", acme(obj{}), "Send at least one icon.")
	if sets := librarySets(ada, space); len(sets) != 0 {
		t.Fatalf("what was refused is in the library: %+v", sets)
	}

	// One name, one picture; one prefix, one set.
	ada.put(library+"/acme", acme(obj{"billing": billing})).is(http.StatusOK)
	refused(http.StatusConflict, library+"/acme", acme(obj{"billing": shipping, "shipping": shipping}), "The space holds another picture under the name acme:billing.")
	refused(http.StatusConflict, library+"/acme", obj{"name": "Acme symbols", "licence": "MIT", "author": "Acme Ltd", "icons": obj{"shipping": shipping}}, `The space holds another set with the prefix "acme": Acme symbols, Own work, by Acme Ltd.`)
	if sets := librarySets(ada, space); len(sets) != 1 || len(sets[0].Names) != 1 {
		t.Fatalf("a refused request changed the set: %+v", sets)
	}
}

func TestALargeSetArrivesInPiecesUpToTheCapsOfASetAndASpace(t *testing.T) {
	s := start(t)
	ada, _, _, _, space := spaceWith(t, s)
	library := "/api/spaces/" + space + "/icons"
	pictures := func(from, to int) obj {
		icons := obj{}
		for i := from; i < to; i++ {
			icons[fmt.Sprintf("i%d", i)] = iconSVG(fmt.Sprintf("M%d 0h1", i))
		}
		return icons
	}

	// A request carries 1 MB at most: a larger set comes in pieces, and is whole after the last.
	big := obj{}
	for i := 0; i < 40; i++ {
		big[fmt.Sprintf("b%d", i)] = iconSVG(fmt.Sprintf("M%d 0", i) + strings.Repeat("h1", 15_000))
	}
	got := ada.put(library+"/big", acme(big)).is(http.StatusRequestEntityTooLarge)
	if said, _ := got.field("error").(string); said != "Send at most 1 MB of icons at a time." {
		t.Fatalf("it says %q", said)
	}
	for _, piece := range []obj{pictures(0, 3000), pictures(3000, 6000)} {
		ada.put(library+"/many", acme(piece)).is(http.StatusOK)
	}
	if sets := librarySets(ada, space); len(sets) != 1 || len(sets[0].Names) != 6000 {
		t.Fatalf("after two pieces the set has %d icons", len(sets[0].Names))
	}

	// A set holds so many icons and bytes at most, a space so many bytes: the caps are lowered
	// here, so that the test need not send megabytes.
	saved := *api.IconCaps
	t.Cleanup(func() { *api.IconCaps = saved })
	api.IconCaps.SetIcons = 6002
	got = ada.put(library+"/many", acme(pictures(6000, 6003))).is(http.StatusRequestEntityTooLarge)
	if said, _ := got.field("error").(string); said != "A set holds at most 6,002 icons." {
		t.Fatalf("it says %q", said)
	}
	ada.put(library+"/many", acme(pictures(6000, 6002))).is(http.StatusOK)

	*api.IconCaps = saved
	api.IconCaps.SetBytes = len(billing) * 3
	ada.put(library+"/small", acme(pictures(0, 3))).is(http.StatusOK)
	got = ada.put(library+"/small", acme(pictures(3, 4))).is(http.StatusRequestEntityTooLarge)
	if said, _ := got.field("error").(string); !strings.HasPrefix(said, "A set holds at most ") {
		t.Fatalf("it says %q", said)
	}

	*api.IconCaps = saved
	used := 0
	for _, set := range librarySets(ada, space) {
		used += len(set.Names)
	}
	api.IconCaps.SpaceBytes = used*len(iconSVG("M0000 0h1")) + 10
	got = ada.put(library+"/more", acme(pictures(0, 50))).is(http.StatusRequestEntityTooLarge)
	if said, _ := got.field("error").(string); !strings.HasPrefix(said, "The icons of a space are at most ") {
		t.Fatalf("it says %q", said)
	}
}
