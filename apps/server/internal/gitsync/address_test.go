package gitsync_test

import (
	"context"
	"errors"
	"net"
	"net/netip"
	"strings"
	"testing"

	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/gitsync"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

func TestAnAddressIsKeptInOneForm(t *testing.T) {
	for given, want := range map[string]string{
		"git@example.org:team/diagrams.git":               "git@example.org:team/diagrams.git",
		"  git@Example.ORG:team/diagrams.git\n":           "git@example.org:team/diagrams.git",
		"ssh://git@example.org/team/diagrams.git":         "ssh://git@example.org/team/diagrams.git",
		"SSH://git@example.org:22/team/diagrams.git":      "ssh://git@example.org/team/diagrams.git",
		"git@example.org:/team/diagrams.git":              "ssh://git@example.org/team/diagrams.git",
		"ssh://git@example.org:2222/team/my%20things.git": "ssh://git@example.org:2222/team/my%20things.git",
		"ssh://ada.l_o-1@192.0.2.7/~/diagrams.git":        "ssh://ada.l_o-1@192.0.2.7/~/diagrams.git",
		"ssh://git@[2001:DB8::0:1]:22/x":                  "ssh://git@[2001:db8::1]/x",
		"git@[2001:db8::1]:x/y":                           "git@[2001:db8::1]:x/y",
	} {
		address, err := gitsync.ParseAddress(given)
		if err != nil || address.String() != want {
			t.Errorf("%q: %q, %v; want %q", given, address, err, want)
			continue
		}
		if again, err := gitsync.ParseAddress(want); err != nil || again != address {
			t.Errorf("%q read again: %+v, %v; want %+v", want, again, err, address)
		}
	}
	// What the server is asked for: a path from its root, or from the user's folder.
	for given, path := range map[string]string{
		"git@example.org:team/x.git": "team/x.git", "ssh://git@example.org/team/x.git": "/team/x.git",
		"ssh://git@example.org/~/x.git": "~/x.git", "ssh://git@example.org/a%20b": "/a b",
	} {
		if address, err := gitsync.ParseAddress(given); err != nil || address.Path != path {
			t.Errorf("%q: path %q, %v; want %q", given, address.Path, err, path)
		}
	}
}

func TestWhatIsNoSSHAddressIsRefused(t *testing.T) {
	for _, given := range []string{
		"", "diagrams", "https://example.org/team/diagrams.git", "git://example.org/x", "file:///etc/x", "/srv/x.git", "example.org:x",
		"ssh://example.org/x", "ssh://git:word@example.org/x", "ssh://git@example.org", "ssh://git@example.org/", "git@example.org:",
		"ssh://git@example.org:0/x", "ssh://git@example.org:70000/x", "ssh://git@example.org/x?y", "ssh://git@example.org/x#y",
		"-oProxyCommand=x@example.org:x", "git@-oProxyCommand=x:x", "ssh://git@exa mple.org/x", "ssh://git@exa_mple/x", "ssh://git@/x",
		"git@example.org:a\x00b", "ssh://git@example.org/a%00b", "ssh://git@example.org/a%0ab", "git@example.org:-x", "git@example.org:\xff",
		"ssh://git@[fe80::1%25eth0]/x", "git@example.org:" + strings.Repeat("x", 1000),
	} {
		if address, err := gitsync.ParseAddress(given); err == nil {
			t.Errorf("%q is taken for %+v", given, address)
		}
	}
}

func TestAPlaceSaysWhichFieldIsWrong(t *testing.T) {
	b := begin(t)
	good := []string{"git@example.org:team/x.git", "docs/main", "a folder/shop.json"}
	place, err := b.sync.Place(context.Background(), good[0], " docs/main ", " a folder/shop.json ")
	if err != nil || place != (store.GitPlace{Address: good[0], Branch: good[1], File: good[2]}) {
		t.Fatalf("%+v, %v", place, err)
	}
	for field, all := range map[int][]string{
		0: {"https://example.org/x"},
		1: {"", "a b", "+main", "HEAD", "a..b", strings.Repeat("b", store.LongestGitBranch+1), strings.Repeat("é", store.LongestGitBranch/2+1)},
		2: {"", "/x", "../x", ".git/config", "a//b", "x\x00", strings.Repeat("f", store.LongestGitFile+1)},
	} {
		for _, wrong := range all {
			given := append([]string{}, good...)
			given[field] = wrong
			_, err := b.sync.Place(context.Background(), given[0], given[1], given[2])
			var said *gitsync.FieldError
			if !errors.As(err, &said) || said.Field != []string{"repository", "branch", "file"}[field] || said.Message == "" {
				t.Errorf("%q as field %d: %v", wrong, field, err)
			}
		}
	}
}

func TestOnlyPublicAddressesAndThoseAllowedAreConnectedTo(t *testing.T) {
	four := func(a, b, c, d byte) netip.Addr { return netip.AddrFrom4([4]byte{a, b, c, d}) }
	mapped := func(ip netip.Addr) netip.Addr { return netip.AddrFrom16(ip.As16()) }
	inside := four(10, 1, 2, 3)
	allowed := []*net.IPNet{{IP: net.IP{10, 1, 0, 0}, Mask: net.CIDRMask(16, 32)}, network("fd00:1::/32")}
	is := func(want bool, addresses ...netip.Addr) {
		t.Helper()
		for _, address := range addresses {
			if got := gitsync.MayConnect(address, allowed); got != want {
				t.Errorf("%s: %t, want %t", address, got, want)
			}
		}
	}
	six := netip.MustParseAddr
	is(true, four(8, 8, 8, 8), mapped(four(8, 8, 8, 8)), six("2606:4700::1111"), inside, mapped(inside), six("fd00:1::5"))
	is(false, four(10, 2, 0, 1), mapped(four(10, 2, 0, 1)), four(172, 16, 0, 1), four(172, 31, 0, 1), four(192, 168, 0, 1), six("fd00:2::1"),
		four(127, 0, 0, 1), mapped(four(127, 0, 0, 1)), six("::127.0.0.1"), six("::1"), four(0, 0, 0, 0), six("::"),
		four(169, 254, 169, 254), six("fe80::1"), four(100, 64, 0, 1), four(192, 0, 0, 1), four(192, 0, 2, 1), four(198, 18, 0, 1),
		four(224, 0, 0, 1), four(240, 0, 0, 1), four(255, 255, 255, 255), six("ff02::1"), six("fec0::1"), six("2001:db8::1"),
		// One within the other: translated and tunnelled addresses.
		six("64:ff9b::a00:1"), six("2002:a00:1::"), six("2001::1"))
}

// The address that counts is the one that is dialled, whatever name leads there.
func TestAPrivateHostIsNotConnectedToByItsNameEither(t *testing.T) {
	b := begin(t, func(git *config.Git) { git.PrivateAddresses = nil })
	for _, address := range []string{b.host.Address(), strings.Replace(b.host.Address(), "127.0.0.1", "localhost", 1)} {
		_, err := b.sync.HostKey(context.Background(), store.GitPlace{Address: address, Branch: "main", File: file})
		isFailure(t, err, "private")
	}
	if ran := b.host.Commands(); len(ran) != 0 {
		t.Fatalf("it was asked %v", ran)
	}
}
