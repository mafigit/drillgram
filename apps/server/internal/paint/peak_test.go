package paint_test

import (
	"fmt"
	"os"
	"runtime/debug"
	"strings"
	"testing"
)

// measured is the most memory this process had since it was last asked, in MB.
func measured(t *testing.T) (most int) {
	t.Helper()
	status, err := os.ReadFile("/proc/self/status")
	if err != nil {
		t.Fatal(err)
	}
	for line := range strings.Lines(string(status)) {
		_, _ = fmt.Sscanf(line, "VmHWM: %d kB", &most)
	}
	debug.FreeOSMemory()
	if err := os.WriteFile("/proc/self/clear_refs", []byte("5"), 0o200); err != nil {
		t.Fatal(err)
	}
	return most / 1024
}
