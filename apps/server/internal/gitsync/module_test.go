package gitsync_test

import (
	"bytes"
	"testing"

	"github.com/mafigit/drillgram/apps/server/internal/gitsync"
)

func TestTheModuleIsInTheServer(t *testing.T) {
	if !bytes.HasPrefix(gitsync.Module(), []byte("\x00asm")) {
		t.Fatal("the module is not there: packages/sync/bin/build makes it, or, without clang, docker build as it says")
	}
}
