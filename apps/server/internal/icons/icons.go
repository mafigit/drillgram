// Package icons checks custom icons (#104) in the narrow form the web app sanitises them into
// (packages/model/src/diagram/svgIcon.ts): one svg of SVG's namespace with a viewBox, only the
// elements and attributes of an allow-list, values of plain ASCII without quotes, angle brackets,
// ampersands or backslashes, no url() but to an id of the icon, no href but to one, no text and
// nothing between the tags. The server never sanitises: it takes what is in that form and refuses
// the rest, so a request made by hand does not get past. The cases in testdata/svg.json are
// played by this check and by the web app's, which must answer alike.
package icons

import (
	"regexp"
)

// MaxSVG is the most an icon may be, in bytes (its form is ASCII).
const MaxSVG = 32 * 1024

const root = `<svg xmlns="http://www.w3.org/2000/svg"`

var (
	part     = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`)
	tag      = regexp.MustCompile(`^<(/?)([A-Za-z]+)((?: [A-Za-z][A-Za-z0-9-]*="[^"]*")*)(/?)>`)
	attr     = regexp.MustCompile(` ([A-Za-z][A-Za-z0-9-]*)="([^"]*)"`)
	plain    = regexp.MustCompile(`^[\x20\x21\x23-\x25\x27-\x3B\x3D\x3F-\x5B\x5D-\x7E]*$`)
	localID  = regexp.MustCompile(`^#[A-Za-z_][0-9A-Za-z_.-]*$`)
	localURL = regexp.MustCompile(`url\(#[A-Za-z_][0-9A-Za-z_.-]*\)`)
	anyURL   = regexp.MustCompile(`(?i)url\(`)
)

var elements = set("svg", "g", "defs", "symbol", "use", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect",
	"linearGradient", "radialGradient", "stop", "clipPath", "mask")

var attributes = set(
	"fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit",
	"stroke-dasharray", "stroke-dashoffset", "stroke-opacity", "opacity", "clip-path", "clip-rule", "mask", "color",
	"display", "visibility", "stop-color", "stop-opacity", "vector-effect", "shape-rendering", "paint-order", "overflow",
	"viewBox", "preserveAspectRatio", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "fr",
	"d", "points", "pathLength", "transform", "id", "href", "offset", "gradientUnits", "gradientTransform", "spreadMethod",
	"clipPathUnits", "maskUnits", "maskContentUnits",
)

func set(names ...string) map[string]bool {
	all := make(map[string]bool, len(names))
	for _, name := range names {
		all[name] = true
	}
	return all
}

// Part says whether a text is a name of an icon or a prefix of a set: lower-case letters,
// digits and hyphens, a letter or digit first.
func Part(name string) bool { return part.MatchString(name) }

func fineValue(name, value string) bool {
	if !plain.MatchString(value) {
		return false
	}
	if name == "href" {
		return localID.MatchString(value)
	}
	return !anyURL.MatchString(localURL.ReplaceAllString(value, ""))
}

// Sanitised says whether a text is an icon in the narrow form, at most MaxSVG.
func Sanitised(text string) bool {
	if len(text) > MaxSVG || len(text) < len(root) || text[:len(root)] != root {
		return false
	}
	var open []string
	for at := 0; at < len(text); {
		found := tag.FindStringSubmatch(text[at:])
		if found == nil {
			return false
		}
		first := at == 0
		at += len(found[0])
		end, name, said, closed := found[1] != "", found[2], found[3], found[4] != ""
		if end {
			if said != "" || closed || len(open) == 0 || open[len(open)-1] != name {
				return false
			}
			open = open[:len(open)-1]
			if len(open) == 0 {
				return at == len(text)
			}
			continue
		}
		if first != (name == "svg") || !elements[name] {
			return false
		}
		seen := map[string]bool{}
		for _, pair := range attr.FindAllStringSubmatch(said, -1) {
			key, value := pair[1], pair[2]
			if seen[key] {
				return false
			}
			seen[key] = true
			if key == "xmlns" {
				if !first || value != "http://www.w3.org/2000/svg" {
					return false
				}
			} else if !attributes[key] || !fineValue(key, value) {
				return false
			}
		}
		if first && (closed || !seen["viewBox"]) {
			return false
		}
		if !closed {
			open = append(open, name)
		}
	}
	return false
}
