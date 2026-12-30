package core_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"runtime/debug"
	"strings"
	"testing"
	"time"

	"github.com/mafigit/drillgram/apps/server/internal/core"
)

// peak is the most memory this process had since it was last asked, and what it has now, in MB. Linux alone
// says so, which is where the server runs.
func peak(t *testing.T) (most, now int) {
	t.Helper()
	status, err := os.ReadFile("/proc/self/status")
	if err != nil {
		t.Fatal(err)
	}
	for line := range strings.Lines(string(status)) {
		_, _ = fmt.Sscanf(line, "VmHWM: %d kB", &most)
		_, _ = fmt.Sscanf(line, "VmRSS: %d kB", &now)
	}
	if err := os.WriteFile("/proc/self/clear_refs", []byte("5"), 0o200); err != nil {
		t.Fatal(err)
	}
	return most / 1024, now / 1024
}

// moved is a log of that many bytes in which one box is moved all the time.
func moved(size int) []json.RawMessage {
	log := []json.RawMessage{json.RawMessage(shopDrawn)}
	for n := 0; size > 0; n++ {
		entry := fmt.Sprintf(`{"id":"m%d","type":"change","at":"2026-12-30T10:00:00.000Z","event":{"type":"objectsMoved","view":"landscape","moves":[{"object":"Shop","to":{"x":%d,"y":0}}]}}`, n, n%50*20)
		log = append(log, json.RawMessage(entry))
		size -= len(entry)
	}
	return log
}

// What a call takes is the process's to have: a container that is held to 1 GB would end at more, with all who
// work in it. The core's memory is at most 256 MB, and little stands beside it.
func TestALongHistoryTakesLittleMoreThanTheCoreMay(t *testing.T) {
	if err := core.Prepare(); err != nil {
		t.Fatal(err)
	}
	runner := core.New(core.Limits{Wait: time.Second, Timeout: 60 * time.Second})
	call := calls("read_diagram", `{}`, nil)
	call.Log = func(context.Context) ([]json.RawMessage, error) { return moved(20_000_000), nil }
	debug.FreeOSMemory()
	peak(t)
	_, before := peak(t)
	answer, err := runner.Run(context.Background(), call)
	if err != nil || answer.Value == nil {
		t.Fatalf("%+v, %v", answer, err)
	}
	if most, _ := peak(t); most-before > 450 {
		t.Errorf("it took %d MB", most-before)
	}
	debug.FreeOSMemory()
	if _, after := peak(t); after-before > 50 {
		t.Errorf("%d MB are not given back", after-before)
	}
}

func TestWhatTheCoreHasNoRoomForIsSaidSo(t *testing.T) {
	if err := core.Prepare(); err != nil {
		t.Fatal(err)
	}
	runner := core.New(core.Limits{Wait: time.Second, Timeout: 60 * time.Second})
	call := calls("read_diagram", `{}`, nil)
	call.Log = func(context.Context) ([]json.RawMessage, error) {
		// Numbers are small in a text and large in a memory.
		return []json.RawMessage{json.RawMessage(strings.Replace(shopDrawn, `"name":"Shop"`, `"name":"Shop","more":[0`+strings.Repeat(",0", 14_000_000)+`]`, 1))}, nil
	}
	if answer, err := runner.Run(context.Background(), call); !errors.Is(err, core.ErrNoRoom) {
		t.Fatalf("%+v, %v", answer, err)
	}
	// The next one has all of it again.
	if answer, err := runner.Run(context.Background(), calls("read_diagram", `{}`, nil)); err != nil || !strings.Contains(string(answer.Value), "Shop") {
		t.Fatalf("%+v, %v", answer, err)
	}
}
