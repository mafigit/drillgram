package api_test

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
)

// What agents write that no font of the core draws. A browser measures it and gives the core its width; for the
// server the core guesses it.
var strangeTexts = map[string]string{
	"an arrow":  "Orders → bank, when paid ≤ 3 days ✓",
	"Greek":     "Πληρώνει τις παραγγελίες μέσω της τράπεζας",
	"Japanese":  "注文を受け付けて、銀行で支払いを処理し、発送します。",
	"emoji":     "Ships it 🚀 by 👩‍💻 in 🇩🇪",
	"Arabic":    "يعالج الطلبات ويدفع عبر البنك",
	"Thai":      "ประมวลผลคำสั่งซื้อและชำระเงินผ่านธนาคาร",
	"Lao":       "ປະມວນຜົນການສັ່ງຊື້",
	"Khmer":     "ដំណើរការការបញ្ជាទិញ",
	"Burmese":   "အော်ဒါများကို လုပ်ဆောင်သည်",
	"a mark":    "क्षि, x\u0302\u0301 and \u2067אב\u2069",
	"all of it": "→ Ω 注 🚀 ي",
}

// Such a text is written as any other: once, as it was said, and read back so.
func TestAnAgentWritesTextsNoFontOfTheCoreDraws(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	for what, text := range strangeTexts {
		t.Run(what, func(t *testing.T) {
			a := agentOf{t, a.address, a.token}
			id := shop(ada)
			at := "/w/" + id
			wrote := func(tool string, args obj, into any) {
				t.Helper()
				args["diagram"] = at
				before := headOf(ada, id)
				a.does(tool, args, into)
				if now := headOf(ada, id); now != before+1 {
					t.Fatalf("%s made %v entries", tool, now-before)
				}
			}
			var box, line struct {
				ID string `json:"id"`
			}
			wrote("add_box", obj{"name": text, "kind": "container", "technology": text, "description": text}, &box)
			wrote("edit_box", obj{"box_id": "Shop", "description": text + " " + text}, &struct{}{})
			wrote("add_relationship", obj{"from": "Shop", "to": box.ID, "label": text}, &line)
			wrote("arrange_diagram", obj{}, &struct{}{})
			wrote("drag_boxes", obj{"moves": []obj{{"box_id": "Shop", "x": 3000, "y": 3000}}}, &struct{}{})
			wrote("pull_box", obj{"box_id": "Shop", "x": 3000, "y": 3000, "width": 500, "height": 400}, &struct{}{})
			a.does("where_box_lands", obj{"diagram": at, "box_id": "Billing", "x": 100, "y": 100}, &struct{}{})
			wrote("import_diagram", obj{"format": "mermaid", "text": fmt.Sprintf("flowchart LR\n a[\"%s\"] -->|\"%s\"| b[Beta]", text, text)}, &struct{}{})

			var read struct {
				Elements []struct {
					ID          string `json:"id"`
					Name        string `json:"name"`
					Description string `json:"description"`
				} `json:"elements"`
			}
			a.does("read_diagram", obj{"diagram": at}, &read)
			for id, name := range map[string]string{box.ID: text, "Shop": "Shop"} {
				description := text
				if id == "Shop" {
					description += " " + text
				}
				if !slices.ContainsFunc(read.Elements, func(e struct {
					ID          string `json:"id"`
					Name        string `json:"name"`
					Description string `json:"description"`
				}) bool {
					return e.ID == id && e.Name == name && e.Description == description
				}) {
					said, _ := json.Marshal(read.Elements)
					t.Errorf("%s is not as it was written: %s", id, said)
				}
			}
		})
	}
}

// Undone like any other: the change that made the card, whole.
func TestAnAgentUndoesACardWithSignsNoFontOfTheCoreDraws(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	at := "/w/" + shop(ada)
	text := "Orders → bank, ≤ 3 days ✓ 🚀 注文を受け付けて発送します。"
	a.does("add_box", obj{"diagram": at, "name": "Bank", "kind": "container", "description": text}, &struct{}{})
	if said, failed := a.call("read_diagram", obj{"diagram": at}); failed || !strings.Contains(said, text) {
		t.Fatalf("%s", said)
	}
	a.does("move_history", obj{"diagram": at, "action": "undo"}, &struct{}{})
	if said, failed := a.call("read_diagram", obj{"diagram": at}); failed || strings.Contains(said, text) {
		t.Fatalf("%s", said)
	}
}

// Who opens an SVG draws it with fonts that nobody here knows, so the server guesses nothing in it: it says so in
// words a person understands, and what to ask for instead.
func TestAnSVGWithSignsNoFontOfTheCoreDrawsIsRefusedInWords(t *testing.T) {
	s := startWithCore(t)
	ada := s.user("ada@example.org")
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	at := "/w/" + shop(ada)
	if said, failed := a.call("export_diagram", obj{"diagram": at, "format": "svg"}); failed || !strings.Contains(said, "svg xmlns") {
		t.Fatalf("a picture of plain letters: %s", said)
	}
	a.does("add_box", obj{"diagram": at, "name": "Pays → bank", "kind": "container"}, &struct{}{})
	words := a.refused("export_diagram", obj{"diagram": at, "format": "svg"})
	for _, said := range []string{"SVG", "PNG", "Mermaid", "D2", "browser"} {
		if !strings.Contains(words, said) {
			t.Errorf("nothing of %s: %q", said, words)
		}
	}
	for _, format := range []string{"mermaid", "d2"} {
		if said, failed := a.call("export_diagram", obj{"diagram": at, "format": format}); failed || !strings.Contains(said, "→") {
			t.Errorf("%s: %s", format, said)
		}
	}
}
