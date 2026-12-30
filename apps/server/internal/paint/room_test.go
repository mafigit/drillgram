package paint

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"
)

func newRoom(bytes int64, atOnce int) *room {
	return &room{bytes: bytes, atOnce: atOnce, wait: 30 * time.Second}
}

// read brings a picture of a person as far as its SVG, of that many bytes.
func read(t *testing.T, r *room, who string, svg int64) *place {
	t.Helper()
	p, err := r.begin(t.Context(), who)
	if err != nil {
		t.Fatal(err)
	}
	if !p.may(svg) {
		t.Fatal("an SVG had no room")
	}
	return p
}

func (r *room) is(t *testing.T, used int64, ahead, painting int) {
	t.Helper()
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.used != used || r.ahead != ahead || r.painting != painting {
		t.Errorf("used %d, ahead %d, painting %d, not %d, %d, %d", r.used, r.ahead, r.painting, used, ahead, painting)
	}
	if used == 0 && len(r.lines)+len(r.read) != 0 {
		t.Errorf("%d lines and %d read are left", len(r.lines), len(r.read))
	}
}

// Somebody with many pictures is no wall for the one with a single one.
func TestPicturesOfSeveralPeopleTakeTurns(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newRoom(100, 1)
		first := []*place{read(t, r, "ada", 1), read(t, r, "ada", 1)}
		var order []string
		wait := func(who string) {
			go func() {
				p := read(t, r, who, 1)
				order = append(order, who)
				if err := p.paint(t.Context(), 5); err != nil {
					t.Error(err)
				}
				time.Sleep(time.Second)
				p.leave()
			}()
			synctest.Wait()
		}
		for range 3 {
			wait("ada")
		}
		if len(order) != 0 {
			t.Fatal("a third of hers was read beside two")
		}
		wait("ben")
		wait("cleo")
		if len(order) != 2 {
			t.Fatalf("%v went ahead: two of others have room beside hers", order)
		}
		for _, p := range first {
			p.leave()
		}
		time.Sleep(10 * time.Second)
		synctest.Wait()
		if got := len(order); got != 5 {
			t.Fatalf("%v", order)
		}
		r.is(t, 0, 0, 0)
	})
}

func TestAPictureWaitsForMemoryAndNotForEver(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newRoom(100, 8)
		large, second := read(t, r, "ada", 20), read(t, r, "ben", 20)
		if err := large.paint(t.Context(), 70); err != nil {
			t.Fatal(err)
		}
		r.is(t, 90, 1, 1)
		began := time.Now()
		if err := second.paint(t.Context(), 40); !errors.Is(err, ErrBusy) || time.Since(began) != 30*time.Second {
			t.Fatalf("%v after %v", err, time.Since(began))
		}
		r.is(t, 70, 0, 1)

		third := read(t, r, "cleo", 20)
		go func() { time.Sleep(time.Second); large.leave() }()
		if err := third.paint(t.Context(), 40); err != nil {
			t.Fatal(err)
		}
		r.is(t, 40, 0, 1)
		// It has what it was promised, and may have more while there is some.
		if !third.may(40) || !third.may(60) || third.may(101) {
			t.Error("its memory was not as said")
		}
		other := read(t, r, "dan", 10)
		if err := other.paint(t.Context(), 30); err != nil {
			t.Fatal(err)
		}
		if third.may(80) {
			t.Error("it took what is the other's")
		}
		third.leave()
		third.leave()
		other.leave()
		r.is(t, 0, 0, 0)
	})
}

// The largest there may be is painted once nobody else is, however many SVGs wait behind it.
func TestALargePictureIsNotOvertakenForEver(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newRoom(100, 8)
		small, large, later := read(t, r, "ada", 10), read(t, r, "ben", 40), read(t, r, "cleo", 30)
		if err := small.paint(t.Context(), 20); err != nil {
			t.Fatal(err)
		}
		turns := make(chan string, 2)
		for who, p := range map[string]*place{"large": large} {
			go func() {
				if err := p.paint(t.Context(), 1000); err != nil {
					t.Error(err)
				}
				turns <- who
				time.Sleep(time.Second)
				p.leave()
			}()
		}
		synctest.Wait()
		go func() {
			if err := later.paint(t.Context(), 30); err != nil {
				t.Error(err)
			}
			turns <- "later"
			later.leave()
		}()
		synctest.Wait()
		if len(turns) != 0 {
			t.Fatalf("%s went before its turn", <-turns)
		}
		small.leave()
		if one, two := <-turns, <-turns; one != "large" || two != "later" {
			t.Errorf("%s, then %s", one, two)
		}
		synctest.Wait()
		r.is(t, 0, 0, 0)
	})
}

func TestWhoGoesWhileTheyWaitLeavesNothingBehind(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newRoom(100, 1)
		one, two := read(t, r, "ada", 5), read(t, r, "ada", 5)
		ctx, cancel := context.WithCancel(t.Context())
		go func() { time.Sleep(time.Second); cancel() }()
		if _, err := r.begin(ctx, "ada"); !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
		if err := one.paint(t.Context(), 5); err != nil {
			t.Fatal(err)
		}
		if err := two.paint(ctx, 5); !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
		one.leave()
		r.is(t, 0, 0, 0)
	})
}

// A finished picture is counted until it is sent.
func TestWhatIsNotSentYetHasItsRoom(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newRoom(100, 1)
		picture := &Picture{room: r, bytes: 100}
		picture.take()
		picture.take()
		if _, err := r.begin(t.Context(), "ada"); !errors.Is(err, ErrBusy) {
			t.Fatal(err)
		}
		picture.Drop()
		r.is(t, 100, 0, 0)
		picture.Drop()
		r.is(t, 0, 0, 0)
	})
}
