package paint

import (
	"bytes"
	"errors"
	"math"
	"regexp"
	"strconv"
)

// The most a PNG of the app has (the web app's export/pictureSize.ts; testdata/sizes.json holds both to the same): that many
// pixels, a side of that many, and twice the diagram's own size. That holds for a part of a diagram too, however small: at twice
// its size the smallest text on a card is 20 pixels high, which is read well, and at four times it would cost a model four
// times as many tokens.
const (
	mostPixels = 16_000_000
	mostSide   = 16_000
	mostScale  = 2
)

// What a model looks at: Claude takes a picture of up to 2,576 pixels a side that its patches of 28 pixels cover with 4,784
// (its models from 4.7 on; others take less), and makes a larger one smaller itself before it looks.
const (
	seenSide    = 2576
	seenPatches = 4784
	patch       = 28
)

// Size is a picture's in pixels, and how large the diagram is drawn on it: 1 is its own size.
type Size struct {
	Width, Height uint32
	Scale         float64
}

// Fit is how large a diagram is painted: as large as the app paints it, or no larger than a model sees.
func Fit(width, height float64, full bool) Size {
	scale := min(mostScale, math.Sqrt(mostPixels/(width*height)), mostSide/width, mostSide/height)
	size := func() Size {
		pixels := func(side float64) uint32 { return uint32(max(1, math.Round(side*scale))) }
		return Size{pixels(width), pixels(height), scale}
	}
	if full {
		return size()
	}
	scale = min(scale, seenSide/max(width, height))
	for {
		at := size()
		patches := ((at.Width + patch - 1) / patch) * ((at.Height + patch - 1) / patch)
		if patches <= seenPatches {
			return at
		}
		scale *= min(0.998, math.Sqrt(seenPatches/float64(patches)))
	}
}

var svgSize = regexp.MustCompile(`^<svg [^>]*?\bwidth="([0-9.]+)" height="([0-9.]+)"`)

// sizeOf is the size an SVG of the core's names.
func sizeOf(svg []byte) (width, height float64, err error) {
	found := svgSize.FindSubmatch(svg[:min(len(svg), 1000)])
	if found == nil {
		return 0, 0, errors.New("the core's SVG names no size: " + string(bytes.ToValidUTF8(svg[:min(len(svg), 100)], nil)))
	}
	width, _ = strconv.ParseFloat(string(found[1]), 64)
	height, _ = strconv.ParseFloat(string(found[2]), 64)
	if !(width > 0 && height > 0) {
		return 0, 0, errors.New("the core's SVG has no size")
	}
	return width, height, nil
}
