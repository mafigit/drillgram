package paint_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/mafigit/drillgram/apps/server/internal/paint"
)

func limits() paint.Limits {
	return paint.Limits{Bytes: 64 << 20, Wait: 5 * time.Second, Timeout: 60 * time.Second}
}

// drawn is an order of a picture with that many cards, of a width and a height.
func drawn(name string, width, height, cards int) paint.Order {
	return ordered(name, func() string {
		var svg strings.Builder
		fmt.Fprintf(&svg, `<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">`, width, height, width, height)
		for i := range cards {
			x, y := i*97%width, i*61%height
			fmt.Fprintf(&svg, `<g><rect x="%d" y="%d" width="90" height="50" rx="8" fill="#bfdbfe" stroke="#0a0a0a"/><text x="%d" y="%d" font-family="'Geist Static'" font-size="12" fill="#0a0a0a">Card %d &amp; more</text></g>`+"\n", x, y, x+5, y+25, i)
		}
		return svg.String() + "</svg>"
	})
}

func ordered(name string, svg func() string) paint.Order {
	return paint.Order{Key: paint.Key{View: name}, Person: name, Draw: func(_ context.Context, canvas *paint.Canvas) (json.RawMessage, error) {
		said, err := json.Marshal(svg())
		if err != nil {
			return nil, err
		}
		return json.RawMessage(`{"file_name":"a.svg"}`), canvas.Take(said[1 : len(said)-1])
	}}
}

func prepared(t *testing.T) {
	t.Helper()
	if err := paint.Prepare(); err != nil {
		t.Fatal(err, ": packages/paint/bin/build makes it")
	}
}

func TestAPictureIsAPNGOfItsSize(t *testing.T) {
	prepared(t)
	got, err := paint.New(limits()).Picture(t.Context(), drawn("a", 300, 200, 10))
	if err != nil {
		t.Fatal(err)
	}
	defer got.Drop("a")
	data, err := base64.StdEncoding.DecodeString(string(bytes.Join(got.Base64, nil)))
	if err != nil {
		t.Fatal(err)
	}
	image, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	if size := image.Bounds().Size(); size.X != 600 || size.Y != 400 || got.Size.Scale != 2 || string(got.About) != `{"file_name":"a.svg"}` {
		t.Errorf("%v, %+v, %s", size, got.Size, got.About)
	}
	if r, g, b, _ := image.At(20, 60).RGBA(); r>>8 != 0xbf || g>>8 != 0xdb || b>>8 != 0xfe {
		t.Errorf("the first card is %x %x %x", r>>8, g>>8, b>>8)
	}
	if r, _, _, _ := image.At(599, 399).RGBA(); r>>8 != 255 && r>>8 != 0xbf {
		t.Errorf("the last pixel is %x", r>>8)
	}
}

func TestWhatCannotBePaintedIsAnErrorAndNothingBreaks(t *testing.T) {
	prepared(t)
	painter := paint.New(limits())
	for name, svg := range map[string]string{
		"no SVG":     "<html/>",
		"no size":    `<svg xmlns="http://www.w3.org/2000/svg">`,
		"broken":     `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><g>`,
		"no picture": "",
	} {
		if got, err := painter.Picture(t.Context(), ordered(name, func() string { return svg })); err == nil {
			t.Errorf("%s: %+v", name, got.Size)
		}
	}
	gone := errors.New("the core is gone")
	order := paint.Order{Key: paint.Key{View: "gone"}, Draw: func(context.Context, *paint.Canvas) (json.RawMessage, error) { return nil, gone }}
	if _, err := painter.Picture(t.Context(), order); !errors.Is(err, gone) {
		t.Error(err)
	}
	if _, err := painter.Picture(t.Context(), drawn("after", 300, 200, 10)); err != nil {
		t.Error(err)
	}
}

// It ends in the middle, and not once it is done.
func TestAPictureIsStoppedInItsTimeAndWhenItsCallerGoes(t *testing.T) {
	prepared(t)
	slow := func(name string) paint.Order { return drawn(name, 4000, 4000, 25_000) }
	began := time.Now()
	whole, err := paint.New(limits()).Picture(t.Context(), slow("whole"))
	if err != nil {
		t.Fatal(err)
	}
	whole.Drop("whole")
	takes := time.Since(began)

	short := limits()
	short.Timeout = takes / 20
	if _, err := paint.New(short).Picture(t.Context(), slow("short")); !errors.Is(err, paint.ErrTooLong) {
		t.Errorf("%v", err)
	}

	painter := paint.New(limits())
	ctx, leave := context.WithCancel(t.Context())
	defer leave()
	order := slow("left")
	draw, ended := order.Draw, make(chan struct{})
	order.Draw = func(ctx context.Context, canvas *paint.Canvas) (json.RawMessage, error) {
		about, err := draw(ctx, canvas)
		go func() { time.Sleep(takes / 20); leave() }()
		context.AfterFunc(ctx, func() { close(ended) })
		return about, err
	}
	if _, err := painter.Picture(ctx, order); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	<-ended
	// Its room is there again, which one that needs most of all there is shows.
	next, err := painter.Picture(t.Context(), slow("next"))
	if err != nil {
		t.Fatal(err)
	}
	next.Drop("next")
}

// One that wants more than all pictures may take is refused, and the server lives on.
func TestAPictureThatNeedsMoreThanThereIsIsRefused(t *testing.T) {
	prepared(t)
	small := limits()
	small.Bytes = 6 << 20
	painter := paint.New(small)
	if _, err := painter.Picture(t.Context(), drawn("large", 4000, 4000, 20_000)); !errors.Is(err, paint.ErrNoRoom) {
		t.Errorf("%v", err)
	}
	if _, err := painter.Picture(t.Context(), drawn("small", 300, 200, 10)); err != nil {
		t.Error(err)
	}
}

func TestHowLargeAPictureIs(t *testing.T) {
	for _, one := range []struct {
		width, height float64
		full          bool
		w, h          uint32
	}{
		{300, 200, false, 600, 400},
		{300, 200, true, 600, 400},
		{8000, 100, false, 2576, 32},
		{20000, 100, true, 16000, 80},
		{4000, 4000, true, 4000, 4000},
		{100000, 1, false, 2576, 1},
	} {
		if got := paint.Fit(one.width, one.height, one.full); got.Width != one.w || got.Height != one.h {
			t.Errorf("%v by %v, full %v: %+v, not %d by %d", one.width, one.height, one.full, got, one.w, one.h)
		}
	}
	for width := 100.0; width < 20_000; width *= 1.37 {
		for height := 100.0; height < 20_000; height *= 1.41 {
			got := paint.Fit(width, height, false)
			patches := (got.Width + 27) / 28 * ((got.Height + 27) / 28)
			if patches > 4784 || max(got.Width, got.Height) > 2576 || got.Scale > 2 {
				t.Errorf("%v by %v: %+v", width, height, got)
			}
			if got.Scale < 2 && max(got.Width, got.Height) < 2550 && patches < 4500 {
				t.Errorf("%v by %v could be larger than %+v", width, height, got)
			}
		}
	}
}

// Fifty large ones at once take what the budget says and no more; what Go has beside it is little.
func TestManyLargePicturesKeepToTheirMemory(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("Linux alone says what a process took, which is where the server runs")
	}
	prepared(t)
	most := limits()
	// None gives up: how fast a machine paints fifty is not asked here, and a busy one took more than a minute.
	most.Wait = time.Hour
	painter := paint.New(most)
	before := measured(t)
	errs := make(chan error)
	for i := range 50 {
		go func() {
			got, err := painter.Picture(t.Context(), drawn(fmt.Sprint(i), 5000, 3000, 8000))
			if err == nil {
				got.Drop(fmt.Sprint(i))
			}
			errs <- err
		}()
	}
	for range 50 {
		if err := <-errs; err != nil {
			t.Error(err)
		}
	}
	if took := measured(t) - before; took > 260 {
		t.Errorf("they took %d MB", took)
	}
}
