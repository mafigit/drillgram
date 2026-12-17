package icons_test

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/mafigit/drillgram/apps/server/internal/icons"
)

// The narrow form of a sanitised icon (#104) is checked here as the web app checks it
// (isSanitisedSvg in packages/model/src/diagram/svgIcon.ts): the cases are played by both.
func TestTheCheckOfAnIconAnswersAsTheWebAppsDoes(t *testing.T) {
	text, err := os.ReadFile("testdata/svg.json")
	if err != nil {
		t.Fatal(err)
	}
	var file struct {
		Cases []struct {
			Name string `json:"name"`
			SVG  string `json:"svg"`
			OK   bool   `json:"ok"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(text, &file); err != nil {
		t.Fatal(err)
	}
	if len(file.Cases) < 40 {
		t.Fatalf("only %d cases", len(file.Cases))
	}
	for _, c := range file.Cases {
		if got := icons.Sanitised(c.SVG); got != c.OK {
			t.Errorf("%s: %v, want %v", c.Name, got, c.OK)
		}
	}
}

func TestANameOrPrefixIsLowerCaseLettersDigitsAndHyphens(t *testing.T) {
	for name, ok := range map[string]bool{
		"billing": true, "ph": true, "a1-b2": true, "gcp-cloud---x": true,
		"": false, "Billing": false, "-x": false, "a:b": false, "a b": false, "ü": false,
	} {
		if icons.Part(name) != ok {
			t.Errorf("%q: %v, want %v", name, !ok, ok)
		}
	}
}
