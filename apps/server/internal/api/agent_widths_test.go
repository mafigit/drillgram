package api_test

import (
	"encoding/json"
	"fmt"
	"slices"
	"testing"
)

// What agents write that no font of the core draws. A browser measures it and gives the core its width; the
// server has none.
var strangeTexts = map[string]string{
	"an arrow":  "Orders → bank, when paid ≤ 3 days ✓",
	"Greek":     "Πληρώνει τις παραγγελίες μέσω της τράπεζας",
	"Japanese":  "注文を受け付けて、銀行で支払いを処理し、発送します。",
	"emoji":     "Ships it 🚀 by 👩‍💻 in 🇩🇪",
	"Arabic":    "يعالج الطلبات ويدفع عبر البنك",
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
