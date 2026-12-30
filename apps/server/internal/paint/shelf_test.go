package paint

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"
)

func newShelf(most int64) (*shelf, *room) {
	return &shelf{most: most, under: map[Key]*making{}, kept: map[Key]*Picture{}}, newRoom(1000, 1)
}

func TestTheSamePictureAskedAtOnceIsMadeOnce(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, r := newShelf(0)
		made := 0
		work := func(ctx context.Context) (*Picture, error) {
			made++
			time.Sleep(time.Second)
			return &Picture{room: r, bytes: 10}, ctx.Err()
		}
		first, leaves := context.WithCancel(t.Context())
		got := make(chan *Picture, 5)
		for i := range 5 {
			ctx := t.Context()
			if i == 0 {
				ctx = first
			}
			go func() {
				picture, err := s.get(ctx, "ada", Key{View: "a"}, work)
				if (err != nil) != (i == 0) {
					t.Error(i, err)
				}
				got <- picture
			}()
			synctest.Wait()
		}
		// Whoever began it may go: the others still want it.
		leaves()
		var all []*Picture
		for range 5 {
			if picture := <-got; picture != nil {
				all = append(all, picture)
			}
		}
		if made != 1 || len(all) != 4 {
			t.Fatalf("made %d times, for %d", made, len(all))
		}
		r.is(t, 10, 0, 0)
		for _, picture := range all {
			picture.Drop("ada")
		}
		r.is(t, 0, 0, 0)
	})
}

func TestAPictureNobodyWaitsForIsStopped(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, _ := newShelf(100)
		stopped := 0
		work := func(ctx context.Context) (*Picture, error) {
			<-ctx.Done()
			stopped++
			return nil, ctx.Err()
		}
		ctx, cancel := context.WithTimeout(t.Context(), time.Second)
		defer cancel()
		if _, err := s.get(ctx, "ada", Key{}, work); !errors.Is(err, context.DeadlineExceeded) {
			t.Fatal(err)
		}
		synctest.Wait()
		if stopped != 1 || len(s.under) != 0 {
			t.Fatalf("stopped %d, under way %d", stopped, len(s.under))
		}
	})
}

// That the one who began had no turn says nothing of the others'.
func TestOneWhoseTurnDidNotComeTakesNobodyElsesPicture(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, r := newShelf(0)
		tries := 0
		work := func(context.Context) (*Picture, error) {
			tries++
			time.Sleep(time.Second)
			if tries == 1 {
				return nil, ErrBusy
			}
			return &Picture{room: r}, nil
		}
		began := make(chan error)
		go func() { _, err := s.get(t.Context(), "ada", Key{}, work); began <- err }()
		synctest.Wait()
		go func() { _, err := s.get(t.Context(), "ada", Key{}, work); began <- err }()
		if one, two := <-began, <-began; !errors.Is(one, ErrBusy) || two != nil {
			t.Fatal(one, two)
		}
	})
}

func TestTheLastPicturesAreKeptUpToTheirSize(t *testing.T) {
	s, r := newShelf(100)
	made := map[string]int{}
	ask := func(view string, bytes int64) {
		t.Helper()
		picture, err := s.get(t.Context(), "ada", Key{View: view}, func(context.Context) (*Picture, error) {
			made[view]++
			return &Picture{room: r, bytes: bytes}, nil
		})
		if err != nil {
			t.Fatal(err)
		}
		picture.Drop("ada")
	}
	ask("a", 40)
	ask("b", 40)
	ask("a", 40)
	ask("c", 40) // Out goes b, which was asked for longest ago.
	ask("large", 101)
	ask("a", 40)
	ask("c", 40)
	ask("b", 40)
	if made["a"] != 1 || made["b"] != 2 || made["c"] != 1 || s.bytes != 80 {
		t.Errorf("%v, %d bytes", made, s.bytes)
	}
	r.is(t, 0, 0, 0)
}
