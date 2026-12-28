package gitsync

import (
	"errors"
	"net"
	"net/netip"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"unicode"
	"unicode/utf8"
)

// Address is a repository's SSH address.
type Address struct {
	User string
	// Host is a name in small letters or an address, without the brackets of IPv6.
	Host string
	Port int
	// Path as the host is asked for it: with a "/" from its root, else from the user's folder.
	Path string
}

var errNoAddress = errors.New("no SSH address")

var (
	userName = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9._-]*$`)
	hostName = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
	// git's short form, user@host:path; the host may be an IPv6 address in brackets.
	shortForm = regexp.MustCompile(`^([^@/:]+)@(\[[^\]]+\]|[^\[\]/:@]+):(.+)$`)
)

// ParseAddress reads ssh://user@host[:port]/path or user@host:path. The user is part of it: git
// would take the name of whoever runs it, and here that is the server.
func ParseAddress(text string) (Address, error) {
	text = strings.TrimSpace(text)
	if !utf8.ValidString(text) {
		return Address{}, errNoAddress
	}
	address := Address{Port: 22}
	if short := shortForm.FindStringSubmatch(text); short != nil && !strings.Contains(text, "://") {
		address.User, address.Host, address.Path = short[1], strings.Trim(short[2], "[]"), short[3]
		if strings.HasPrefix(short[2], "[") != strings.Contains(address.Host, ":") {
			return Address{}, errNoAddress
		}
	} else {
		read, err := url.Parse(text)
		if err != nil || !strings.EqualFold(read.Scheme, "ssh") || read.User == nil || read.RawQuery != "" || read.ForceQuery || strings.Contains(text, "#") {
			return Address{}, errNoAddress
		}
		if _, word := read.User.Password(); word {
			return Address{}, errNoAddress
		}
		address.User, address.Host, address.Path = read.User.Username(), read.Hostname(), read.Path
		if port := read.Port(); port != "" {
			if address.Port, err = strconv.Atoi(port); err != nil || address.Port < 1 || address.Port > 65535 {
				return Address{}, errNoAddress
			}
		}
		// As git has it: /~/x is x in the user's folder, and the host is to say where that is.
		if strings.HasPrefix(address.Path, "/~") {
			address.Path = address.Path[1:]
		}
	}
	address.Host = strings.ToLower(address.Host)
	if ip, err := netip.ParseAddr(address.Host); err == nil && ip.Zone() == "" {
		address.Host = ip.String()
	} else if !hostName.MatchString(address.Host) || len(address.Host) > 253 {
		return Address{}, errNoAddress
	}
	if !userName.MatchString(address.User) || strings.Trim(address.Path, "/") == "" || strings.HasPrefix(address.Path, "-") ||
		strings.ContainsFunc(address.Path, unicode.IsControl) || !utf8.ValidString(address.Path) {
		return Address{}, errNoAddress
	}
	if len(address.String()) > longest.Address {
		return Address{}, errNoAddress
	}
	return address, nil
}

// String is the one form an address is kept in.
func (a Address) String() string {
	host := a.Host
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	path := a.Path
	if !strings.HasPrefix(path, "/") {
		if !strings.HasPrefix(path, "~") {
			return a.User + "@" + host + ":" + path
		}
		path = "/" + path
	}
	if a.Port != 22 {
		host += ":" + strconv.Itoa(a.Port)
	}
	return "ssh://" + a.User + "@" + host + (&url.URL{Path: path}).EscapedPath()
}

// notPublic is what lies outside of the parts of the addresses that are for hosts of the internet,
// or leads to such a one, beside the private networks (IsPrivate): local ones, examples, tests, what is translated
// (64:ff9b::/96) or tunnelled (2002::/16, 2001::/32) to an IPv4 address within the other.
var notPublic = func() (all []netip.Prefix) {
	for _, text := range []string{
		"0.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "192.0.0.0/24", "192.0.2.0/24",
		"192.88.99.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3",
		"2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20",
	} {
		all = append(all, netip.MustParsePrefix(text))
	}
	return all
}()

var publicIPv6 = netip.MustParsePrefix("2000::/3")

// MayConnect says whether the server connects to an address: a public one, or one it is told to allow.
func MayConnect(ip netip.Addr, allowed []*net.IPNet) bool {
	ip = ip.Unmap()
	if slices.ContainsFunc(allowed, func(network *net.IPNet) bool { return network.Contains(ip.AsSlice()) }) {
		return true
	}
	return !ip.IsPrivate() && (ip.Is4() || publicIPv6.Contains(ip)) && !slices.ContainsFunc(notPublic, func(network netip.Prefix) bool { return network.Contains(ip) })
}

var errPrivate = errors.New("a private address")

// onlyAllowed is a net.Dialer's Control: it is asked for the very address that is dialled, after a
// name was looked up, so that no name leads anywhere else than what was checked.
func onlyAllowed(allowed []*net.IPNet) func(network, address string, _ syscall.RawConn) error {
	return func(_, address string, _ syscall.RawConn) error {
		host, _, err := net.SplitHostPort(address)
		if err != nil {
			return errPrivate
		}
		ip, err := netip.ParseAddr(host)
		if err != nil || !MayConnect(ip, allowed) {
			return errPrivate
		}
		return nil
	}
}
