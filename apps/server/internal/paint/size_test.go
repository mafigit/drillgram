package paint

import (
	_ "embed"
	"encoding/json"
	"math"
	"testing"
)

//go:embed testdata/sizes.json
var sizes []byte

// The app makes its pictures as large (its export/pictureSize.ts), and is held to the same cases.
func TestAPictureIsAsLargeAsTheAppMakesIt(t *testing.T) {
	var cases []struct {
		Diagram     [2]float64
		Model, Full [3]float64
	}
	if err := json.Unmarshal(sizes, &cases); err != nil || len(cases) == 0 {
		t.Fatal(err, len(cases))
	}
	for _, one := range cases {
		for full, want := range map[bool][3]float64{false: one.Model, true: one.Full} {
			got := Fit(one.Diagram[0], one.Diagram[1], full)
			if said := [3]float64{float64(got.Width), float64(got.Height), math.Round(got.Scale*1000) / 1000}; said != want {
				t.Errorf("%v, full %v: %v, not %v", one.Diagram, full, said, want)
			}
		}
	}
}
