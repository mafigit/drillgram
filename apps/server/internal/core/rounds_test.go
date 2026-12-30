package core_test

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/mafigit/drillgram/apps/server/internal/core"
)

const shopDrawn = `{"id":"1","type":"change","at":"2026-12-30T10:00:00.000Z","event":{"type":"objectAdded","view":"landscape","kind":"box","name":"Shop","at":{"x":0,"y":0}}}`

func calls(tool, args string, give func(context.Context, core.Want) (any, error)) core.Call {
	return core.Call{
		Person: "ada", Name: "Shop", Tool: tool, Args: json.RawMessage(args), At: time.Now(), Give: give,
		Log: func(context.Context) ([]json.RawMessage, error) {
			return []json.RawMessage{json.RawMessage(shopDrawn)}, nil
		},
	}
}

// What a tool wants it is given in rounds; they end, and then it says what it was still without.
func TestAToolThatNeverHasWhatItWantsEndsInWords(t *testing.T) {
	if err := core.Prepare(); err != nil {
		t.Fatal(err)
	}
	runner := core.New(core.Limits{Wait: time.Second, Timeout: 20 * time.Second})
	asked := map[string]int{}
	answer, err := runner.Run(context.Background(), calls("set_box_icons", `{"box_id":"Shop","icons":["acme:bill"]}`, func(_ context.Context, want core.Want) (any, error) {
		asked[want.Want]++
		if want.Want == "iconSets" {
			return []map[string]any{{"place": "space", "sets": []map[string]any{{"prefix": "acme", "name": "Acme", "licence": "MIT", "names": []string{"bill"}}}}}, nil
		}
		if want.Prefix != "acme" || want.Name != "bill" {
			t.Errorf("%+v", want)
		}
		return map[string]*string{"another:one": nil}, nil
	}))
	if err != nil || !answer.Needs || answer.Entries != nil || !strings.Contains(answer.Refused, "still needs the library of icons") {
		t.Fatalf("%+v, %v", answer, err)
	}
	if asked["iconSets"] != 1 || asked["iconPicture"] != 5 {
		t.Errorf("it was asked for %v", asked)
	}
}

// What stops the giving stops the call, and is told as it is.
func TestWhatCannotBeGivenEndsTheCall(t *testing.T) {
	if err := core.Prepare(); err != nil {
		t.Fatal(err)
	}
	runner := core.New(core.Limits{Wait: time.Second, Timeout: 20 * time.Second})
	gone := errors.New("the database is gone")
	_, err := runner.Run(context.Background(), calls("search_icons", `{"query":"red"}`, func(context.Context, core.Want) (any, error) { return nil, gone }))
	if !errors.Is(err, gone) {
		t.Fatal(err)
	}
}
