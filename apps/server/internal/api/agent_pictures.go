package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/gofiber/fiber/v3"

	"github.com/mafigit/drillgram/apps/server/internal/core"
	"github.com/mafigit/drillgram/apps/server/internal/paint"
	"github.com/mafigit/drillgram/apps/server/internal/store"
)

// A PNG for an agent without a tab (J201): the core writes the diagram as SVG, as for any call, and the painter
// makes the picture (internal/paint), which takes none of the core's turns.

// picture is what export_diagram answers as png: fields as the tab answers them, and the picture's size.
type picture struct {
	FileName string `json:"file_name"`
	Format   string `json:"format"`
	Width    uint32 `json:"width"`
	Height   uint32 `json:"height"`
	// Scale is how large the diagram is drawn: 1 is its size in the app at 100 %.
	Scale float64 `json:"scale"`
	// Area is what of the diagram is shown and Diagram what all of it takes, in the pixels its boxes stand in: the core says them.
	Area    json.RawMessage `json:"area"`
	Diagram json.RawMessage `json:"diagram_area"`
	Note    string          `json:"note,omitempty"`
	// Without are the signs a frame stands for.
	Without []string `json:"signs_without_a_font,omitempty"`

	base64 [][]byte
	words  string
	sent   func()
}

// readable is the least scale at which the small texts of a card, 12 pixels high at 1, are still read.
const readable = 0.6

// pictureOf paints the view a diagram names. Whether its person may see that is asked before anything else,
// each time, also where the picture is there already.
func (s *server) pictureOf(c fiber.Ctx, user store.User, token store.AccessToken, where diagram, asked wanted) (any, error) {
	ctx, cancel := whileThere(c)
	defer cancel()
	workspace, err := s.store.Workspace(ctx, user.ID, where.workspace)
	if errors.Is(err, store.ErrNotFound) {
		return nil, notThere
	}
	if err != nil {
		return nil, err
	}
	made, err := s.painter.Picture(ctx, paint.Order{
		Key:    paint.Key{Workspace: workspace.ID, Head: workspace.Head, Name: workspace.Name, View: where.view, Part: string(asked.part), Full: asked.full},
		Person: user.ID,
		Draw: func(ctx context.Context, canvas *paint.Canvas) (json.RawMessage, error) {
			var head int64
			call := s.callOf(user, token, workspace, where, "export_diagram", asked.drawing(), &head)
			call.Text, call.Widths = canvas.Take, widthsHere
			answer, err := s.core.Run(ctx, call)
			if errors.Is(err, paint.ErrNoRoom) {
				return nil, err
			}
			return answer.Value, s.toldOf(ctx, workspace.ID, "export_diagram", answer, err)
		},
	})
	if err != nil {
		return nil, s.toldOfPicture(err)
	}
	answer := picture{base64: made.Base64, sent: func() { made.Drop(user.ID) }, Width: made.Size.Width, Height: made.Size.Height, Scale: math.Round(made.Size.Scale*1000) / 1000}
	if err := json.Unmarshal(made.About, &answer); err != nil {
		made.Drop(user.ID)
		return nil, err
	}
	answer.Format = "png"
	answer.FileName = strings.TrimSuffix(answer.FileName, ".svg") + ".png"
	var words []string
	if len(made.Without) > 0 {
		answer.Without = made.Without
		words = append(words, "The server has no font for these signs, and shows a frame in their place: "+strings.Join(made.Without, " ")+". The app shows them, and read_diagram has every text.")
	}
	if made.Size.Scale < readable && !asked.full {
		words = append(words, fmt.Sprintf("Drawn at %.0f %% of its size, as large as a model sees a picture: small texts in it cannot be read. "+
			"To read them, export a part of it, with boxes or an area, or take them from read_diagram; for a person, ask for size full.", made.Size.Scale*100))
	}
	answer.words = strings.Join(words, " ")
	return answer, nil
}

// widthsHere says how wide the painter draws what no font of the core has, so that the lines are laid out as they are painted.
func widthsHere(_ context.Context, runs []core.Run) ([]float64, error) {
	asked := make([]paint.Run, len(runs))
	for n, run := range runs {
		asked[n] = paint.Run{Mono: run.Mono, Weight: run.Weight, Text: run.Text}
	}
	widths, err := paint.Widths(asked)
	for n := range widths {
		widths[n] *= runs[n].Size
	}
	return widths, err
}

const asSVG = " Export it as SVG instead, or open a view with fewer boxes. "

func (s *server) toldOfPicture(err error) error {
	switch {
	case errors.Is(err, paint.ErrBusy):
		return refusal(fmt.Sprintf("The server is painting the pictures of other calls, and this one did not get its turn within %.0f seconds. Try again in a moment, or export it as SVG.", s.cfg.AgentWork.PictureWait.Seconds()))
	case errors.Is(err, paint.ErrNotFetched):
		return refusal("Earlier pictures of yours are still on their way: they are finished, and nobody has fetched them. Take their answers first, then ask for this one again.")
	case errors.Is(err, paint.ErrTooLong):
		return refusal("Painting this picture took too long, so it was stopped." + asSVG + inTheBrowser)
	case errors.Is(err, paint.ErrNoRoom):
		return refusal("The server has no room to paint this picture." + asSVG + inTheBrowser)
	case errors.Is(err, paint.ErrTooLarge):
		return refusal("This picture is too large as a PNG. Leave out size full, or export it as SVG.")
	case errors.Is(err, paint.ErrNoModule):
		return refusal("This server was built without what paints a PNG. Export it as SVG instead. " + inTheBrowser)
	}
	return err
}

// wanted is what of a diagram is to be painted, and how large.
type wanted struct {
	full bool
	// part are the arguments that say so, with their keys in order; "{}" for all of it. What they mean is the core's to say.
	part json.RawMessage
}

// wantedOf reads it from the arguments of export_diagram.
func wantedOf(tool string, args json.RawMessage) (asked wanted, err error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(args, &fields); err != nil {
		return wanted{}, err
	}
	size := "model"
	if said, is := fields["size"]; is && (json.Unmarshal(said, &size) != nil || !slices.Contains([]string{"model", "full"}, size)) {
		return wanted{}, wrongArguments(tool, `size is "model" or "full".`)
	}
	delete(fields, "size")
	delete(fields, "format")
	asked.full = size == "full"
	asked.part, err = json.Marshal(fields)
	return asked, err
}

// drawing are the arguments the core draws it with.
func (w wanted) drawing() json.RawMessage {
	var fields map[string]json.RawMessage
	_ = json.Unmarshal(w.part, &fields)
	fields["format"] = json.RawMessage(`"svg"`)
	args, _ := json.Marshal(fields)
	return args
}

func formatOf(args json.RawMessage) string {
	var said struct {
		Format string `json:"format"`
	}
	_ = json.Unmarshal(args, &said) // The core says what is wrong with them.
	return said.Format
}

// lookEvery is how often it is looked whether a caller is still there.
const lookEvery = 250 * time.Millisecond

// whileThere is a context that ends when the caller goes. fasthttp tells nobody of that: it finds out as it answers.
func whileThere(c fiber.Ctx) (context.Context, context.CancelFunc) {
	ctx, cancel := context.WithCancel(c.Context())
	conn, is := c.RequestCtx().Conn().(syscall.Conn)
	if !is {
		return ctx, cancel
	}
	raw, err := conn.SyscallConn()
	if err != nil {
		return ctx, cancel
	}
	go func() {
		ticker := time.NewTicker(lookEvery)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if hungUp(raw) {
					cancel()
					return
				}
			}
		}
	}()
	return ctx, cancel
}

// hungUp says whether the other side of a connection closed it. What it sent meanwhile stays to be read.
func hungUp(conn syscall.RawConn) (gone bool) {
	_ = conn.Read(func(fd uintptr) bool {
		var next [1]byte
		n, _, err := syscall.Recvfrom(int(fd), next[:], syscall.MSG_PEEK|syscall.MSG_DONTWAIT)
		gone = n == 0 && err == nil || errors.Is(err, syscall.ECONNRESET)
		return true // Do not wait for more.
	})
	return gone
}

// takenWithin is how long a caller may take to fetch an answer in parts: its pictures are counted until then.
const takenWithin = time.Minute

// sendParts sends an answer in its parts, none of which is copied into one.
func sendParts(c fiber.Ctx, parts [][]byte, sent func()) error {
	length := 0
	for _, part := range parts {
		length += len(part)
	}
	conn := c.RequestCtx().Conn()
	_ = conn.SetWriteDeadline(time.Now().Add(takenWithin))
	return c.SendStream(&inParts{Buffers: parts, done: func() {
		_ = conn.SetWriteDeadline(time.Time{})
		sent()
	}}, length)
}

type inParts struct {
	net.Buffers
	done func()
}

func (p *inParts) Close() error {
	if p.done != nil {
		p.done()
		p.done = nil
	}
	return nil
}
