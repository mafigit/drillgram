package core

import (
	"context"
	"errors"
	"testing"
	"time"
)

// One person has one call under way, and the server two: who waits too long is told so, and one
// person's calls keep nobody else out.
func TestCallsTakeTurns(t *testing.T) {
	r := New(Limits{Wait: 20 * time.Millisecond, Timeout: time.Second})
	turn := func(person string) func() {
		t.Helper()
		done, err := r.turn(context.Background(), person)
		if err != nil {
			t.Fatalf("%s: %v", person, err)
		}
		return done
	}
	busy := func(person string) {
		t.Helper()
		if _, err := r.turn(context.Background(), person); !errors.Is(err, ErrBusy) {
			t.Fatalf("%s got in: %v", person, err)
		}
	}
	ada := turn("ada")
	busy("ada")
	ben := turn("ben")
	busy("cleo")
	ada()
	cleo := turn("cleo")
	busy("ada")
	ben()
	cleo()
	turn("ada")()
	if len(r.people) != 0 {
		t.Fatalf("it still remembers %v", r.people)
	}
}

func TestTheModuleIsThere(t *testing.T) {
	if len(module()) == 0 {
		t.Fatal("the module is not there: packages/core/bin/build server makes it")
	}
}
