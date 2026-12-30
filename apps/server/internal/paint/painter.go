// Package paint makes a PNG of a diagram for an agent without a tab (J201): the core's SVG is painted by a
// WebAssembly module (packages/paint) in wazero, a band at a time, and the PNG is written while the bands come. No
// whole picture is ever in memory, and all pictures together are held to a budget (room.go).
package paint

import (
	"bytes"
	"context"
	"embed"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
	"github.com/tetratelabs/wazero/experimental"

	"github.com/mafigit/drillgram/apps/server/internal/linear"
)

// built holds the module once it is built, and else a file that says so: Go takes in a folder that has a file, so the
// server compiles without the module.
//
//go:embed module
var built embed.FS

func module() []byte {
	module, err := built.ReadFile("module/drillgram_paint.wasm")
	if err != nil {
		return nil
	}
	return module
}

// Limits is what the pictures are held to.
type Limits struct {
	// Bytes is the memory all of them may take together, and so the most one may.
	Bytes int64
	// Wait is how long a picture waits to begin, and again to be painted; Timeout how long the painting may take.
	Wait    time.Duration
	Timeout time.Duration
	// Kept is how much of finished pictures is kept for whoever asks again.
	Kept int64
}

// mostPNG is how large a PNG may be. The largest of a diagram of 2,000 boxes has some 5 MB; an icon that is
// all noise, drawn large, could have fifty.
const mostPNG = 16 << 20

var (
	// ErrBusy: there was no room beside the pictures of others all the time.
	ErrBusy = errors.New("others are being painted")
	// ErrNotFetched: the person had as many finished pictures as one may, and fetched none of them.
	ErrNotFetched = errors.New("earlier pictures are not fetched yet")
	// ErrTooLong: the painting took longer than it may.
	ErrTooLong = errors.New("the painting took too long")
	// ErrNoRoom: it needs more memory than there is for it.
	ErrNoRoom = errors.New("there is no room to paint it")
	// ErrTooLarge: its PNG would be too large to send.
	ErrTooLarge = errors.New("the PNG is too large")
	// ErrNoModule: this server was built without the painter.
	ErrNoModule = errors.New("this server was built without the painter (packages/paint/bin/build)")
)

// Painter makes pictures.
type Painter struct {
	limits Limits
	room   *room
	shelf  shelf
}

func New(limits Limits) *Painter {
	// Half the processors: compiled WebAssembly gives none back before it asks something, and there are others to answer.
	atOnce := max(1, runtime.GOMAXPROCS(0)/2)
	return &Painter{
		limits: limits,
		room:   &room{bytes: limits.Bytes, atOnce: atOnce, wait: limits.Wait},
		shelf:  shelf{most: limits.Kept, under: map[Key]*making{}, kept: map[Key]*Picture{}},
	}
}

// engine compiles the module once for the whole program, when it is first needed.
var engine struct {
	mu     sync.Mutex
	run    wazero.Runtime
	module wazero.CompiledModule
}

func compiled() (wazero.Runtime, wazero.CompiledModule, error) {
	engine.mu.Lock()
	defer engine.mu.Unlock()
	if engine.module != nil {
		return engine.run, engine.module, nil
	}
	code := module()
	if len(code) == 0 {
		return nil, nil, ErrNoModule
	}
	// Not the caller's context: what is compiled is for everybody. The runtime is not told to end a call with its context,
	// which makes it four times as slow: the module asks (on), and is stopped then.
	ctx := context.Background()
	run := wazero.NewRuntime(ctx)
	words := []api.ValueType{api.ValueTypeI32, api.ValueTypeI32}
	host := run.NewHostModuleBuilder("host").
		NewFunctionBuilder().WithGoModuleFunction(api.GoModuleFunc(func(ctx context.Context, m api.Module, at []uint64) {
		of(ctx).band(ctx, m, uint32(at[0]), uint32(at[1]))
	}), words, nil).Export("band").
		NewFunctionBuilder().WithGoModuleFunction(api.GoModuleFunc(func(ctx context.Context, m api.Module, at []uint64) {
		signs, _ := m.Memory().Read(uint32(at[0]), uint32(at[1]))
		of(ctx).without = strings.Split(string(signs), "\n")
	}), words, nil).Export("without").
		NewFunctionBuilder().WithGoModuleFunction(api.GoModuleFunc(func(ctx context.Context, _ api.Module, _ []uint64) {
		goOn(ctx)
	}), nil, nil).Export("on").
		NewFunctionBuilder().WithGoModuleFunction(api.GoModuleFunc(func(_ context.Context, m api.Module, at []uint64) {
		why, _ := m.Memory().Read(uint32(at[0]), uint32(at[1]))
		panic(errors.New(string(why)))
	}), words, nil).Export("broke")
	_, err := host.Instantiate(ctx)
	var made wazero.CompiledModule
	if err == nil {
		made, err = run.CompileModule(ctx, code)
	}
	if err != nil {
		return nil, nil, errors.Join(err, run.Close(ctx))
	}
	engine.run, engine.module = run, made
	return run, made, nil
}

// Prepare compiles the module now and not at the first picture, for a test whose client does not wait that long.
func Prepare() error {
	_, _, err := compiled()
	return err
}

// goOn ends the module's call where nobody waits for it any more, or it had its time: wazero makes an error of it.
func goOn(ctx context.Context) {
	if err := ctx.Err(); err != nil {
		panic(err)
	}
}

type canvasKey struct{}

func of(ctx context.Context) *pngWriter { return ctx.Value(canvasKey{}).(*pngWriter) }

// Run is a part of a text: its family (whether the one of code), its weight, and what it says.
type Run struct {
	Mono   bool
	Weight uint16
	Text   string
}

// mostWidths is the memory measuring may take: the module's own, which is less than half of it, and the texts.
const mostWidths = 8 << 20

// Widths says how wide texts are drawn here, as shares of their font's size. It takes a few milliseconds, and the memory
// of a small picture for so long, which is not counted: whoever asks has one of the core's turns, which are few.
func Widths(runs []Run) ([]float64, error) {
	run, code, err := compiled()
	if err != nil {
		return nil, err
	}
	memory, err := linear.Reserve(mostWidths, func(int64) bool { return true })
	if err != nil {
		return nil, err
	}
	ctx := context.Background()
	c := Canvas{memory: memory}
	defer c.close()
	if c.module, err = run.InstantiateModule(experimental.WithMemoryAllocator(ctx, memory), code, wazero.NewModuleConfig().WithName("")); err != nil {
		return nil, c.why(err)
	}
	var asked []byte
	for _, run := range runs {
		mono := byte(0)
		if run.Mono {
			mono = 1
		}
		asked = binary.LittleEndian.AppendUint16(append(asked, mono), run.Weight)
		asked = append(binary.LittleEndian.AppendUint32(asked, uint32(len(run.Text))), run.Text...)
	}
	at, err := c.module.ExportedFunction("room").Call(ctx, uint64(len(asked)))
	if err != nil {
		return nil, c.why(err)
	}
	c.module.Memory().Write(uint32(at[0]), asked)
	where, err := c.module.ExportedFunction("widths").Call(ctx, at[0], uint64(len(asked)))
	if err != nil {
		return nil, c.why(err)
	}
	said, ok := c.module.Memory().Read(uint32(where[0]), uint32(4*len(runs)))
	if !ok || where[0] == 0 {
		return nil, errors.New("the painter measured nothing")
	}
	widths := make([]float64, len(runs))
	for n := range widths {
		widths[n] = float64(math.Float32frombits(binary.LittleEndian.Uint32(said[4*n:])))
	}
	return widths, nil
}

// band takes the next rows of a picture.
func (w *pngWriter) band(ctx context.Context, m api.Module, at, length uint32) {
	goOn(ctx)
	pixels, ok := m.Memory().Read(at, length)
	if !ok {
		panic(errors.New("the painter names a place outside of its memory"))
	}
	if w.rows(pixels); w.tooLarge {
		panic(ErrTooLarge)
	}
}

// Canvas is where a picture's SVG goes, and what it is painted on: an instance of the module with a memory of its own.
type Canvas struct {
	place  *place
	module api.Module
	memory *linear.Memory
	at     uint64
	length int
	tags   int
	size   Size
	full   bool
	// without are the signs no font of the painter has.
	without []string
}

// Take takes the SVG as JSON writes it between its quotes. It is written where the painter reads it, and stands nowhere
// else: whoever has it may forget it then.
func (c *Canvas) Take(escaped []byte) (err error) {
	run, code, err := compiled()
	if err != nil {
		return err
	}
	if c.memory, err = linear.Reserve(int(c.place.room.bytes), c.place.may); err != nil {
		return err
	}
	// Not the caller's context: close ends it.
	ctx := context.Background()
	c.module, err = run.InstantiateModule(experimental.WithMemoryAllocator(ctx, c.memory), code, wazero.NewModuleConfig().WithName(""))
	if err != nil {
		return c.why(err)
	}
	c.length = 0
	if err := unescape(escaped, func(part []byte) { c.length += len(part) }); err != nil {
		return err
	}
	at, err := c.module.ExportedFunction("room").Call(ctx, uint64(c.length))
	if err != nil {
		return c.why(err)
	}
	c.at = at[0]
	to, ok := c.module.Memory().Read(uint32(c.at), uint32(c.length))
	if !ok {
		return errors.New("the painter gave no room")
	}
	svg := to
	_ = unescape(escaped, func(part []byte) { to = to[copy(to, part):] })
	c.tags = bytes.Count(svg, []byte{'<'})
	width, height, err := sizeOf(svg)
	c.size = Fit(width, height, c.full)
	return err
}

// bandRows is how many rows are painted at a time: more take more memory, and fewer or more no less time.
const bandRows = 64

// needs is the memory a picture takes, measured (2026-12-30) and rounded up: the module's own, the SVG, what is
// read of each of its elements, and a band. One that needs more after all asks for it as it goes (place.may).
func (c *Canvas) needs() int64 {
	return 5<<19 + int64(c.length) + 400*int64(c.tags) + 4*bandRows*int64(c.size.Width)
}

func (c *Canvas) paint(ctx context.Context) (pieces, error) {
	png := newPNG(c.size.Width, c.size.Height, mostPNG)
	defer png.free()
	said, err := c.module.ExportedFunction("paint").Call(context.WithValue(ctx, canvasKey{}, png),
		c.at, uint64(c.length), uint64(c.size.Width), uint64(c.size.Height), bandRows)
	switch {
	case png.tooLarge:
		return nil, ErrTooLarge
	case err != nil && ctx.Err() != nil:
		return nil, ctx.Err()
	case err != nil:
		return nil, c.why(err)
	case said[0] == 0:
		return nil, errors.New("the painter cannot read the core's SVG")
	}
	c.without = png.without
	return png.end(), nil
}

// why says of what broke in it whether that was for want of room.
func (c *Canvas) why(broke error) error {
	if c.memory.Full {
		return fmt.Errorf("%w: %w", ErrNoRoom, broke)
	}
	return fmt.Errorf("the painter: %w", broke)
}

// close gives its memory back, however often it is called.
func (c *Canvas) close() {
	if c.module != nil {
		_ = c.module.Close(context.Background())
	}
	if c.memory != nil {
		c.memory.Free()
	}
}

// Order is a picture somebody wants.
type Order struct {
	// Key says which. Whoever orders one with the same key gets the same.
	Key Key
	// Person is who it is for: those of one do not stand in the way of the others'.
	Person string
	// Draw gives the canvas its SVG, and says what else is to be known of the picture. It runs once it is the
	// picture's turn, and may outlive the caller where others want the same.
	Draw func(ctx context.Context, canvas *Canvas) (about json.RawMessage, err error)
}

// Picture gives a picture. It is counted until it is dropped: whoever gets one drops it for the order's person once it is sent.
func (p *Painter) Picture(ctx context.Context, order Order) (*Picture, error) {
	return p.shelf.get(ctx, order.Person, order.Key, func(ctx context.Context) (*Picture, error) { return p.make(ctx, order) })
}

func (p *Painter) make(ctx context.Context, order Order) (*Picture, error) {
	if _, _, err := compiled(); err != nil {
		return nil, err
	}
	place, err := p.room.begin(ctx, order.Person)
	if err != nil {
		return nil, err
	}
	defer place.leave()
	canvas := &Canvas{place: place, full: order.Key.Full}
	defer canvas.close()
	about, err := order.Draw(ctx, canvas)
	if err != nil {
		return nil, err
	}
	if canvas.length == 0 {
		return nil, errors.New("nothing was drawn on the canvas")
	}
	if err := place.paint(ctx, canvas.needs()); err != nil {
		return nil, err
	}
	timed, cancel := context.WithTimeout(ctx, p.limits.Timeout)
	defer cancel()
	text, err := canvas.paint(timed)
	if err != nil {
		if ctx.Err() == nil && errors.Is(err, context.DeadlineExceeded) {
			return nil, ErrTooLong
		}
		return nil, err
	}
	picture := &Picture{Base64: text, Size: canvas.size, Without: canvas.without, About: about, room: p.room}
	for _, piece := range text {
		picture.bytes += int64(cap(piece))
	}
	return picture, nil
}

// unescape gives what stands between the quotes of a string in JSON, part by part.
func unescape(escaped []byte, give func([]byte)) error {
	signs := map[byte]string{'"': `"`, '\\': `\`, '/': "/", 'n': "\n", 't': "\t", 'r': "\r", 'b': "\b", 'f': "\f"}
	broken := errors.New("a string of the core's that is no JSON")
	for {
		at := bytes.IndexByte(escaped, '\\')
		if at < 0 {
			give(escaped)
			return nil
		}
		give(escaped[:at])
		if len(escaped) < at+2 {
			return broken
		}
		kind := escaped[at+1]
		escaped = escaped[at+2:]
		if kind != 'u' {
			sign, known := signs[kind]
			if !known {
				return broken
			}
			give([]byte(sign))
			continue
		}
		if len(escaped) < 4 {
			return broken
		}
		// The core writes only control characters so.
		code, err := strconv.ParseUint(string(escaped[:4]), 16, 16)
		if err != nil {
			return broken
		}
		give(utf8.AppendRune(nil, rune(code)))
		escaped = escaped[4:]
	}
}
