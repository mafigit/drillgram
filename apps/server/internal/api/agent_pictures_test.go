package api_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"net"
	"net/http"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/mafigit/drillgram/apps/server/internal/config"
	"github.com/mafigit/drillgram/apps/server/internal/paint"
)

// J201: the PNG of a diagram, for an agent without a tab.

func startWithPainter(t *testing.T, change ...func(*config.Config)) *server {
	t.Helper()
	if err := paint.Prepare(); err != nil {
		t.Fatal(err)
	}
	return startWithCore(t, change...)
}

// area is a part of a diagram, in the pixels its boxes stand in.
type area struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

// picture is what export_diagram answers as png.
type picture struct {
	Image image.Image
	// Words are those beside the image, "" for none.
	Words string
	About struct {
		FileName string  `json:"file_name"`
		Format   string  `json:"format"`
		Width    int     `json:"width"`
		Height   int     `json:"height"`
		Scale    float64 `json:"scale"`
		Note     string  `json:"note"`
		Area     area    `json:"area"`
		Diagram  area    `json:"diagram_area"`

		Without []string `json:"signs_without_a_font"`
	}
}

func pictureOf(t *testing.T, answer string) picture {
	t.Helper()
	var said struct {
		Result struct {
			Content []struct {
				Type     string `json:"type"`
				Data     string `json:"data"`
				MimeType string `json:"mimeType"`
				Text     string `json:"text"`
			} `json:"content"`
			Structured json.RawMessage `json:"structuredContent"`
			IsError    bool            `json:"isError"`
		} `json:"result"`
	}
	if err := json.Unmarshal([]byte(answer), &said); err != nil {
		t.Fatalf("%v: %.300s", err, answer)
	}
	content := said.Result.Content
	if said.Result.IsError || len(content) == 0 || content[0].Type != "image" || content[0].MimeType != "image/png" {
		t.Fatalf("no picture: %.600s", answer)
	}
	var got picture
	data, err := base64.StdEncoding.DecodeString(content[0].Data)
	if err != nil {
		t.Fatal(err)
	}
	if got.Image, err = png.Decode(bytes.NewReader(data)); err != nil {
		t.Fatal(err)
	}
	if len(content) > 1 {
		got.Words = content[1].Text
	}
	if err := json.Unmarshal(said.Result.Structured, &got.About); err != nil {
		t.Fatal(err)
	}
	if size := got.Image.Bounds().Size(); size.X != got.About.Width || size.Y != got.About.Height {
		t.Errorf("it is %v, and says %+v", size, got.About)
	}
	return got
}

func (a agentOf) paints(args obj) picture {
	a.t.Helper()
	args["format"] = "png"
	return pictureOf(a.t, postMCP(a.t, a.address, a.token, nil, callTool("export_diagram", encode(a.t, args))).body)
}

// has counts the pixels of a colour.
func (p picture) has(r, g, b uint8) (count int) {
	size := p.Image.Bounds()
	for y := size.Min.Y; y < size.Max.Y; y++ {
		for x := size.Min.X; x < size.Max.X; x++ {
			if pr, pg, pb, _ := p.Image.At(x, y).RGBA(); uint8(pr>>8) == r && uint8(pg>>8) == g && uint8(pb>>8) == b {
				count++
			}
		}
	}
	return count
}

var sizeOfSVG = regexp.MustCompile(`^<svg [^>]*width="([\d.]+)" height="([\d.]+)"`)

func (a agentOf) svgSize(diagram string) (width, height float64) {
	a.t.Helper()
	found := sizeOfSVG.FindStringSubmatch(a.svgOf(diagram))
	if found == nil {
		a.t.Fatal("the SVG names no size")
	}
	width, _ = strconv.ParseFloat(found[1], 64)
	height, _ = strconv.ParseFloat(found[2], 64)
	return width, height
}

func TestAnAgentGetsAPictureOfADiagram(t *testing.T) {
	s := startWithPainter(t, withIcons(t))
	ada := s.user("ada@example.org")
	id := newWorkspace(ada, "Shop", "")
	red := `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#e11d48"/></svg>`
	writes(ada, id, importedIcons(obj{"red": red}), iconBox("Shop", 0, "acme:red"), iconBox("Žluťoučký кінь", 400, "go"))
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}

	shown := a.paints(obj{"diagram": "/w/" + id})
	if about := shown.About; about.Format != "png" || !strings.HasSuffix(about.FileName, ".png") || about.Scale != 2 || shown.Words != "" {
		t.Errorf("%+v %q", about, shown.Words)
	}
	width, height := a.svgSize("/w/" + id)
	if shown.About.Width != int(width*2+.5) || shown.About.Height != int(height*2+.5) {
		t.Errorf("%+v for a diagram of %v by %v", shown.About, width, height)
	}
	// The card's icon is there, and the letters.
	if on := shown.has(0xe1, 0x1d, 0x48); on < 200 {
		t.Errorf("the icon has %d pixels", on)
	}
	if on := shown.has(0x0a, 0x0a, 0x0a); on < 200 {
		t.Errorf("the letters have %d pixels", on)
	}
	full := a.paints(obj{"diagram": "/w/" + id, "size": "full"})
	if !reflect.DeepEqual(full.About, shown.About) {
		t.Errorf("full it is %+v, and else %+v", full.About, shown.About)
	}
	if words := a.refused("export_diagram", obj{"diagram": "/w/" + id, "format": "png", "size": "huge"}); !strings.Contains(words, `"model" or "full"`) {
		t.Errorf("%q", words)
	}
}

// What a model sees is smaller than what a person wants of a large diagram, and it is told what it cannot read.
func TestAPictureIsAsLargeAsAModelSeesUnlessMoreIsAsked(t *testing.T) {
	s := startWithPainter(t)
	ada := s.user("ada@example.org")
	id := newWorkspace(ada, "Large", "")
	var events []obj
	for i := range 400 {
		box := drawnBox(fmt.Sprintf("Box %d", i), 0)
		box["at"] = obj{"x": i % 20 * 400, "y": i / 20 * 300}
		events = append(events, box)
	}
	writes(ada, id, events...)
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}
	seen := a.paints(obj{"diagram": "/w/" + id})
	patches := (seen.About.Width + 27) / 28 * ((seen.About.Height + 27) / 28)
	if max(seen.About.Width, seen.About.Height) > 2576 || patches > 4784 || patches < 4400 {
		t.Errorf("%+v, %d patches", seen.About, patches)
	}
	for _, said := range []string{"cannot be read", "read_diagram", "boxes or an area", "size full"} {
		if !strings.Contains(seen.Words, said) {
			t.Errorf("it does not say %q: %q", said, seen.Words)
		}
	}
	full := a.paints(obj{"diagram": "/w/" + id, "size": "full"})
	if pixels := full.About.Width * full.About.Height; pixels > 16_010_000 || pixels < 15_900_000 || full.Words != "" {
		t.Errorf("%+v %q", full.About, full.Words)
	}
}

// The painter paints 64 rows at a time and cuts a curve where such a band or the picture ends, which moves the curve's
// smoothed edge by a little. So a part is the whole to the pixel where its bands begin at the same rows, but for the
// curves at its own border: the corner of a line is 16 pixels large.
const (
	bandRows = 64
	curve    = 16
	// Elsewhere, measured on 885 parts: by 46 of 255 at most, on 0.07 % of a part's pixels; all drawn a quarter of a pixel off: by 92 and more, on over 1 %.
	edgeApart = 48
	edgeShare = 1000
)

// A part shows what the whole shows there, where it says it is: also what is left out as it is drawn is none of it.
func TestAPartOfADiagramShowsWhatTheWholeShowsThere(t *testing.T) {
	s := startWithPainter(t, withIcons(t))
	ada := s.user("ada@example.org")
	id := newWorkspace(ada, "Close", "")
	var events []obj
	for i := range 24 {
		box := drawnBox(fmt.Sprintf("Box %d", i), 0)
		box["at"] = obj{"x": i%6*340 - 500, "y": i/6*220 - 300}
		events = append(events, box)
	}
	writes(ada, id, append(events, iconBox("Go", 1600, "go"))...)
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	at := "/w/" + id
	var read struct {
		Boxes []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"boxes"`
	}
	a.does("read_diagram", obj{"diagram": at}, &read)
	ids := map[string]string{}
	for _, box := range read.Boxes {
		ids[box.Name] = box.ID
	}
	for i := range 18 {
		if to := (i*7 + 3) % 24; to != i {
			a.does("add_relationship", obj{"diagram": at, "from": ids[fmt.Sprintf("Box %d", i)], "to": ids[fmt.Sprintf("Box %d", to)], "label": "Asks"}, &obj{})
		}
	}
	whole := a.paints(obj{"diagram": at, "size": "full"})
	if whole.About.Scale != 2 {
		t.Fatalf("the whole is %+v", whole.About)
	}
	// The rows of the canvas at which a band of the whole begins; at twice the size it has half as many of them.
	row := func(band int) float64 { return whole.About.Area.Y + float64(band*bandRows/2) }
	for _, one := range []struct {
		name string
		part obj
		same bool
	}{
		{"an area", obj{"area": obj{"x": -300, "y": row(8), "width": 700, "height": 400}}, true},
		{"one within a card", obj{"area": obj{"x": -480, "y": row(7), "width": 60, "height": 32}}, true},
		{"one between cards", obj{"area": obj{"x": -278, "y": row(6), "width": 110, "height": 192}}, true},
		{"an area between two bands", obj{"area": obj{"x": -300, "y": row(8) + 18, "width": 700, "height": 400}}, false},
		{"a box by its name", obj{"boxes": []string{"box 9"}}, false},
		{"two by their ids", obj{"boxes": []string{ids["Box 0"], ids["Box 8"]}}, false},
		{"the one with an icon", obj{"boxes": []string{"Go"}}, false},
		{"more than all of it", obj{"area": obj{"x": -9000, "y": -9000, "width": 20000, "height": 20000}}, false},
	} {
		one.part["diagram"], one.part["size"] = at, "full"
		got := a.paints(one.part)
		from, off := got.About.Area, whole.About.Area
		if got.About.Scale != 2 || got.About.Diagram != whole.About.Diagram || got.About.Width != int(2*from.Width) || got.About.Height != int(2*from.Height) {
			t.Errorf("%s: %+v of %+v", one.name, got.About, whole.About)
			continue
		}
		left, top := int(2*(from.X-off.X)), int(2*(from.Y-off.Y))
		if one.same != (top%bandRows == 0) {
			t.Errorf("%s begins at row %d of the whole", one.name, top)
		}
		apart, most, inside, within := 0, 0, 0, 0
		for y := range got.About.Height {
			// The title and the key are before and after the diagram, and are none of it.
			for x := range got.About.Width {
				if inRoom(whole.About.Diagram, from.X+float64(x)/2, from.Y+float64(y)/2) {
					continue
				}
				by := apartBy(got.Image.At(x, y), whole.Image.At(left+x, top+y))
				if by == 0 {
					continue
				}
				apart, most = apart+1, max(most, by)
				if !onEdge(whole.Image, left+x, top+y) {
					inside++
				}
				if min(x, y, got.About.Width-1-x, got.About.Height-1-y) >= curve {
					within++
				}
			}
		}
		all := got.About.Width * got.About.Height
		if one.same && within > 0 || inside > 0 || most > edgeApart || apart > all/edgeShare {
			t.Errorf("%s: of %d pixels %d are other ones than in the whole, by %d at most, %d of them on no edge, %d away from its border", one.name, all, apart, most, inside, within)
		}
	}
	// Exactly the box: its border is the picture's.
	box := a.paints(obj{"diagram": at, "area": obj{"x": -500, "y": -300, "width": 220, "height": 120}})
	if about := box.About; about.Area != (area{-500, -300, 220, 120}) || about.Width != 440 || about.Height != 240 {
		t.Errorf("%+v", about)
	}
	canvas := box.Image.At(0, 0)
	for _, edge := range []image.Point{{220, 0}, {220, 239}, {0, 120}, {439, 120}} {
		if box.Image.At(edge.X, edge.Y) == canvas {
			t.Errorf("no border of the box at %v", edge)
		}
	}
}

// apartBy says how far two colours are apart where they are furthest, of 255.
func apartBy(a, b color.Color) int {
	r, g, bl, al := a.RGBA()
	r2, g2, bl2, al2 := b.RGBA()
	most := 0
	for _, one := range [][2]uint32{{r, r2}, {g, g2}, {bl, bl2}, {al, al2}} {
		most = max(most, int(one[0]>>8)-int(one[1]>>8), int(one[1]>>8)-int(one[0]>>8))
	}
	return most
}

// onEdge says whether a pixel has one of another colour beside it.
func onEdge(picture image.Image, x, y int) bool {
	for down := -1; down <= 1; down++ {
		for right := -1; right <= 1; right++ {
			if apartBy(picture.At(x+right, y+down), picture.At(x, y)) > 0 {
				return true
			}
		}
	}
	return false
}

// inRoom says whether a point lies in the room around a diagram, where the whole has its title and its key.
func inRoom(diagram area, x, y float64) bool {
	const room = 24
	return y < diagram.Y+room || y >= diagram.Y+diagram.Height-room || x < diagram.X+room || x >= diagram.X+diagram.Width-room
}

// Of a large diagram a part is large enough to read, and what cannot be shown is said in words, as the core says it.
func TestAPartOfALargeDiagramIsReadAndOtherAsksAreRefused(t *testing.T) {
	s := startWithPainter(t)
	ada := s.user("ada@example.org")
	id := newWorkspace(ada, "Large", "")
	var events []obj
	for i := range 400 {
		box := drawnBox(fmt.Sprintf("Box %d", i), 0)
		box["at"] = obj{"x": i % 20 * 400, "y": i / 20 * 300}
		events = append(events, box)
	}
	writes(ada, id, events...)
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}
	at := "/w/" + id
	one, other := a.paints(obj{"diagram": at, "boxes": []string{"Box 210"}}), a.paints(obj{"diagram": at, "boxes": []string{"Box 211"}})
	if one.About.Scale != 2 || one.Words != "" || one.About.Area != (area{10*400 - 48, 10*300 - 48, 316, 216}) {
		t.Errorf("%+v %q", one.About, one.Words)
	}
	if other.About.Area.X != one.About.Area.X+400 || reflect.DeepEqual(one.Image, other.Image) {
		t.Errorf("two boxes are the same picture: %+v", other.About)
	}
	for words, part := range map[string]obj{
		"boxes on this view fit":       {"boxes": []string{"ox 39"}},
		`No box on this view fits "Q"`: {"boxes": []string{"Q"}},
		"either boxes or an area":      {"boxes": []string{"Box 1"}, "area": obj{"x": 0, "y": 0, "width": 9, "height": 9}},
		"outside of the diagram":       {"area": obj{"x": 90000, "y": 0, "width": 9, "height": 9}},
		"area.width":                   {"area": obj{"x": 0, "y": 0, "width": 0, "height": 9}},
	} {
		part["diagram"], part["format"] = at, "png"
		if said := a.refused("export_diagram", part); !strings.Contains(said, words) {
			t.Errorf("%v: %q", part, said)
		}
	}
}

// A picture that is there already is none for who may not see the diagram, and none of a diagram that changed.
func TestAPictureIsOfWhatTheDiagramHasNowAndForWhoMaySeeIt(t *testing.T) {
	s := startWithPainter(t)
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	id := shop(ada)
	address := s.listen()
	hers, his := agentOf{t, address, makeToken(ada, "Laptop").Token}, agentOf{t, address, makeToken(ben, "Laptop").Token}
	args := func() obj { return obj{"diagram": "/w/" + id, "format": "png"} }
	first := hers.paints(args())

	none := his.refused("export_diagram", obj{"diagram": "/w/00000000-0000-4000-8000-000000000000", "format": "png"})
	if words := his.refused("export_diagram", args()); words != none {
		t.Errorf("before: %q, none: %q", words, none)
	}
	ada.post("/api/workspaces/"+id+"/members", obj{"email": "ben@example.org", "role": "viewer"}).is(http.StatusCreated)
	if again := his.paints(args()); !reflect.DeepEqual(again.About, first.About) {
		t.Errorf("%+v, not %+v", again.About, first.About)
	}
	var me struct {
		ID string `json:"id"`
	}
	ben.get("/api/me").into(&me)
	ada.delete("/api/workspaces/" + id + "/members/" + me.ID).is(http.StatusNoContent)
	if words := his.refused("export_diagram", args()); words != none {
		t.Errorf("out again: %q", words)
	}

	writes(ada, id, drawnBox("Far away", 2000))
	if now := hers.paints(args()); now.About.Width <= first.About.Width {
		t.Errorf("it is still %d wide, as %d", now.About.Width, first.About.Width)
	}
}

// Many ask at once, most of them more than once and some for the same: each gets theirs, and the server answers the others.
func TestManyPicturesAtOnceAreAllPainted(t *testing.T) {
	s := startWithPainter(t)
	address := s.listen()
	ada, ben := s.user("ada@example.org"), s.user("ben@example.org")
	tokens := []string{makeToken(ada, "Laptop").Token, makeToken(ben, "Laptop").Token}
	var answers []<-chan func(*testing.T) mcpAnswer
	for i := range 8 {
		for who, c := range []*client{ada, ben} {
			id := newWorkspace(c, fmt.Sprintf("Many %d", i), "")
			writes(c, id, drawnBox("Shop", 0), drawnBox("Billing", 400+i*100))
			for range 2 {
				answers = append(answers, later(address, tokens[who], callTool("export_diagram", encode(t, obj{"diagram": "/w/" + id, "format": "png"}))))
			}
		}
	}
	ada.get("/api/me").is(http.StatusOK)
	var widths [2]int
	for i, answer := range answers {
		// Asked twice each, those of the two people in turn: each is wider than the last of theirs.
		got, who := pictureOf(t, (<-answer)(t).body).About.Width, i/2%2
		if i%2 == 0 && got <= widths[who] || i%2 == 1 && got != widths[who] {
			t.Errorf("the %d. is %d wide, the one before %d", i, got, widths[who])
		}
		widths[who] = got
	}
}

// Two pictures in one request, as the revisions of 2025 allow, are two answers in their order.
func TestTwoPicturesInOneRequest(t *testing.T) {
	s := startWithPainter(t)
	ada := s.user("ada@example.org")
	a := agentOf{t, s.listen(), makeToken(ada, "Laptop").Token}
	var calls []string
	for i, x := range []int{400, 1200} {
		id := newWorkspace(ada, fmt.Sprintf("Both %d", x), "")
		writes(ada, id, drawnBox("Shop", 0), drawnBox("Billing", x))
		calls = append(calls, strings.Replace(callTool("export_diagram", encode(t, obj{"diagram": "/w/" + id, "format": "png"})), `"id":1`, fmt.Sprintf(`"id":%d`, i), 1))
	}
	answer := postMCP(t, a.address, a.token, nil, "["+calls[0]+","+ping+","+calls[1]+"]")
	var answers []json.RawMessage
	if err := json.Unmarshal([]byte(answer.body), &answers); err != nil || len(answers) != 3 {
		t.Fatalf("%v: %.300s", err, answer.body)
	}
	first, last := pictureOf(t, string(answers[0])), pictureOf(t, string(answers[2]))
	if last.About.Width <= first.About.Width {
		t.Errorf("%d, then %d wide", first.About.Width, last.About.Width)
	}
}

// Nobody waits any more: nothing is read or painted for them, and the turn is the next one's.
func TestWhoHangsUpGetsNoPicturePainted(t *testing.T) {
	s := startWithPainter(t)
	ada := s.user("ada@example.org")
	id, token := shop(ada), makeToken(ada, "Laptop").Token
	address := s.listen()
	ctx := context.Background()
	tx, err := s.database().Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, "LOCK TABLE workspace_log IN ACCESS EXCLUSIVE MODE"); err != nil {
		t.Fatal(err)
	}
	looks := s.database()
	await := func(calls int, what string) {
		t.Helper()
		for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(10 * time.Millisecond) {
			var now int
			if err := looks.QueryRow(ctx, "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'").Scan(&now); err != nil {
				t.Fatal(err)
			}
			if now == calls {
				return
			}
			if time.Now().After(deadline) {
				t.Fatalf("%s: %d calls read", what, now)
			}
		}
	}
	body := callTool("export_diagram", encode(t, obj{"diagram": "/w/" + id, "format": "png"}))
	conn, err := net.Dial("tcp", strings.TrimPrefix(address, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	fmt.Fprintf(conn, "POST /mcp HTTP/1.1\r\nHost: drillgram\r\nAuthorization: Bearer %s\r\nAccept: application/json, text/event-stream\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n%s", token, len(body), body)
	await(1, "it did not begin")
	_ = conn.Close()
	await(0, "it went on")
}

// The painter has no font of a machine: it draws arrows and the usual signs with its own, and a frame for the others, which it
// names. A picture is made all the same.
func TestAPictureHasTheSignsNoFontOfTheCoreDraws(t *testing.T) {
	s := startWithPainter(t)
	ada := s.user("ada@example.org")
	a := agentOf{t, s.listen(), makeChangingToken(ada, "Laptop").Token}
	at := "/w/" + shop(ada)
	a.does("add_box", obj{"diagram": at, "name": "Pays → bank", "kind": "container", "description": "Within ≤ 3 days ✓ then ⇒ Ωμέγα ✅"}, &struct{}{})
	if shown := a.paints(obj{"diagram": at}); shown.Words != "" || shown.About.Without != nil {
		t.Errorf("%q %q", shown.Words, shown.About.Without)
	}
	a.does("add_box", obj{"diagram": at, "name": "Ships 🚀", "kind": "container", "description": "注文を受け付けて発送します。 " + strings.Repeat("注文を受け付けて発送します。", 6)}, &struct{}{})
	shown := a.paints(obj{"diagram": at})
	if !slices.Contains(shown.About.Without, "🚀") || !slices.Contains(shown.About.Without, "注") || slices.Contains(shown.About.Without, "→") {
		t.Errorf("%q", shown.About.Without)
	}
	if !strings.Contains(shown.Words, "🚀") || !strings.Contains(shown.Words, "read_diagram") {
		t.Errorf("%q", shown.Words)
	}
	// Asked again it is the one that is kept, and says the same.
	if again := a.paints(obj{"diagram": at}); again.Words != shown.Words {
		t.Errorf("%q", again.Words)
	}
}
